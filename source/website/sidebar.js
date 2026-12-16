import { GetDomElementOuterWidth, SetDomElementOuterHeight, SetDomElementOuterWidth } from '../engine/viewer/domutils.js';
import { PanelSet } from './panelset.js';
import { SidebarDetailsPanel } from './sidebardetailspanel.js';
import { SidebarSettingsPanel } from './sidebarsettingspanel.js';

export class Sidebar
{
    constructor (mainDiv, settings)
    {
        this.mainDiv = mainDiv;
        this.panelSet = new PanelSet (mainDiv);
        // the highlighted cube view, null when the camera does not look from a cube face
        this.activeCubeView = null;

        this.detailsPanel = new SidebarDetailsPanel (this.panelSet.GetContentDiv ());
        this.settingsPanel = new SidebarSettingsPanel (this.panelSet.GetContentDiv (), settings);

        this.panelSet.AddPanel (this.detailsPanel);
        this.panelSet.AddPanel (this.settingsPanel);
        this.panelSet.ShowPanel (this.detailsPanel);
    }

    IsPanelsVisible ()
    {
        return this.panelSet.IsPanelsVisible ();
    }

    ShowPanels (show)
    {
        this.panelSet.ShowPanels (show);
    }

    Init (callbacks)
    {
        this.callbacks = callbacks;

        this.panelSet.Init ({
            onResizeRequested : () => {
                this.callbacks.onResizeRequested ();
            },
            onShowHidePanels : (show) => {
                this.callbacks.onShowHidePanels (show);
            }
        });

        this.detailsPanel.Init ({
            onCubeViewSelected : (view) => {
                this.callbacks.onCubeViewSelected (view);
            },
            onModelRotate : (direction, angle) => {
                this.callbacks.onModelRotate (direction, angle);
            },
            onModelRotationReset : () => {
                this.callbacks.onModelRotationReset ();
            },
            onModelMove : (direction, distance) => {
                this.callbacks.onModelMove (direction, distance);
            },
            onModelMoveReset : () => {
                this.callbacks.onModelMoveReset ();
            },
            onHemiarchAxes : () => {
                this.callbacks.onHemiarchAxes ();
            }
        });

        this.settingsPanel.Init ({
            getShadingType : () => {
                return this.callbacks.getShadingType ();
            },
            getProjectionMode : () => {
                return this.callbacks.getProjectionMode ();
            },
            getDefaultMaterials : () => {
                return this.callbacks.getDefaultMaterials ();
            },
            onEnvironmentMapChanged : () => {
                this.callbacks.onEnvironmentMapChanged ();
            },
            onBackgroundColorChanged : () => {
                this.callbacks.onBackgroundColorChanged ();
            },
            onDefaultColorChanged : () => {
                this.callbacks.onDefaultColorChanged ();
            },
            onEdgeDisplayChanged : () => {
                this.callbacks.onEdgeDisplayChanged ();
            }
        });
    }

    UpdateControlsStatus ()
    {
        this.settingsPanel.UpdateControlsStatus ();
    }

    UpdateControlsVisibility ()
    {
        this.settingsPanel.UpdateControlsVisibility ();
    }

    Resize (height)
    {
        SetDomElementOuterHeight (this.mainDiv, height);
        this.panelSet.Resize ();
    }

    GetWidth ()
    {
        return GetDomElementOuterWidth (this.mainDiv);
    }

    SetWidth (width)
    {
        SetDomElementOuterWidth (this.mainDiv, width);
    }

    Clear ()
    {
        this.panelSet.Clear ();
    }

    GetActiveCubeView ()
    {
        return this.activeCubeView;
    }

    SetActiveCubeView (view)
    {
        this.activeCubeView = view;
        this.detailsPanel.SetActiveCubeView (view);
    }

    // The details panel offers its controls only with a model and its reference grid.
    SetDetailsAvailable (isAvailable)
    {
        this.detailsPanel.SetAvailable (isAvailable);
    }

    SetViewButtonsEnabled (isEnabled)
    {
        this.detailsPanel.SetViewButtonsEnabled (isEnabled);
    }

    // the properties are not shown for the moment: the details panel contains the cube view, rotation and move buttons
    AddObject3DProperties (model, object3D)
    {

    }

    AddMaterialProperties (material)
    {

    }
}
