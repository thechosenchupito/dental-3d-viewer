import { RunTaskAsync } from '../engine/core/taskrunner.js';
import { SubCoord3D } from '../engine/geometry/coord3d.js';
import { GetBoundingBox, IsTwoManifold } from '../engine/model/modelutils.js';
import { CalculateVolume, CalculateSurfaceArea } from '../engine/model/quantities.js';
import { Property, PropertyToString, PropertyType } from '../engine/model/property.js';
import { AddDiv, AddDomElement, ClearDomElement } from '../engine/viewer/domutils.js';
import { SidebarPanel } from './sidebarpanel.js';
import { CreateInlineColorCircle } from './utils.js';
import { GetFileName, IsUrl } from '../engine/io/fileutils.js';
import { MaterialSource, MaterialType } from '../engine/model/material.js';
import { RGBColorToHexString } from '../engine/model/color.js';
import { Unit } from '../engine/model/unit.js';
import { Loc } from '../engine/core/localization.js';
import { RotationDirection } from './modelrotation.js';

function UnitToString (unit)
{
    switch (unit) {
        case Unit.Millimeter:
            return Loc ('Millimeter');
        case Unit.Centimeter:
            return Loc ('Centimeter');
        case Unit.Meter:
            return Loc ('Meter');
        case Unit.Inch:
            return Loc ('Inch');
        case Unit.Foot:
            return Loc ('Foot');
    }
    return Loc ('Unknown');
}

// The six views of the cube, placed like an unfolded cube (column and row in a 4x3 grid).
export const CubeView =
{
    Top : 'top',
    Bottom : 'bottom',
    Front : 'front',
    Back : 'back',
    Left : 'left',
    Right : 'right'
};

const cubeViewLayout = [
    { view : CubeView.Top, name : 'Top', column : 2, row : 1 },
    { view : CubeView.Left, name : 'Left', column : 1, row : 2 },
    { view : CubeView.Front, name : 'Front', column : 2, row : 2 },
    { view : CubeView.Right, name : 'Right', column : 3, row : 2 },
    { view : CubeView.Back, name : 'Back', column : 4, row : 2 },
    { view : CubeView.Bottom, name : 'Bottom', column : 2, row : 3 }
];

// Rotation steps in degrees.
const rotationSteps = [1, 5, 15, 90];
const defaultRotationStep = 5;

// Rows of the rotation buttons. The arrows tell where the side of the model facing the viewer moves.
const rotationRows = [
    {
        name : 'Tilt forward/back',
        buttons : [
            { direction : RotationDirection.Up, text : '↑', title : 'Tilt: the side facing you moves up' },
            { direction : RotationDirection.Down, text : '↓', title : 'Tilt: the side facing you moves down' }
        ]
    },
    {
        name : 'Tilt left/right',
        buttons : [
            { direction : RotationDirection.Left, text : '←', title : 'Tilt: the side facing you moves left' },
            { direction : RotationDirection.Right, text : '→', title : 'Tilt: the side facing you moves right' }
        ]
    },
    {
        name : 'Turn',
        buttons : [
            { direction : RotationDirection.CounterClockwise, text : '↺', title : 'Turn counterclockwise in the screen plane' },
            { direction : RotationDirection.Clockwise, text : '↻', title : 'Turn clockwise in the screen plane' }
        ]
    }
];

export class SidebarDetailsPanel extends SidebarPanel
{
    constructor (parentDiv)
    {
        super (parentDiv);
        // for the moment the panel shows only the cube view and the rotation buttons instead of the properties
        this.cubeViewButtons = new Map ();
        this.cubeViewsEnabled = true;
        this.rotationStep = defaultRotationStep;
        this.AddCubeViewButtons ();
        this.AddModelRotationButtons ();
    }

    GetName ()
    {
        return Loc ('Details');
    }

    GetIcon ()
    {
        return 'details';
    }

    // the cube view buttons stay when the model is cleared
    Clear ()
    {

    }

    AddCubeViewButtons ()
    {
        let grid = AddDiv (this.contentDiv, 'ov_cube_views');
        for (let item of cubeViewLayout) {
            let button = AddDiv (grid, 'ov_button outline ov_cube_view_button', Loc (item.name));
            button.style.gridColumn = item.column.toString ();
            button.style.gridRow = item.row.toString ();
            button.setAttribute ('title', Loc (item.name));
            button.addEventListener ('click', () => {
                if (this.callbacks !== null && this.cubeViewsEnabled) {
                    this.callbacks.onCubeViewSelected (item.view);
                }
            });
            this.cubeViewButtons.set (item.view, button);
        }
    }

    // Buttons that rotate the model relative to the screen by the selected step, and a button that brings it back to the
    // orientation of the file. They use the same four columns as the cube views.
    AddModelRotationButtons ()
    {
        let grid = AddDiv (this.contentDiv, 'ov_model_rotation');
        AddDiv (grid, 'ov_model_rotation_title', Loc ('Rotate model'));
        let stepButtons = [];
        for (let step of rotationSteps) {
            let button = AddDiv (grid, 'ov_button outline ov_model_rotation_button', step.toString () + '°');
            button.setAttribute ('title', Loc ('Rotation step'));
            button.classList.toggle ('selected', step === this.rotationStep);
            button.addEventListener ('click', () => {
                this.rotationStep = step;
                for (let stepButton of stepButtons) {
                    stepButton.classList.toggle ('selected', stepButton === button);
                }
            });
            stepButtons.push (button);
        }
        for (let row of rotationRows) {
            AddDiv (grid, 'ov_model_rotation_label', Loc (row.name));
            for (let item of row.buttons) {
                let button = AddDiv (grid, 'ov_button outline ov_model_rotation_button', item.text);
                button.setAttribute ('title', Loc (item.title));
                button.addEventListener ('click', () => {
                    if (this.callbacks !== null) {
                        this.callbacks.onModelRotate (item.direction, this.rotationStep);
                    }
                });
            }
        }
        let resetButton = AddDiv (grid, 'ov_button outline ov_model_rotation_button ov_model_rotation_reset', Loc ('Reset rotation'));
        resetButton.setAttribute ('title', Loc ('Back to the orientation of the file'));
        resetButton.addEventListener ('click', () => {
            if (this.callbacks !== null) {
                this.callbacks.onModelRotationReset ();
            }
        });
    }

    // Highlights the button of the current view (null when the camera does not look from a cube face).
    SetActiveCubeView (view)
    {
        for (let [buttonView, button] of this.cubeViewButtons) {
            button.classList.toggle ('selected', buttonView === view);
        }
    }

    // The buttons are disabled while the camera moves to a view.
    SetCubeViewsEnabled (isEnabled)
    {
        this.cubeViewsEnabled = isEnabled;
        for (let button of this.cubeViewButtons.values ()) {
            button.classList.toggle ('disabled', !isEnabled);
        }
    }

    AddObject3DProperties (model, object3D)
    {
        this.Clear ();
        let table = AddDiv (this.contentDiv, 'ov_property_table');
        let boundingBox = GetBoundingBox (object3D);
        let size = SubCoord3D (boundingBox.max, boundingBox.min);
        let unit = model.GetUnit ();
        this.AddProperty (table, new Property (PropertyType.Integer, Loc ('Vertices'), object3D.VertexCount ()));
        let lineSegmentCount = object3D.LineSegmentCount ();
        if (lineSegmentCount > 0) {
            this.AddProperty (table, new Property (PropertyType.Integer, Loc ('Lines'), lineSegmentCount));
        }
        let triangleCount = object3D.TriangleCount ();
        if (triangleCount > 0) {
            this.AddProperty (table, new Property (PropertyType.Integer, Loc ('Triangles'), triangleCount));
        }
        if (unit !== Unit.Unknown) {
            this.AddProperty (table, new Property (PropertyType.Text, Loc ('Unit'), UnitToString (unit)));
        }
        this.AddProperty (table, new Property (PropertyType.Number, Loc ('Size X'), size.x));
        this.AddProperty (table, new Property (PropertyType.Number, Loc ('Size Y'), size.y));
        this.AddProperty (table, new Property (PropertyType.Number, Loc ('Size Z'), size.z));
        this.AddCalculatedProperty (table, Loc ('Volume'), () => {
            if (!IsTwoManifold (object3D)) {
                return null;
            }
            const volume = CalculateVolume (object3D);
            return new Property (PropertyType.Number, null, volume);
        });
        this.AddCalculatedProperty (table, Loc ('Surface'), () => {
            const surfaceArea = CalculateSurfaceArea (object3D);
            return new Property (PropertyType.Number, null, surfaceArea);
        });
        if (object3D.PropertyGroupCount () > 0) {
            let customTable = AddDiv (this.contentDiv, 'ov_property_table ov_property_table_custom');
            for (let i = 0; i < object3D.PropertyGroupCount (); i++) {
                const propertyGroup = object3D.GetPropertyGroup (i);
                this.AddPropertyGroup (customTable, propertyGroup);
                for (let j = 0; j < propertyGroup.PropertyCount (); j++) {
                    const property = propertyGroup.GetProperty (j);
                    this.AddPropertyInGroup (customTable, property);
                }
            }
        }
        this.Resize ();
    }

    AddMaterialProperties (material)
    {
        function AddTextureMap (obj, table, name, map)
        {
            if (map === null || map.name === null) {
                return;
            }
            let fileName = GetFileName (map.name);
            obj.AddProperty (table, new Property (PropertyType.Text, name, fileName));
        }

        this.Clear ();
        let table = AddDiv (this.contentDiv, 'ov_property_table');
        let typeString = null;
        if (material.type === MaterialType.Phong) {
            typeString = Loc ('Phong');
        } else if (material.type === MaterialType.Physical) {
            typeString = Loc ('Physical');
        }
        let materialSource = (material.source !== MaterialSource.Model) ? Loc ('Default') : Loc ('Model');
        this.AddProperty (table, new Property (PropertyType.Text, Loc ('Source'), materialSource));
        this.AddProperty (table, new Property (PropertyType.Text, Loc ('Type'), typeString));
        if (material.vertexColors) {
            this.AddProperty (table, new Property (PropertyType.Text, Loc ('Color'), Loc ('Vertex colors')));
        } else {
            this.AddProperty (table, new Property (PropertyType.Color, Loc ('Color'), material.color));
            if (material.type === MaterialType.Phong) {
                this.AddProperty (table, new Property (PropertyType.Color, Loc ('Ambient'), material.ambient));
                this.AddProperty (table, new Property (PropertyType.Color, Loc ('Specular'), material.specular));
            }
        }
        if (material.type === MaterialType.Physical) {
            this.AddProperty (table, new Property (PropertyType.Percent, Loc ('Metalness'), material.metalness));
            this.AddProperty (table, new Property (PropertyType.Percent, Loc ('Roughness'), material.roughness));
        }
        this.AddProperty (table, new Property (PropertyType.Percent, Loc ('Opacity'), material.opacity));
        AddTextureMap (this, table, Loc ('Diffuse Map'), material.diffuseMap);
        AddTextureMap (this, table, Loc ('Bump Map'), material.bumpMap);
        AddTextureMap (this, table, Loc ('Normal Map'), material.normalMap);
        AddTextureMap (this, table, Loc ('Emissive Map'), material.emissiveMap);
        if (material.type === MaterialType.Phong) {
            AddTextureMap (this, table, Loc ('Specular Map'), material.specularMap);
        } else if (material.type === MaterialType.Physical) {
            AddTextureMap (this, table, Loc ('Metallic Map'), material.metalnessMap);
        }
        this.Resize ();
    }

    AddPropertyGroup (table, propertyGroup)
    {
        let row = AddDiv (table, 'ov_property_table_row group', propertyGroup.name);
        row.setAttribute ('title', propertyGroup.name);
    }

    AddProperty (table, property)
    {
        let row = AddDiv (table, 'ov_property_table_row');
        let nameColumn = AddDiv (row, 'ov_property_table_cell ov_property_table_name', property.name + ':');
        let valueColumn = AddDiv (row, 'ov_property_table_cell ov_property_table_value');
        nameColumn.setAttribute ('title', property.name);
        this.DisplayPropertyValue (property, valueColumn);
        return row;
    }

    AddPropertyInGroup (table, property)
    {
        let row = this.AddProperty (table, property);
        row.classList.add ('ingroup');
    }

    AddCalculatedProperty (table, name, calculateValue)
    {
        let row = AddDiv (table, 'ov_property_table_row');
        let nameColumn = AddDiv (row, 'ov_property_table_cell ov_property_table_name', name + ':');
        let valueColumn = AddDiv (row, 'ov_property_table_cell ov_property_table_value');
        nameColumn.setAttribute ('title', name);

        let calculateButton = AddDiv (valueColumn, 'ov_property_table_button', Loc ('Calculate...'));
        calculateButton.addEventListener ('click', () => {
            ClearDomElement (valueColumn);
            valueColumn.innerHTML = Loc ('Please wait...');
            RunTaskAsync (() => {
                let propertyValue = calculateValue ();
                if (propertyValue === null) {
                    valueColumn.innerHTML = '-';
                } else {
                    this.DisplayPropertyValue (propertyValue, valueColumn);
                }
            });
        });
    }

    DisplayPropertyValue (property, targetDiv)
    {
        ClearDomElement (targetDiv);
        let valueHtml = null;
        let valueTitle = null;
        if (property.type === PropertyType.Text) {
            if (IsUrl (property.value)) {
                valueHtml = '<a target="_blank" href="' + property.value + '">' + property.value + '</a>';
                valueTitle = property.value;
            } else {
                valueHtml = PropertyToString (property);
            }
        } else if (property.type === PropertyType.Color) {
            let hexString = '#' + RGBColorToHexString (property.value);
            let colorCircle = CreateInlineColorCircle (property.value);
            targetDiv.appendChild (colorCircle);
            AddDomElement (targetDiv, 'span', null, hexString);
        } else {
            valueHtml = PropertyToString (property);
        }
        if (valueHtml !== null) {
            targetDiv.innerHTML = valueHtml;
            targetDiv.setAttribute ('title', valueTitle !== null ? valueTitle : valueHtml);
        }
    }
}
