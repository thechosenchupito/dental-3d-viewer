import { RunTaskAsync } from '../engine/core/taskrunner.js';
import { SubCoord3D } from '../engine/geometry/coord3d.js';
import { GetBoundingBox, IsTwoManifold } from '../engine/model/modelutils.js';
import { CalculateVolume, CalculateSurfaceArea } from '../engine/model/quantities.js';
import { Property, PropertyToString, PropertyType } from '../engine/model/property.js';
import { AddDiv, AddDomElement, ClearDomElement, ShowDomElement } from '../engine/viewer/domutils.js';
import { SidebarPanel } from './sidebarpanel.js';
import { CreateInlineColorCircle } from './utils.js';
import { GetFileName, IsUrl } from '../engine/io/fileutils.js';
import { MaterialSource, MaterialType } from '../engine/model/material.js';
import { RGBColorToHexString } from '../engine/model/color.js';
import { Unit } from '../engine/model/unit.js';
import { Loc } from '../engine/core/localization.js';
import { MoveDirection, RotationDirection } from './modelrotation.js';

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

// Move steps in model units (millimeters for the dental scans).
const moveSteps = [0.1, 0.5, 1, 5];
const defaultMoveStep = 1;

// Rows of the move buttons, relative to the screen.
const moveRows = [
    {
        name : 'Move up/down',
        buttons : [
            { direction : MoveDirection.Up, text : '↑', title : 'Move up on the screen' },
            { direction : MoveDirection.Down, text : '↓', title : 'Move down on the screen' }
        ]
    },
    {
        name : 'Move left/right',
        buttons : [
            { direction : MoveDirection.Left, text : '←', title : 'Move left on the screen' },
            { direction : MoveDirection.Right, text : '→', title : 'Move right on the screen' }
        ]
    },
    {
        name : 'Move closer/farther',
        buttons : [
            { direction : MoveDirection.Towards, text : '⊙', title : 'Move towards you' },
            { direction : MoveDirection.Away, text : '⊗', title : 'Move away from you' }
        ]
    }
];

export class SidebarDetailsPanel extends SidebarPanel
{
    constructor (parentDiv)
    {
        super (parentDiv);
        // for the moment the panel shows only the cube view, rotation and move buttons instead of the properties
        this.cubeViewButtons = new Map ();
        // rotation and move buttons (directions and reset), disabled together with the cube views
        this.transformButtons = [];
        this.viewButtonsEnabled = true;
        // the controls are available only with a model and its reference grid: until then a message replaces them
        this.unavailableDiv = AddDiv (this.contentDiv, 'ov_details_unavailable', Loc ('Load a model and place the reference grid to use these controls.'));
        this.controlsDiv = AddDiv (this.contentDiv, 'ov_details_controls');
        this.SetAvailable (false);
        this.AddCubeViewButtons ();
        this.AddModelRotationButtons ();
        this.AddModelMoveButtons ();
        this.AddHemiarchAxesButton ();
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
        let grid = AddDiv (this.controlsDiv, 'ov_cube_views');
        for (let item of cubeViewLayout) {
            let button = AddDiv (grid, 'ov_button outline ov_cube_view_button', Loc (item.name));
            button.style.gridColumn = item.column.toString ();
            button.style.gridRow = item.row.toString ();
            button.setAttribute ('title', Loc (item.name));
            button.addEventListener ('click', () => {
                if (this.callbacks !== null && this.viewButtonsEnabled) {
                    this.callbacks.onCubeViewSelected (item.view);
                }
            });
            this.cubeViewButtons.set (item.view, button);
        }
    }

    // Buttons that rotate the model relative to the screen by the selected step, and a button that brings it back to the
    // orientation of the file.
    AddModelRotationButtons ()
    {
        this.AddModelTransformButtons ({
            title : 'Rotate model',
            steps : rotationSteps,
            defaultStep : defaultRotationStep,
            stepSuffix : '°',
            stepTitle : 'Rotation step',
            rows : rotationRows,
            onClick : (direction, step) => this.callbacks.onModelRotate (direction, step),
            resetText : 'Reset rotation',
            resetTitle : 'Back to the orientation of the file',
            onReset : () => this.callbacks.onModelRotationReset ()
        });
    }

    // Buttons that move the model relative to the screen by the selected step, and a button that brings it back to the
    // position of the file.
    AddModelMoveButtons ()
    {
        this.AddModelTransformButtons ({
            title : 'Move model',
            steps : moveSteps,
            defaultStep : defaultMoveStep,
            stepSuffix : ' mm',
            stepTitle : 'Move step',
            rows : moveRows,
            onClick : (direction, step) => this.callbacks.onModelMove (direction, step),
            resetText : 'Reset position',
            resetTitle : 'Back to the position of the file',
            onReset : () => this.callbacks.onModelMoveReset ()
        });
    }

    // Button that starts the picking of the hemiarch axes and of the midline on the grid plane.
    AddHemiarchAxesButton ()
    {
        let grid = AddDiv (this.controlsDiv, 'ov_model_rotation');
        let button = AddDiv (grid, 'ov_button outline ov_model_rotation_button ov_model_rotation_reset', Loc ('Hemiarch axes'));
        button.setAttribute ('title', Loc ('Draw the axes of the two hemiarches and the midline on the plane of the grid'));
        button.addEventListener ('click', () => {
            if (this.callbacks !== null) {
                this.callbacks.onHemiarchAxes ();
            }
        });
    }

    // A section of the panel with a title, a row of step buttons (one selected), rows of two direction buttons and a
    // reset button. They use the same four columns as the cube views.
    AddModelTransformButtons (settings)
    {
        let grid = AddDiv (this.controlsDiv, 'ov_model_rotation');
        AddDiv (grid, 'ov_model_rotation_title', Loc (settings.title));
        let selectedStep = settings.defaultStep;
        let stepButtons = [];
        for (let step of settings.steps) {
            let button = AddDiv (grid, 'ov_button outline ov_model_rotation_button', step.toString () + settings.stepSuffix);
            button.setAttribute ('title', Loc (settings.stepTitle));
            button.classList.toggle ('selected', step === selectedStep);
            button.addEventListener ('click', () => {
                selectedStep = step;
                for (let stepButton of stepButtons) {
                    stepButton.classList.toggle ('selected', stepButton === button);
                }
            });
            stepButtons.push (button);
        }
        for (let row of settings.rows) {
            AddDiv (grid, 'ov_model_rotation_label', Loc (row.name));
            for (let item of row.buttons) {
                let button = AddDiv (grid, 'ov_button outline ov_model_rotation_button', item.text);
                button.setAttribute ('title', Loc (item.title));
                button.addEventListener ('click', () => {
                    if (this.callbacks !== null && this.viewButtonsEnabled) {
                        settings.onClick (item.direction, selectedStep);
                    }
                });
                this.transformButtons.push (button);
            }
        }
        let resetButton = AddDiv (grid, 'ov_button outline ov_model_rotation_button ov_model_rotation_reset', Loc (settings.resetText));
        resetButton.setAttribute ('title', Loc (settings.resetTitle));
        resetButton.addEventListener ('click', () => {
            if (this.callbacks !== null && this.viewButtonsEnabled) {
                settings.onReset ();
            }
        });
        this.transformButtons.push (resetButton);
    }

    // Shows the controls, or the message telling what they need.
    SetAvailable (isAvailable)
    {
        ShowDomElement (this.unavailableDiv, !isAvailable);
        ShowDomElement (this.controlsDiv, isAvailable);
    }

    // Highlights the button of the current view (null when the camera does not look from a cube face).
    SetActiveCubeView (view)
    {
        for (let [buttonView, button] of this.cubeViewButtons) {
            button.classList.toggle ('selected', buttonView === view);
        }
    }

    // The cube view, rotation and move buttons are disabled while the view moves (camera animation). The step buttons
    // stay enabled: they do not move anything.
    SetViewButtonsEnabled (isEnabled)
    {
        this.viewButtonsEnabled = isEnabled;
        for (let button of [...this.cubeViewButtons.values (), ...this.transformButtons]) {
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
