import { GetFileExtension, TransformFileHostUrls } from '../engine/io/fileutils.js';
import { InputFilesFromFileObjects, InputFilesFromUrls } from '../engine/import/importerfiles.js';
import { ImportErrorCode, ImportSettings } from '../engine/import/importer.js';
import { Camera, NavigationMode, ProjectionMode } from '../engine/viewer/camera.js';
import { RGBColor } from '../engine/model/color.js';
import { Viewer } from '../engine/viewer/viewer.js';
import { AddDomElement, ShowDomElement, SetDomElementOuterHeight, CreateDomElement, GetDomElementOuterWidth } from '../engine/viewer/domutils.js';
import { CalculatePopupPositionToScreen, ShowListPopup } from './dialogs.js';
import { HandleEvent } from './eventhandler.js';
import { HashHandler } from './hashhandler.js';
import { Navigator, Selection, SelectionType } from './navigator.js';
import { CameraSettings, Settings, Theme } from './settings.js';
import { Sidebar } from './sidebar.js';
import { ThemeHandler } from './themehandler.js';
import { ThreeModelLoaderUI } from './threemodelloaderui.js';
import { Toolbar } from './toolbar.js';
// used only by the hidden toolbar buttons
// import { DownloadModel, ShowExportDialog } from './exportdialog.js';
// import { ShowSnapshotDialog } from './snapshotdialog.js';
import { AddSelect, AddSvgIconElement, GetFilesFromDataTransfer, InstallTooltip, IsSmallWidth } from './utils.js';
// import { ShowOpenUrlDialog } from './openurldialog.js';
// import { ShowSharingDialog } from './sharingdialog.js';
import { GetDefaultMaterials, ReplaceDefaultMaterialsColor } from '../engine/model/modelutils.js';
import { Direction } from '../engine/geometry/geometry.js';
import { Coord3D, CrossVector3D, DotVector3D } from '../engine/geometry/coord3d.js';
import { CubeView } from './sidebardetailspanel.js';
import { CookieGetBoolVal, CookieSetBoolVal } from './cookiehandler.js';
import { MeasureTool } from './measuretool.js';
import { HemiarchAxesTool } from './hemiarchaxestool.js';
import { CuspTool, DetectArchOrientation, GetModelUpDirection, SplitModelIntoArches } from './cusptool.js';
import { CreateArchBase, LoadDentalBase, upperBaseUrl } from './dentalbase.js';
import { ModelRotation } from './modelrotation.js';
import { AnnotationTool } from './annotationtool.js';
import { LoadingScreen } from './loadingscreen.js';
import { ChangeLanguage, GetLanguageCode, Languages } from './language.js';
import { SaveSession, TakeSession } from './session.js';
import { ConvertModelToThreeObject, ModelToThreeConversionOutput, ModelToThreeConversionParams } from '../engine/threejs/threeconverter.js';
import { CloseAllDialogs } from './dialog.js';
import { CreateVerticalSplitter } from './splitter.js';
import { EnumeratePlugins, PluginType } from './pluginregistry.js';
import { EnvironmentSettings } from '../engine/viewer/shadingmodel.js';
import { IntersectionMode } from '../engine/viewer/viewermodel.js';
import { Loc } from '../engine/core/localization.js';
import * as THREE from 'three';

// pause (milliseconds) after the last rotation click before the dental objects are computed again
const dentalUpdateDelay = 400;

// Replaces the index and the material groups of a geometry. The geometry is disposed first: three.js frees the GPU
// buffer of an index only together with its geometry, so the buffer of the replaced index would stay allocated.
function SetGeometryIndex (geometry, index, groups)
{
    geometry.dispose ();
    geometry.setIndex (index);
    geometry.clearGroups ();
    for (let group of groups) {
        geometry.addGroup (group.start, group.count, group.materialIndex);
    }
}

const WebsiteUIState =
{
    Undefined : 0,
    Intro : 1,
    Model : 2,
    Loading : 3
};

class WebsiteLayouter
{
    constructor (parameters, navigator, sidebar, viewer, measureTool, cuspTool, hemiarchAxesTool, annotationTool)
    {
        this.parameters = parameters;
        this.navigator = navigator;
        this.sidebar = sidebar;
        this.viewer = viewer;
        this.measureTool = measureTool;
        this.cuspTool = cuspTool;
        this.hemiarchAxesTool = hemiarchAxesTool;
        this.annotationTool = annotationTool;
        this.limits = {
            minPanelWidth : 290,
            minCanvasWidth : 100
        };
    }

    Init ()
    {
        this.InstallSplitter (this.parameters.navigatorSplitterDiv, this.parameters.navigatorDiv, (originalWidth, xDiff) => {
            let newWidth = originalWidth + xDiff;
            this.OnSplitterDragged (newWidth - this.navigator.GetWidth (), 0);
        });

        this.InstallSplitter (this.parameters.sidebarSplitterDiv, this.parameters.sidebarDiv, (originalWidth, xDiff) => {
            let newWidth = originalWidth - xDiff;
            this.OnSplitterDragged (0, newWidth - this.sidebar.GetWidth ());
        });

        this.Resize ();
    }

    InstallSplitter (splitterDiv, resizedDiv, onSplit)
    {
        let originalWidth = null;
        CreateVerticalSplitter (splitterDiv, {
            onSplitStart : () => {
                originalWidth = GetDomElementOuterWidth (resizedDiv);
            },
            onSplit : (xDiff) => {
                onSplit (originalWidth, xDiff);
            }
        });
    }

    OnSplitterDragged (leftDiff, rightDiff)
    {
        let windowWidth = window.innerWidth;

        let navigatorWidth = this.navigator.GetWidth ();
        let sidebarWidth = this.sidebar.GetWidth ();

        let leftWidth = GetDomElementOuterWidth (this.parameters.leftContainerDiv);
        let rightWidth = GetDomElementOuterWidth (this.parameters.rightContainerDiv);

        let newLeftWidth = leftWidth + leftDiff;
        let newRightWidth = rightWidth + rightDiff;
        let contentNewWidth = windowWidth - newLeftWidth - newRightWidth;

        let isNavigatorVisible = this.navigator.IsPanelsVisible ();
        let isSidebarVisible = this.sidebar.IsPanelsVisible ();

        if (isNavigatorVisible && newLeftWidth < this.limits.minPanelWidth) {
            newLeftWidth = this.limits.minPanelWidth;
        }

        if (isSidebarVisible && newRightWidth < this.limits.minPanelWidth) {
            newRightWidth = this.limits.minPanelWidth;
        }

        if (contentNewWidth < this.limits.minCanvasWidth) {
            if (leftDiff > 0) {
                newLeftWidth = windowWidth - newRightWidth - this.limits.minCanvasWidth;
            } else if (rightDiff > 0) {
                newRightWidth = windowWidth - newLeftWidth - this.limits.minCanvasWidth;
            }
        }

        if (isNavigatorVisible) {
            let newNavigatorWidth = navigatorWidth + (newLeftWidth - leftWidth);
            this.navigator.SetWidth (newNavigatorWidth);
        }
        if (isSidebarVisible) {
            let newSidebarWidth = sidebarWidth + (newRightWidth - rightWidth);
            this.sidebar.SetWidth (newSidebarWidth);
        }

        this.Resize ();
    }

    Resize ()
    {
        let windowWidth = window.innerWidth;
        let windowHeight = window.innerHeight;
        let headerHeight = this.parameters.headerDiv.offsetHeight;

        let leftWidth = 0;
        let rightWidth = 0;
        let safetyMargin = 0;
        if (!IsSmallWidth ()) {
            leftWidth = GetDomElementOuterWidth (this.parameters.leftContainerDiv);
            rightWidth = GetDomElementOuterWidth (this.parameters.rightContainerDiv);
            safetyMargin = 1;
        }

        let contentWidth = windowWidth - leftWidth - rightWidth;
        let contentHeight = windowHeight - headerHeight;

        if (contentWidth < this.limits.minCanvasWidth) {
            let neededIncrease = this.limits.minCanvasWidth - contentWidth;

            let isNavigatorVisible = this.navigator.IsPanelsVisible ();
            let isSidebarVisible = this.sidebar.IsPanelsVisible ();

            if (neededIncrease > 0 && isNavigatorVisible) {
                let navigatorDecrease = Math.min (neededIncrease, leftWidth - this.limits.minPanelWidth);
                this.navigator.SetWidth (this.navigator.GetWidth () - navigatorDecrease);
                neededIncrease = neededIncrease - navigatorDecrease;
            }

            if (neededIncrease > 0 && isSidebarVisible) {
                let sidebarDecrease = Math.min (neededIncrease, rightWidth - this.limits.minPanelWidth);
                this.sidebar.SetWidth (this.sidebar.GetWidth () - sidebarDecrease);
            }

            leftWidth = GetDomElementOuterWidth (this.parameters.leftContainerDiv);
            rightWidth = GetDomElementOuterWidth (this.parameters.rightContainerDiv);
            contentWidth = windowWidth - leftWidth - rightWidth;
        }

        this.navigator.Resize (contentHeight);
        SetDomElementOuterHeight (this.parameters.navigatorSplitterDiv, contentHeight);

        this.sidebar.Resize (contentHeight);
        SetDomElementOuterHeight (this.parameters.sidebarSplitterDiv, contentHeight);

        SetDomElementOuterHeight (this.parameters.introDiv, contentHeight);
        this.viewer.Resize (contentWidth - safetyMargin, contentHeight);

        this.measureTool.Resize ();
        this.cuspTool.Resize ();
        this.hemiarchAxesTool.Resize ();
        this.annotationTool.Resize ();
    }
}

export class Website
{
    constructor (parameters)
    {
        this.parameters = parameters;
        this.settings = new Settings (Theme.Light);
        this.cameraSettings = new CameraSettings ();
        this.viewer = new Viewer ();
        this.measureTool = new MeasureTool (this.viewer, this.settings);
        this.cuspTool = new CuspTool (this.viewer);
        // lines drawn on the grid plane: they live in the grid group and go away with the grid
        this.hemiarchAxesTool = new HemiarchAxesTool (this.viewer, this.cuspTool);
        this.cuspTool.SetGridRemovedHandler (() => {
            this.hemiarchAxesTool.OnGridRemoved ();
        });
        this.hemiarchAxesTool.SetCrossingsHandler ((crossings) => {
            this.ShowPoints (crossings);
        });
        this.cuspTool.SetStateHandler (() => {
            this.UpdateDetailsAvailability ();
        });
        // snapshot mode: frozen view with pen and text notes
        this.annotationTool = new AnnotationTool (this.viewer);
        this.hashHandler = new HashHandler ();
        this.toolbar = new Toolbar (this.parameters.toolbarDiv);
        this.navigator = new Navigator (this.parameters.navigatorDiv);
        this.sidebar = new Sidebar (this.parameters.sidebarDiv, this.settings);
        // covers the page while the model loads and while the dental steps run
        this.loadingScreen = new LoadingScreen ();
        this.modelLoaderUI = new ThreeModelLoaderUI (this.loadingScreen);
        this.themeHandler = new ThemeHandler ();
        this.highlightColor = new RGBColor (142, 201, 240);
        this.uiState = WebsiteUIState.Undefined;
        this.layouter = new WebsiteLayouter (this.parameters, this.navigator, this.sidebar, this.viewer, this.measureTool, this.cuspTool, this.hemiarchAxesTool, this.annotationTool);
        this.model = null;
        // direction towards the incisors when the model is a single dental arch (world coordinates), used by the
        // cube views; null for other models
        this.archFront = null;
        // virtual model base of an upper arch (extra object, the gum of the main model is cut where it starts), null
        // when there is none
        this.archBase = null;
        // the displayed three.js object, needed by the cusp tool to place markers and grids
        this.mainThreeObject = null;
        // rotation of the model data chosen with the rotation buttons, null without a model
        this.modelRotation = null;
        // timer of the update of the dental objects after a rotation or a move (see OnModelTransformed)
        this.dentalUpdateTimeout = null;
        // changes when the model or its rotation changes, so a dental update still waiting for the base file can tell
        // that it is outdated
        this.dentalUpdateId = 0;
        // model rotation and move (ModelRotation.GetState) when the arches were split and when the cusps and the grids
        // were built, stored with the session so they can be built again the same way (see RestoreSession)
        this.splitRotationState = null;
        this.gridRotationState = null;
        // session saved before the reload of a language change, restored when its model is loaded again
        this.pendingSession = null;
    }

    Load ()
    {
        this.settings.LoadFromCookies ();
        this.cameraSettings.LoadFromCookies ();
        // fixed for the dental use (their toolbar buttons are hidden): orthographic camera, so sizes do not change with
        // the distance and the view can be compared with the grid, and fixed up vector, so the occlusal direction stays
        // up. They are not saved, the cookies keep the choice made with the buttons.
        this.cameraSettings.navigationMode = NavigationMode.FixedUpVector;
        this.cameraSettings.projectionMode = ProjectionMode.Orthographic;

        this.SwitchTheme (this.settings.themeId, false);
        HandleEvent ('theme_on_load', this.settings.themeId === Theme.Light ? 'light' : 'dark');

        EnumeratePlugins (PluginType.Header, (plugin) => {
            plugin.registerButtons ({
                createHeaderButton : (icon, title, link) => {
                    this.CreateHeaderButton (icon, title, link);
                }
            });
        });
        this.InitLanguageSelect ();

        this.InitViewer ();
        this.InitToolbar ();
        this.InitDragAndDrop ();
        this.InitSidebar ();
        this.InitNavigator ();

        this.viewer.SetMouseClickHandler (this.OnModelClicked.bind (this));
        this.viewer.SetMouseMoveHandler (this.OnModelMouseMoved.bind (this));
        this.viewer.SetContextMenuHandler (this.OnModelContextMenu.bind (this));
        // after a manual rotation the camera no longer looks from a cube face
        this.viewer.SetUserOrbitHandler (() => {
            this.sidebar.SetActiveCubeView (null);
        });
        // while the view moves (cube views, fit to window, arch view) the cube view, rotation and move buttons are
        // disabled: a rotation or a move is relative to the screen, which is changing
        this.viewer.SetCameraAnimationHandler ((isAnimating) => {
            this.sidebar.SetViewButtonsEnabled (!isAnimating);
        });

        this.layouter.Init ();
        this.SetUIState (WebsiteUIState.Intro);

        // after a language change the page reopens the model of the saved session, otherwise the one in the address
        TakeSession ().then ((session) => {
            this.hashHandler.SetEventListener (this.OnHashChange.bind (this));
            if (session !== null && session.files.length > 0) {
                this.pendingSession = session;
                this.LoadModelFromFileList (session.files.map ((file) => new File ([file.content], file.name)));
            } else {
                this.OnHashChange ();
            }
        });

        window.addEventListener ('resize', () => {
			this.layouter.Resize ();
		});
    }

    HasLoadedModel ()
    {
        return this.model !== null;
    }

    SetUIState (uiState)
    {
        function ShowOnlyOnModelElements (show)
        {
            let root = document.querySelector (':root');
            root.style.setProperty ('--ov_only_on_model_display', show ? 'inherit' : 'none');
        }

        if (this.uiState === uiState) {
            return;
        }

        this.uiState = uiState;
        if (this.uiState === WebsiteUIState.Intro) {
            ShowDomElement (this.parameters.introDiv, true);
            ShowDomElement (this.parameters.headerDiv, true);
            ShowDomElement (this.parameters.mainDiv, false);
            ShowOnlyOnModelElements (false);
        } else if (this.uiState === WebsiteUIState.Model) {
            ShowDomElement (this.parameters.introDiv, false);
            ShowDomElement (this.parameters.headerDiv, true);
            ShowDomElement (this.parameters.mainDiv, true);
            ShowOnlyOnModelElements (true);
            this.UpdatePanelsVisibility ();
        } else if (this.uiState === WebsiteUIState.Loading) {
            ShowDomElement (this.parameters.introDiv, false);
            ShowDomElement (this.parameters.headerDiv, true);
            ShowDomElement (this.parameters.mainDiv, false);
            ShowOnlyOnModelElements (false);
        }

        this.layouter.Resize ();
    }

    ClearModel ()
    {
        CloseAllDialogs ();

        this.model = null;
        this.viewer.Clear ();

        this.parameters.fileNameDiv.innerHTML = '';

        this.navigator.Clear ();
        this.sidebar.Clear ();

        this.measureTool.SetActive (false);
        this.annotationTool.SetActive (false, false);
        this.cuspTool.SetGridActive (false, null, null);
        this.CancelDentalUpdate ();
        this.archFront = null;
        this.archBase = null;
        this.modelRotation = null;
        this.sidebar.SetActiveCubeView (null);
    }

    OnModelLoaded (importResult, threeObject)
    {
        this.model = importResult.model;
        this.importResult = importResult;
        // the arch split is done again for every newly loaded model
        this.archesSplit = false;
        this.mainThreeObject = threeObject;
        // the rotation buttons rotate the model data around the center of the loaded model
        this.modelRotation = new ModelRotation (this.model, threeObject);
        this.CancelDentalUpdate ();
        this.parameters.fileNameDiv.innerHTML = importResult.mainFile;
        this.viewer.SetMainObject (threeObject);
        this.viewer.SetUpVector (Direction.Y, false);
        this.navigator.FillTree (importResult);
        this.sidebar.UpdateControlsVisibility ();
        this.FitModelToWindow (true);
        this.archFront = null;
        this.RemoveArchBase ();
        this.sidebar.SetActiveCubeView (null);
        this.splitRotationState = null;
        this.gridRotationState = null;
        // the model of a saved session gets back the state it had before the language change
        let session = this.pendingSession;
        this.pendingSession = null;
        if (session !== null) {
            this.loadingScreen.Run (Loc ('Restoring the session'), (done) => {
                this.RestoreSession (session, done);
            });
            return;
        }
        // the arch detection segments the teeth: it runs after the model is displayed, behind the loading screen
        this.loadingScreen.Run (Loc ('Recognizing the dental arch'), (done) => {
            this.SetArchView (importResult.model);
            done ();
        });
    }

    // State of the work to restore after the reload of a language change: the files of the model, the model rotation
    // and move, what was split and built, the mesh visibility and selection, the up vector and the camera. The
    // measurement and the snapshot are not kept.
    CreateSession ()
    {
        let ToPlain = (coord) => ({ x : coord.x, y : coord.y, z : coord.z });
        let files = [];
        for (let file of this.modelLoaderUI.GetImporter ().GetFileList ().GetFiles ()) {
            // stored as it is (ArrayBuffer, or text): IndexedDB keeps a copy, and gives back a copy in memory that
            // does not depend on the stored record
            if (file.content !== null) {
                files.push ({ name : file.name, content : file.content });
            }
        }
        // meshes by their order in the model, which is the same when the model is loaded and split again
        let hiddenMeshes = [];
        let selectedMesh = null;
        let selectedMeshId = this.navigator.GetSelectedMeshId ();
        let meshIndex = 0;
        this.model.EnumerateMeshInstances ((meshInstance) => {
            let meshInstanceId = meshInstance.GetId ();
            if (!this.navigator.IsMeshVisible (meshInstanceId)) {
                hiddenMeshes.push (meshIndex);
            }
            if (selectedMeshId !== null && meshInstanceId.IsEqual (selectedMeshId)) {
                selectedMesh = meshIndex;
            }
            meshIndex += 1;
        });
        // the grid is built again from its points at the rotation it had; with the grid on but not built, the points
        // are picked again
        let gridPoints = null;
        let gridRotation = null;
        if (this.cuspTool.HasGrid () && this.gridRotationState !== null) {
            gridPoints = this.cuspTool.GetGridPoints ();
            gridRotation = this.gridRotationState;
        }
        let camera = this.viewer.GetCamera ();
        return {
            files : files,
            rotation : this.modelRotation.GetState (),
            splitRotation : this.archesSplit ? this.splitRotationState : null,
            gridActive : this.cuspTool.IsGridActive (),
            gridPoints : gridPoints,
            // lines on the grid plane, in the coordinates of the grid group
            hemiarchPoints : gridPoints !== null ? this.hemiarchAxesTool.GetPoints () : null,
            gridRotation : gridRotation,
            cuspsVisible : this.cuspTool.AreCuspsVisible (),
            gridBarsVisible : this.cuspTool.AreGridBarsVisible (),
            up : ToPlain (this.viewer.GetUpVectorDirection ()),
            archFront : this.archFront !== null ? ToPlain (this.archFront) : null,
            camera : { eye : ToPlain (camera.eye), center : ToPlain (camera.center), up : ToPlain (camera.up), fov : camera.fov },
            hiddenMeshes : hiddenMeshes,
            selectedMesh : selectedMesh,
            cubeView : this.sidebar.GetActiveCubeView ()
        };
    }

    // Brings the model just loaded back to the saved state, behind the loading screen (done hides it). The arches are
    // split and the grid is built from its points with the rotation and the move they had at that time, then the model
    // goes to its last position and the point markers follow it, as they did before the reload: the grid stays where it
    // was. A grid whose points were still being picked starts again from the first point.
    RestoreSession (session, done)
    {
        let ToCoord = (plain) => new Coord3D (plain.x, plain.y, plain.z);
        let modelRotation = this.modelRotation;
        // a new model loaded meanwhile has its own ModelRotation (the arch split keeps the same one)
        let IsOutdated = () => this.modelRotation !== modelRotation;
        let SetRotation = (state) => {
            modelRotation.SetState (state);
            this.viewer.UpdateMainObject ();
        };

        this.SetNearestUpVector (ToCoord (session.up));
        this.archFront = (session.archFront !== null ? ToCoord (session.archFront) : null);

        let RestoreView = () => {
            if (IsOutdated ()) {
                done ();
                return;
            }
            SetRotation (session.rotation);
            this.cuspTool.FollowModelTransformation (this.model);
            if (this.cuspTool.IsGridActive ()) {
                this.cuspTool.SetCuspsVisible (session.cuspsVisible);
                this.cuspTool.SetGridBarsVisible (session.gridBarsVisible !== false);
            }
            let meshInstanceIds = [];
            this.model.EnumerateMeshInstances ((meshInstance) => {
                meshInstanceIds.push (meshInstance.GetId ());
            });
            for (let meshIndex of session.hiddenMeshes) {
                if (meshIndex < meshInstanceIds.length && this.navigator.IsMeshVisible (meshInstanceIds[meshIndex])) {
                    this.navigator.ToggleMeshVisibility (meshInstanceIds[meshIndex]);
                }
            }
            // the grid built again selects its arch: the saved selection replaces it
            if (session.selectedMesh !== null && session.selectedMesh < meshInstanceIds.length) {
                this.navigator.SetSelection (new Selection (SelectionType.Mesh, meshInstanceIds[session.selectedMesh]));
            } else {
                this.navigator.SetSelection (null);
            }
            let camera = session.camera;
            this.viewer.SetCamera (new Camera (ToCoord (camera.eye), ToCoord (camera.center), ToCoord (camera.up), camera.fov));
            this.sidebar.SetActiveCubeView (session.cubeView);
            done ();
        };

        let RestoreGrid = () => {
            let gridPoints = session.gridPoints || null;
            if (IsOutdated () || (!session.gridActive && gridPoints === null)) {
                RestoreView ();
                return;
            }
            // building the grid from its points is immediate; a grid turned off is built and hidden, so turning it
            // on shows it as it was
            if (gridPoints !== null) {
                SetRotation (session.gridRotation);
            }
            this.cuspTool.SetGridActive (true, this.model, this.mainThreeObject, gridPoints);
            if (session.hemiarchPoints) {
                this.hemiarchAxesTool.Restore (session.hemiarchPoints);
            }
            if (!session.gridActive) {
                this.cuspTool.SetGridActive (false, this.model, this.mainThreeObject);
            }
            RestoreView ();
        };

        if (session.splitRotation === null) {
            RestoreGrid ();
            return;
        }
        SetRotation (session.splitRotation);
        this.loadingScreen.Run (Loc ('Splitting the arches'), (splitDone) => {
            if (IsOutdated ()) {
                splitDone ();
                done ();
                return;
            }
            this.SplitArches (() => {
                splitDone ();
                RestoreGrid ();
            });
        });
    }

    // Saves the session and reloads the page in the new language; when the session cannot be saved, it asks whether
    // to change the language anyway, closing the model. onCancel runs when the language is not changed.
    ChangeLanguageKeepingSession (code, onCancel)
    {
        if (this.model === null) {
            ChangeLanguage (code);
            return;
        }
        if (this.annotationTool.HasUnsavedAnnotations () && !window.confirm (Loc ('The snapshot notes are not saved and are lost when the language changes. Continue?'))) {
            onCancel ();
            return;
        }
        // on success the screen stays until the page is reloaded, so nothing changes after the session was saved
        this.loadingScreen.Run (Loc ('Saving the session'), (done) => {
            SaveSession (this.CreateSession ()).then (() => {
                ChangeLanguage (code);
            }).catch (() => {
                done ();
                if (window.confirm (Loc ('Changing the language reloads the page and closes the loaded model. Continue?'))) {
                    ChangeLanguage (code);
                } else {
                    onCancel ();
                }
            });
        });
    }

    // For a single dental arch the up vector is set to the arch axis and the camera looks at the chewing surfaces,
    // where the grid lies: from the top for a lower arch, from the bottom for an upper one.
    SetArchView (model)
    {
        if (this.model !== model) {
            return;
        }
        let arch = DetectArchOrientation (model);
        if (arch === null) {
            return;
        }
        this.SetNearestUpVector (this.ModelToWorld (arch.up));
        this.archFront = this.ModelToWorld (arch.front);
        if (!arch.isUpper) {
            this.SetCubeView (CubeView.Top, false);
            return;
        }
        // The virtual model base is disabled for now. To enable it again, restore the AddArchBase call below in place
        // of the SetCubeView call, and the one in UpdateDentalObjects.
        // An upper arch gets the virtual model base in place of the outer gum; the view waits for it, so the base is
        // framed too.
        // this.AddArchBase (model, arch, () => {
        //     this.SetCubeView (CubeView.Bottom, false);
        // });
        this.SetCubeView (CubeView.Bottom, false);
    }

    // The viewer supports only X, Y and Z as up vector: sets the nearest one to the direction (world coordinates),
    // flipped if needed.
    SetNearestUpVector (up)
    {
        let components = [up.x, up.y, up.z];
        let upIndex = 0;
        for (let i = 1; i < 3; i++) {
            if (Math.abs (components[i]) > Math.abs (components[upIndex])) {
                upIndex = i;
            }
        }
        this.viewer.SetUpVector ([Direction.X, Direction.Y, Direction.Z][upIndex], false);
        if (components[upIndex] < 0.0) {
            this.viewer.FlipUpVector ();
        }
    }

    // Converts a direction of the model to world coordinates (the displayed object is rotated by the model loader).
    ModelToWorld (vector)
    {
        let world = new THREE.Vector3 (vector.x, vector.y, vector.z).applyQuaternion (this.mainThreeObject.quaternion);
        return new Coord3D (world.x, world.y, world.z);
    }

    // Loads the virtual base of an upper arch (arch is the result of DetectArchOrientation), places it and hides the gum
    // beyond its cut. onReady runs also when the base can not be built, but not when the model or its rotation changed
    // while the base file was loading.
    AddArchBase (model, arch, onReady)
    {
        let updateId = this.dentalUpdateId;
        LoadDentalBase (upperBaseUrl, (baseModel) => {
            if (this.model !== model || this.dentalUpdateId !== updateId) {
                return;
            }
            this.RemoveArchBase ();
            let base = (baseModel !== null ? CreateArchBase (model, arch, baseModel) : null);
            if (base !== null) {
                this.archBase = base.object;
                this.archBase.quaternion.copy (this.mainThreeObject.quaternion);
                this.viewer.AddExtraObject (this.archBase);
                // the gum beyond the cut is hidden: the base takes its place
                this.HideCutTriangles (base.IsKept);
            }
            onReady ();
        });
    }

    // Removes the virtual base and shows the gum hidden by its cut again.
    RemoveArchBase ()
    {
        if (this.archBase !== null) {
            this.viewer.RemoveExtraObject (this.archBase);
            this.archBase = null;
        }
        this.ShowCutTriangles ();
    }

    // Hides the triangles of the displayed model that are not kept by IsKept (model coordinates): the geometry index
    // keeps only the other triangles, so the cut part is neither drawn nor picked, while the model data and the tools
    // working on it are not affected. The uncut index is kept, for ShowCutTriangles and for the next cut.
    HideCutTriangles (IsKept)
    {
        this.mainThreeObject.updateMatrixWorld (true);
        let toModel = new THREE.Matrix4 ().copy (this.mainThreeObject.matrixWorld).invert ();
        this.mainThreeObject.traverse ((object) => {
            if (!object.isMesh) {
                return;
            }
            let geometry = object.geometry;
            if (geometry.userData.uncut === undefined) {
                geometry.userData.uncut = {
                    index : geometry.getIndex (),
                    groups : geometry.groups.map ((group) => Object.assign ({}, group))
                };
            }
            let uncut = geometry.userData.uncut;
            let positions = geometry.getAttribute ('position');
            let matrix = new THREE.Matrix4 ().multiplyMatrices (toModel, object.matrixWorld);
            let point = new THREE.Vector3 ();
            let isKept = new Uint8Array (positions.count);
            for (let i = 0; i < positions.count; i++) {
                isKept[i] = IsKept (point.fromBufferAttribute (positions, i).applyMatrix4 (matrix)) ? 1 : 0;
            }
            let index = uncut.index;
            let GetVertex = (i) => (index !== null ? index.getX (i) : i);
            // the material groups are rebuilt on the filtered index
            let groups = uncut.groups.length > 0 ? uncut.groups : [{ start : 0, count : (index !== null ? index.count : positions.count), materialIndex : 0 }];
            let keptIndex = [];
            let keptGroups = [];
            for (let group of groups) {
                let start = keptIndex.length;
                for (let i = group.start; i < group.start + group.count; i += 3) {
                    let triangle = [GetVertex (i), GetVertex (i + 1), GetVertex (i + 2)];
                    if (triangle.every ((vertex) => isKept[vertex] === 1)) {
                        keptIndex.push (...triangle);
                    }
                }
                keptGroups.push ({ start : start, count : keptIndex.length - start, materialIndex : group.materialIndex });
            }
            SetGeometryIndex (geometry, keptIndex, uncut.groups.length > 0 ? keptGroups : []);
        });
        this.viewer.UpdateMainObject ();
    }

    // Shows again the triangles hidden by HideCutTriangles.
    ShowCutTriangles ()
    {
        if (this.mainThreeObject === null) {
            return;
        }
        let isChanged = false;
        this.mainThreeObject.traverse ((object) => {
            if (!object.isMesh || object.geometry.userData.uncut === undefined) {
                return;
            }
            let uncut = object.geometry.userData.uncut;
            SetGeometryIndex (object.geometry, uncut.index, uncut.groups);
            delete object.geometry.userData.uncut;
            isChanged = true;
        });
        if (isChanged) {
            this.viewer.UpdateMainObject ();
        }
    }

    // Bounding sphere of the visible meshes and of the model base, used to frame the model.
    GetModelBoundingSphere ()
    {
        let boundingBox = this.viewer.GetBoundingBox ((meshUserData) => {
            return this.navigator.IsMeshVisible (meshUserData.originalMeshInstance.id);
        });
        if (boundingBox === null) {
            return null;
        }
        if (this.archBase !== null) {
            boundingBox.union (new THREE.Box3 ().setFromObject (this.archBase));
        }
        return boundingBox.getBoundingSphere (new THREE.Sphere ());
    }

    // Splits the model into arch meshes once; the callback runs also when the model cannot be split.
    SplitArches (onDone)
    {
        if (this.model === null || this.mainThreeObject === null) {
            return;
        }
        if (this.archesSplit) {
            onDone ();
            return;
        }
        let up = GetModelUpDirection (this.viewer, this.mainThreeObject);
        // the split model copies the vertices with the rotation and the move they have now
        let splitMatrix = this.modelRotation.GetMatrix ();
        let splitModel = SplitModelIntoArches (this.model, up);
        if (splitModel === null) {
            onDone ();
            return;
        }
        let rotation = this.mainThreeObject.quaternion.clone ();
        let params = new ModelToThreeConversionParams ();
        ConvertModelToThreeObject (splitModel, params, new ModelToThreeConversionOutput (), {
            onTextureLoaded : () => {
                this.viewer.Render ();
            },
            onModelLoaded : (threeObject) => {
                // keep the orientation of the old object, so the view does not jump
                threeObject.quaternion.copy (rotation);
                this.archesSplit = true;
                this.splitRotationState = this.modelRotation.GetState ();
                this.cuspTool.SetArchFilter (true);
                this.model = splitModel;
                // the navigator reads the model from the import result: a copy points it to the split model
                this.importResult = Object.assign (Object.create (Object.getPrototypeOf (this.importResult)), this.importResult, { model : splitModel });
                this.mainThreeObject = threeObject;
                this.modelRotation.ReplaceModel (splitModel, threeObject, splitMatrix);
                this.viewer.SetMainObject (threeObject);
                this.navigator.Clear ();
                this.navigator.FillTree (this.importResult);
                this.sidebar.UpdateControlsVisibility ();
                onDone ();
            }
        });
    }

    // Rotates the model data around an axis of the screen (see ModelRotation).
    RotateModel (direction, angle)
    {
        // the buttons are disabled while the view moves, a rotation or a move is relative to the screen
        if (this.modelRotation === null || this.viewer.IsCameraAnimating ()) {
            return;
        }
        this.modelRotation.Rotate (this.viewer.GetCamera (), direction, angle);
        this.OnModelTransformed ();
    }

    ResetModelRotation ()
    {
        // the buttons are disabled while the view moves, a rotation or a move is relative to the screen
        if (this.modelRotation === null || this.viewer.IsCameraAnimating ()) {
            return;
        }
        this.modelRotation.Reset ();
        this.OnModelTransformed ();
    }

    // Moves the model data along an axis of the screen (see ModelRotation).
    MoveModel (direction, distance)
    {
        // the buttons are disabled while the view moves, a rotation or a move is relative to the screen
        if (this.modelRotation === null || this.viewer.IsCameraAnimating ()) {
            return;
        }
        this.modelRotation.Move (this.viewer.GetCamera (), direction, distance);
        this.OnModelTransformed ();
    }

    ResetModelMove ()
    {
        // the buttons are disabled while the view moves, a rotation or a move is relative to the screen
        if (this.modelRotation === null || this.viewer.IsCameraAnimating ()) {
            return;
        }
        this.modelRotation.ResetMove ();
        this.OnModelTransformed ();
    }

    // After a rotation or a move only the model moves: the reference grid stays where it is and the point markers
    // follow the teeth, without computing anything again, so it is immediate. The camera, the up vector and the front of the cube views
    // do not move either. The measurement and the base, which belong to the old orientation, are removed. When the
    // grid is on but nothing was built (e.g. the split failed in the old orientation), the arches are split and the
    // grids are built again after a short pause, so a series of clicks computes them only once.
    OnModelTransformed ()
    {
        this.CancelDentalUpdate ();
        this.measureTool.ClearMeasurement ();
        this.RemoveArchBase ();
        this.sidebar.SetActiveCubeView (null);
        this.viewer.UpdateMainObject ();
        if (this.cuspTool.FollowModelTransformation (this.model) || !this.cuspTool.IsGridActive ()) {
            return;
        }
        this.dentalUpdateTimeout = setTimeout (() => {
            this.dentalUpdateTimeout = null;
            this.UpdateDentalObjects ();
        }, dentalUpdateDelay);
    }

    // Stops the waiting dental update, and the base loading of a running one.
    CancelDentalUpdate ()
    {
        if (this.dentalUpdateTimeout !== null) {
            clearTimeout (this.dentalUpdateTimeout);
            this.dentalUpdateTimeout = null;
        }
        this.dentalUpdateId += 1;
    }

    // Runs after a rotation only when the grid is on but the tool shows nothing for the model: recognizes the arch of
    // the rotated model again (the cube views follow its new front, an upper arch would get its base and its cut again,
    // disabled for now), splits the arches and starts the picking of the grid points.
    UpdateDentalObjects ()
    {
        this.loadingScreen.Run (Loc ('Recognizing the dental arch'), (done) => {
            let model = this.model;
            if (model === null) {
                done ();
                return;
            }
            let arch = DetectArchOrientation (model);
            if (arch !== null) {
                this.archFront = this.ModelToWorld (arch.front);
                // virtual model base disabled for now (see SetArchView)
                // if (arch.isUpper) {
                //     this.AddArchBase (model, arch, () => {});
                // }
            }
            if (this.cuspTool.IsGridActive ()) {
                // like the grid button: the arches are split first, which may have failed in the old orientation
                this.RunGridSteps (() => {
                    this.cuspTool.Refresh (this.model, this.mainThreeObject);
                });
            }
            done ();
        });
    }

    // Splits the arches (once, it segments the teeth and blocks the page for a while, so it runs behind the loading
    // screen) and then runs showObjects, which starts the picking of the grid points.
    RunGridSteps (showObjects)
    {
        let ShowObjects = () => {
            if (this.model !== null) {
                showObjects ();
            }
        };
        if (this.archesSplit) {
            ShowObjects ();
            return;
        }
        this.loadingScreen.Run (Loc ('Splitting the arches'), (done) => {
            if (this.model === null) {
                done ();
                return;
            }
            this.SplitArches (() => {
                ShowObjects ();
                done ();
            });
        });
    }

    // The Details panel (cube views, rotation, move, hemiarch axes) is available only with a model and its reference
    // grid built and shown; the picking of the hemiarch axes stops when the grid is hidden.
    UpdateDetailsAvailability ()
    {
        let isAvailable = this.model !== null && this.cuspTool.IsGridActive () && this.cuspTool.HasGrid ();
        this.sidebar.SetDetailsAvailable (isAvailable);
        if (!isAvailable && this.hemiarchAxesTool.IsPicking ()) {
            this.hemiarchAxesTool.Clear ();
        }
    }

    // Selects the arch mesh with the given name, so its grid is shown (only once the model is split into arches).
    SelectArchMesh (archName)
    {
        if (!this.archesSplit || archName === null) {
            return;
        }
        this.model.EnumerateMeshInstances ((meshInstance) => {
            if (meshInstance.GetMesh ().GetName () === archName) {
                this.navigator.SetSelection (new Selection (SelectionType.Mesh, meshInstance.GetId ()));
            }
        });
    }

    // Starts the picking of the hemiarch axes and of the midline on the plane of the grid, which must be built. Its
    // arch is selected, so the grid is visible.
    StartHemiarchAxes ()
    {
        if (this.model === null) {
            return;
        }
        if (!this.cuspTool.IsGridActive () || !this.cuspTool.HasGrid ()) {
            window.alert (Loc ('Place the reference grid first: the axes are drawn on its plane.'));
            return;
        }
        this.measureTool.SetActive (false);
        this.SelectArchMesh (this.cuspTool.GetGridArch ());
        this.hemiarchAxesTool.Start ();
    }

    // Zooms out, keeping the view direction, until the model and the given points (world coordinates, e.g. the
    // crossings of the hemiarch axes) are all in the view; nothing moves when they are already visible.
    ShowPoints (points)
    {
        let boundingSphere = this.GetModelBoundingSphere ();
        if (boundingSphere === null || points.length === 0) {
            return;
        }
        let camera = this.viewer.GetCamera ();
        let center = new THREE.Vector3 (camera.center.x, camera.center.y, camera.center.z);
        let isVisible = points.every ((point) => this.viewer.IsPointInView (point));
        if (isVisible) {
            return;
        }
        // the sphere around the view center that holds the model and the points: only the zoom changes
        let radius = boundingSphere.center.distanceTo (center) + boundingSphere.radius;
        for (let point of points) {
            radius = Math.max (radius, point.distanceTo (center));
        }
        this.viewer.FitSphereToWindow (new THREE.Sphere (center, radius * 1.05), true);
    }

    OnModelClicked (button, mouseCoordinates)
    {
        if (button !== 1) {
            return;
        }

        if (this.measureTool.IsActive ()) {
            this.measureTool.Click (mouseCoordinates);
            return;
        }

        // the hemiarch axes take the click projected on the grid plane, on the model or not
        if (this.hemiarchAxesTool.IsPicking ()) {
            this.hemiarchAxesTool.Click (mouseCoordinates);
            return;
        }

        // while the grid waits for its points, a click on the model adds one, on the arch mesh under the mouse
        if (this.cuspTool.IsPicking ()) {
            let intersection = this.viewer.GetMeshIntersectionUnderMouse (IntersectionMode.MeshOnly, mouseCoordinates);
            if (intersection !== null) {
                let meshInstance = this.model.GetMeshInstance (intersection.object.userData.originalMeshInstance.id);
                this.cuspTool.PickPoint (intersection, meshInstance.GetMesh ().GetName ());
            }
            return;
        }

        let meshUserData = this.viewer.GetMeshUserDataUnderMouse (IntersectionMode.MeshAndLine, mouseCoordinates);
        if (meshUserData === null) {
            this.navigator.SetSelection (null);
        } else {
            this.navigator.SetSelection (new Selection (SelectionType.Mesh, meshUserData.originalMeshInstance.id));
        }
    }

    OnModelMouseMoved (mouseCoordinates)
    {
        if (this.measureTool.IsActive ()) {
            this.measureTool.MouseMove (mouseCoordinates);
        }
    }

    OnModelContextMenu (globalMouseCoordinates, mouseCoordinates)
    {
        let meshUserData = this.viewer.GetMeshUserDataUnderMouse (IntersectionMode.MeshAndLine, mouseCoordinates);
        let items = [];
        if (meshUserData === null) {
            items.push ({
                name : Loc ('Fit model to window'),
                icon : 'fit',
                onClick : () => {
                    this.FitModelToWindow (false);
                }
            });
            if (this.navigator.HasHiddenMesh ()) {
                items.push ({
                    name : Loc ('Show all meshes'),
                    icon : 'visible',
                    onClick : () => {
                        this.navigator.ShowAllMeshes (true);
                    }
                });
            }
        } else {
            // hidden for the dental use: selecting an arch already shows only its grid and cusps
            // items.push ({
            //     name : Loc ('Hide mesh'),
            //     icon : 'hidden',
            //     onClick : () => {
            //         this.navigator.ToggleMeshVisibility (meshUserData.originalMeshInstance.id);
            //     }
            // });
            items.push ({
                name : Loc ('Fit mesh to window'),
                icon : 'fit',
                onClick : () => {
                    this.navigator.FitMeshToWindow (meshUserData.originalMeshInstance.id);
                }
            });
            // hidden for the dental use, like Hide mesh
            // if (this.navigator.MeshItemCount () > 1) {
            //     let isMeshIsolated = this.navigator.IsMeshIsolated (meshUserData.originalMeshInstance.id);
            //     items.push ({
            //         name : isMeshIsolated ? Loc ('Remove isolation') : Loc ('Isolate mesh'),
            //         icon : isMeshIsolated ? 'deisolate' : 'isolate',
            //         onClick : () => {
            //             if (isMeshIsolated) {
            //                 this.navigator.ShowAllMeshes (true);
            //             } else {
            //                 this.navigator.IsolateMesh (meshUserData.originalMeshInstance.id);
            //             }
            //         }
            //     });
            // }
        }
        ShowListPopup (items, {
            calculatePosition : (contentDiv) => {
                return CalculatePopupPositionToScreen (globalMouseCoordinates, contentDiv);
            },
            onClick : (index) => {
                let clickedItem = items[index];
                clickedItem.onClick ();
            }
        });
    }

    OnHashChange ()
    {
        if (this.hashHandler.HasHash ()) {
            let urls = this.hashHandler.GetModelFilesFromHash ();
            if (urls === null) {
                return;
            }
            TransformFileHostUrls (urls);
            let importSettings = new ImportSettings ();
            importSettings.defaultLineColor = this.settings.defaultLineColor;
            importSettings.defaultColor = this.settings.defaultColor;
            let defaultColor = this.hashHandler.GetDefaultColorFromHash ();
            if (defaultColor !== null) {
                importSettings.defaultColor = defaultColor;
            }
            HandleEvent ('model_load_started', 'hash');
            this.LoadModelFromUrlList (urls, importSettings);
        } else {
            this.ClearModel ();
            this.SetUIState (WebsiteUIState.Intro);
        }
    }

    OpenFileBrowserDialog ()
    {
        this.parameters.fileInput.click ();
    }

    FitModelToWindow (onLoad)
    {
        let animation = !onLoad;
        let boundingSphere = this.GetModelBoundingSphere ();
        if (onLoad) {
            this.viewer.AdjustClippingPlanesToSphere (boundingSphere);
        }
        this.viewer.FitSphereToWindow (boundingSphere, animation);
    }

    // Looks at the visible meshes from one face of a cube aligned to the current up vector. For a dental arch the
    // front of the cube faces the incisors.
    SetCubeView (view, animation)
    {
        // a view can not be changed while the camera is still moving to the previous one
        if (this.viewer.IsCameraAnimating ()) {
            return;
        }
        let up = this.viewer.GetUpVectorDirection ();
        // the front matches the side the default camera looks from
        let front = (up.y !== 0.0 ? new Coord3D (0.0, 0.0, 1.0) : new Coord3D (0.0, -1.0, 0.0));
        // direction pointing to the top of the screen in the top and in the bottom view
        let topScreenUp = front.Clone ().MultiplyScalar (-1.0);
        let bottomScreenUp = front;
        if (this.archFront !== null) {
            let archFront = this.archFront.Clone ().Offset (up, -DotVector3D (this.archFront, up));
            if (archFront.Length () > 0.1) {
                // the incisors are at the top of the screen in both views, like in the reference grid
                front = archFront.Normalize ();
                topScreenUp = front;
                bottomScreenUp = front;
            }
        }
        let right = CrossVector3D (up, front);
        // top and bottom views are tilted by a tiny angle, otherwise the view direction would be parallel to the up
        // vector; tilting the eye away from the wanted screen up direction brings that direction to the top
        let tilt = 0.001;
        let eyeDirection = null;
        if (view === CubeView.Top) {
            eyeDirection = up.Clone ().MultiplyScalar (Math.cos (tilt)).Offset (topScreenUp, -Math.sin (tilt));
        } else if (view === CubeView.Bottom) {
            eyeDirection = up.Clone ().MultiplyScalar (-Math.cos (tilt)).Offset (bottomScreenUp, Math.sin (tilt));
        } else if (view === CubeView.Front) {
            eyeDirection = front;
        } else if (view === CubeView.Back) {
            eyeDirection = front.Clone ().MultiplyScalar (-1.0);
        } else if (view === CubeView.Right) {
            eyeDirection = right;
        } else if (view === CubeView.Left) {
            eyeDirection = right.Clone ().MultiplyScalar (-1.0);
        }
        if (eyeDirection === null) {
            return;
        }
        let boundingSphere = this.GetModelBoundingSphere ();
        // the buttons stay disabled until the camera arrives; the chosen view stays highlighted until the user
        // rotates the camera
        this.sidebar.SetActiveCubeView (view);
        this.viewer.FitSphereToWindowFromDirection (boundingSphere, eyeDirection, up, animation);
    }

    FitMeshToWindow (meshInstanceId)
    {
        let boundingSphere = this.viewer.GetBoundingSphere ((meshUserData) => {
            return meshUserData.originalMeshInstance.id.IsEqual (meshInstanceId);
        });
        this.viewer.FitSphereToWindow (boundingSphere, true);
    }

    FitMeshesToWindow (meshInstanceIdSet)
    {
        let meshInstanceIdKeys = new Set ();
        for (let meshInstanceId of meshInstanceIdSet) {
            meshInstanceIdKeys.add (meshInstanceId.GetKey ());
        }
        let boundingSphere = this.viewer.GetBoundingSphere ((meshUserData) => {
            return meshInstanceIdKeys.has (meshUserData.originalMeshInstance.id.GetKey ());
        });
        this.viewer.FitSphereToWindow (boundingSphere, true);
    }

    UpdateMeshesVisibility ()
    {
        this.viewer.SetMeshesVisibility ((meshUserData) => {
            return this.navigator.IsMeshVisible (meshUserData.originalMeshInstance.id);
        });
    }

    UpdateMeshesSelection ()
    {
        let selectedMeshId = this.navigator.GetSelectedMeshId ();
        // the selected mesh name is the arch name: the cusp tool shows only the grid of that arch
        let selectedArch = null;
        if (selectedMeshId !== null) {
            selectedArch = this.model.GetMeshInstance (selectedMeshId).GetMesh ().GetName ();
        }
        this.cuspTool.SetSelectedArch (selectedArch);
        this.viewer.SetMeshesHighlight (this.highlightColor, (meshUserData) => {
            if (selectedMeshId !== null && meshUserData.originalMeshInstance.id.IsEqual (selectedMeshId)) {
                return true;
            }
            return false;
        });
    }

    LoadModelFromUrlList (urls, settings)
    {
        let inputFiles = InputFilesFromUrls (urls);
        this.LoadModelFromInputFiles (inputFiles, settings);
        this.ClearHashIfNotOnlyUrlList ();
    }

    LoadModelFromFileList (files)
    {
        let importSettings = new ImportSettings ();
        importSettings.defaultLineColor = this.settings.defaultLineColor;
        importSettings.defaultColor = this.settings.defaultColor;
        let inputFiles = InputFilesFromFileObjects (files);
        this.LoadModelFromInputFiles (inputFiles, importSettings);
        this.ClearHashIfNotOnlyUrlList ();
    }

    LoadModelFromInputFiles (files, settings)
    {
        this.modelLoaderUI.LoadModel (files, settings, {
            onStart : () =>
            {
                this.SetUIState (WebsiteUIState.Loading);
                this.ClearModel ();
            },
            onFinish : (importResult, threeObject) =>
            {
                this.SetUIState (WebsiteUIState.Model);
                this.OnModelLoaded (importResult, threeObject);
                let importedExtension = GetFileExtension (importResult.mainFile);
                HandleEvent ('model_loaded', importedExtension);
            },
            onRender : () =>
            {
                this.viewer.Render ();
            },
            onError : (importError) =>
            {
                this.pendingSession = null;
                this.SetUIState (WebsiteUIState.Intro);
                let extensionStr = null;
                if (importError.mainFile !== null) {
                    extensionStr = GetFileExtension (importError.mainFile);
                } else {
                    let extensions = [];
                    let importer = this.modelLoaderUI.GetImporter ();
                    let fileList = importer.GetFileList ().GetFiles ();
                    for (let i = 0; i < fileList.length; i++) {
                        let extension = fileList[i].extension;
                        extensions.push (extension);
                    }
                    extensionStr = extensions.join (',');
                }
                if (importError.code === ImportErrorCode.NoImportableFile) {
                    HandleEvent ('no_importable_file', extensionStr);
                } else if (importError.code === ImportErrorCode.FailedToLoadFile) {
                    HandleEvent ('failed_to_load_file', extensionStr);
                } else if (importError.code === ImportErrorCode.ImportFailed) {
                    HandleEvent ('import_failed', extensionStr, {
                        error_message : importError.message
                    });
                }
            }
        });
    }

    ClearHashIfNotOnlyUrlList ()
    {
        let importer = this.modelLoaderUI.GetImporter ();
        let isOnlyUrl = importer.GetFileList ().IsOnlyUrlSource ();
        if (!isOnlyUrl && this.hashHandler.HasHash ()) {
            this.hashHandler.SkipNextEventHandler ();
            this.hashHandler.ClearHash ();
        }
    }

    UpdateEdgeDisplay ()
    {
        this.settings.SaveToCookies ();
        this.viewer.SetEdgeSettings (this.settings.edgeSettings);
    }

    UpdateEnvironmentMap ()
    {
        let envMapPath = 'assets/envmaps/' + this.settings.environmentMapName + '/';
        let envMapTextures = [
            envMapPath + 'posx.jpg',
            envMapPath + 'negx.jpg',
            envMapPath + 'posy.jpg',
            envMapPath + 'negy.jpg',
            envMapPath + 'posz.jpg',
            envMapPath + 'negz.jpg'
        ];
        let environmentSettings = new EnvironmentSettings (envMapTextures, this.settings.backgroundIsEnvMap);
        this.viewer.SetEnvironmentMapSettings (environmentSettings);
    }

    SwitchTheme (newThemeId, resetColors)
    {
        this.settings.themeId = newThemeId;
        this.themeHandler.SwitchTheme (this.settings.themeId);
        if (resetColors) {
            let defaultSettings = new Settings (this.settings.themeId);
            this.settings.backgroundColor = defaultSettings.backgroundColor;
            this.settings.defaultLineColor = defaultSettings.defaultLineColor;
            this.settings.defaultColor = defaultSettings.defaultColor;
            this.sidebar.UpdateControlsStatus ();

            this.viewer.SetBackgroundColor (this.settings.backgroundColor);
            let modelLoader = this.modelLoaderUI.GetModelLoader ();
            if (modelLoader.GetDefaultMaterials () !== null) {
                ReplaceDefaultMaterialsColor (this.model, this.settings.defaultColor, this.settings.defaultLineColor);
                modelLoader.ReplaceDefaultMaterialsColor (this.settings.defaultColor, this.settings.defaultLineColor);
            }
        }

        this.settings.SaveToCookies ();
    }

    InitViewer ()
    {
        let canvas = AddDomElement (this.parameters.viewerDiv, 'canvas');
        this.viewer.Init (canvas);
        this.viewer.SetEdgeSettings (this.settings.edgeSettings);
        this.viewer.SetBackgroundColor (this.settings.backgroundColor);
        this.viewer.SetNavigationMode (this.cameraSettings.navigationMode);
        this.viewer.SetProjectionMode (this.cameraSettings.projectionMode);
        this.UpdateEnvironmentMap ();
    }

    InitToolbar ()
    {
        function AddButton (toolbar, imageName, imageTitle, classNames, onClick)
        {
            let button = toolbar.AddImageButton (imageName, imageTitle, () => {
                onClick ();
            });
            for (let className of classNames) {
                button.AddClass (className);
            }
            return button;
        }

        function AddPushButton (toolbar, imageName, imageTitle, classNames, onClick)
        {
            let button = toolbar.AddImagePushButton (imageName, imageTitle, false, (isSelected) => {
                onClick (isSelected);
            });
            for (let className of classNames) {
                button.AddClass (className);
            }
            return button;
        }

        function AddRadioButton (toolbar, imageNames, imageTitles, selectedIndex, classNames, onClick)
        {
            let imageData = [];
            for (let i = 0; i < imageNames.length; i++) {
                let imageName = imageNames[i];
                let imageTitle = imageTitles[i];
                imageData.push ({
                    image : imageName,
                    title : imageTitle
                });
            }
            let buttons = toolbar.AddImageRadioButton (imageData, selectedIndex, (buttonIndex) => {
                onClick (buttonIndex);
            });
            for (let className of classNames) {
                for (let button of buttons) {
                    button.AddClass (className);
                }
            }
        }

        function AddSeparator (toolbar, classNames)
        {
            let separator = toolbar.AddSeparator ();
            if (classNames !== null) {
                for (let className of classNames) {
                    separator.classList.add (className);
                }
            }
        }

        // used only by the hidden buttons below
        // let importer = this.modelLoaderUI.GetImporter ();
        // let navigationModeIndex = (this.cameraSettings.navigationMode === NavigationMode.FixedUpVector ? 0 : 1);
        // let projectionModeIndex = (this.cameraSettings.projectionMode === ProjectionMode.Perspective ? 0 : 1);

        AddButton (this.toolbar, 'open', Loc ('Open from your device'), [], () => {
            this.OpenFileBrowserDialog ();
        });
        // hidden for the dental use: scans are opened from the device
        // AddButton (this.toolbar, 'open_url', Loc ('Open from url'), [], () => {
        //     ShowOpenUrlDialog ((urls) => {
        //         if (urls.length > 0) {
        //             this.hashHandler.SetModelFilesToHash (urls);
        //         }
        //     });
        // });
        AddSeparator (this.toolbar, ['only_on_model']);
        AddButton (this.toolbar, 'fit', Loc ('Fit model to window'), ['only_on_model'], () => {
            this.FitModelToWindow (false);
        });
        // hidden for the dental use: SetArchView orients a single arch by itself, navigation and projection keep the saved settings
        // AddButton (this.toolbar, 'up_y', Loc ('Set Y axis as up vector'), ['only_on_model'], () => {
        //     this.sidebar.SetActiveCubeView (null);
        //     this.viewer.SetUpVector (Direction.Y, true);
        // });
        // AddButton (this.toolbar, 'up_z', Loc ('Set Z axis as up vector'), ['only_on_model'], () => {
        //     this.sidebar.SetActiveCubeView (null);
        //     this.viewer.SetUpVector (Direction.Z, true);
        // });
        // AddButton (this.toolbar, 'flip', Loc ('Flip up vector'), ['only_on_model'], () => {
        //     this.sidebar.SetActiveCubeView (null);
        //     this.viewer.FlipUpVector ();
        // });
        // AddSeparator (this.toolbar, ['only_full_width', 'only_on_model']);
        // AddRadioButton (this.toolbar, ['fix_up_on', 'fix_up_off'], [Loc ('Fixed up vector'), Loc ('Free orbit')], navigationModeIndex, ['only_full_width', 'only_on_model'], (buttonIndex) => {
        //     if (buttonIndex === 0) {
        //         this.cameraSettings.navigationMode = NavigationMode.FixedUpVector;
        //     } else if (buttonIndex === 1) {
        //         this.cameraSettings.navigationMode = NavigationMode.FreeOrbit;
        //     }
        //     this.cameraSettings.SaveToCookies ();
        //     this.viewer.SetNavigationMode (this.cameraSettings.navigationMode);
        // });
        // AddSeparator (this.toolbar, ['only_full_width', 'only_on_model']);
        // AddRadioButton (this.toolbar, ['camera_perspective', 'camera_orthographic'], [Loc ('Perspective camera'), Loc ('Orthographic camera')], projectionModeIndex, ['only_full_width', 'only_on_model'], (buttonIndex) => {
        //     if (buttonIndex === 0) {
        //         this.cameraSettings.projectionMode = ProjectionMode.Perspective;
        //     } else if (buttonIndex === 1) {
        //         this.cameraSettings.projectionMode = ProjectionMode.Orthographic;
        //     }
        //     this.cameraSettings.SaveToCookies ();
        //     this.viewer.SetProjectionMode (this.cameraSettings.projectionMode);
        //     this.sidebar.UpdateControlsVisibility ();
        // });
        AddSeparator (this.toolbar, ['only_full_width', 'only_on_model']);
        let measureToolButton = AddPushButton (this.toolbar, 'measure', Loc ('Measure'), ['only_full_width', 'only_on_model'], (isSelected) => {
            HandleEvent ('measure_tool_activated', isSelected ? 'on' : 'off');
            this.navigator.SetSelection (null);
            // the clicks of the measure and of the grid points would collide: a grid without its points is turned off
            if (isSelected && this.cuspTool.IsPicking ()) {
                this.cuspTool.SetGridActive (false, this.model, this.mainThreeObject);
            }
            if (isSelected && this.hemiarchAxesTool.IsPicking ()) {
                this.hemiarchAxesTool.Clear ();
            }
            this.measureTool.SetActive (isSelected);
        });
        this.measureTool.SetButton (measureToolButton);
        // the grid button first splits the arches (once), then the user picks the points that place the grid
        let gridToolButton = AddPushButton (this.toolbar, 'flat_list', Loc ('Split the arches and place the reference grid on picked points (cusps 5/5 and 3/3, palatal suture)'), ['only_full_width', 'only_on_model'], (isSelected) => {
            if (!isSelected) {
                this.cuspTool.SetGridActive (false, this.model, this.mainThreeObject);
                return;
            }
            this.measureTool.SetActive (false);
            this.RunGridSteps (() => {
                this.cuspTool.SetGridActive (true, this.model, this.mainThreeObject);
            });
        });
        this.cuspTool.SetGridButton (gridToolButton);
        // the grid is shown only with its arch selected: the arch of the points gets selected
        this.cuspTool.SetGridBuiltHandler ((archName) => {
            this.gridRotationState = this.modelRotation.GetState ();
            this.SelectArchMesh (archName);
        });
        // visible only while the grid is on (see CuspTool.Update)
        let cuspsToggleButton = AddPushButton (this.toolbar, 'isolate', Loc ('Show/hide the picked points'), ['only_full_width', 'only_on_model'], (isSelected) => {
            this.cuspTool.SetCuspsVisible (isSelected);
        });
        this.cuspTool.SetCuspsButton (cuspsToggleButton);
        // visible only while the grid is on: hides only the grid bars, points and lines on its plane stay
        let gridToggleButton = AddPushButton (this.toolbar, 'visible', Loc ('Show/hide the grid'), ['only_full_width', 'only_on_model'], (isSelected) => {
            this.cuspTool.SetGridBarsVisible (isSelected);
        });
        this.cuspTool.SetGridToggleButton (gridToggleButton);
        // freezes the aligned view into a snapshot to annotate with the pen and with text
        let annotationToolButton = AddPushButton (this.toolbar, 'snapshot', Loc ('Lock the view as a snapshot and annotate it (pen and text)'), ['only_full_width', 'only_on_model'], (isSelected) => {
            this.annotationTool.SetActive (isSelected, true);
        });
        this.annotationTool.SetButton (annotationToolButton);
        // hidden for the dental use: download, export, share and the plain snapshot (the annotation snapshot saves the image)
        // AddSeparator (this.toolbar, ['only_full_width', 'only_on_model']);
        // AddButton (this.toolbar, 'download', Loc ('Download'), ['only_full_width', 'only_on_model'], () => {
        //     HandleEvent ('model_downloaded', '');
        //     let importer = this.modelLoaderUI.GetImporter ();
        //     DownloadModel (importer);
        // });
        // AddButton (this.toolbar, 'export', Loc ('Export'), ['only_full_width', 'only_on_model'], () => {
        //     ShowExportDialog (this.model, this.viewer, {
        //         isMeshVisible : (meshInstanceId) => {
        //             return this.navigator.IsMeshVisible (meshInstanceId);
        //         }
        //     });
        // });
        // AddButton (this.toolbar, 'share', Loc ('Share'), ['only_full_width', 'only_on_model'], () => {
        //     ShowSharingDialog (importer.GetFileList (), this.settings, this.viewer);
        // });
        // AddSeparator (this.toolbar, ['only_full_width', 'only_on_model']);
        // AddButton (this.toolbar, 'snapshot', Loc ('Create snapshot'), ['only_full_width', 'only_on_model'], () => {
        //     ShowSnapshotDialog (this.viewer);
        // });

        EnumeratePlugins (PluginType.Toolbar, (plugin) => {
            plugin.registerButtons ({
                createSeparator : (classNames) => {
                    AddSeparator (this.toolbar, classNames);
                },
                createButton : (icon, title, classNames, onClick) => {
                    AddButton (this.toolbar, icon, title, classNames, onClick);
                },
                getModel : () => {
                    return this.model;
                }
            });
        });

        let selectedTheme = (this.settings.themeId === Theme.Light ? 1 : 0);
        AddRadioButton (this.toolbar, ['dark_mode', 'light_mode'], [Loc ('Dark mode'), Loc ('Light mode')], selectedTheme, ['align_right'], (buttonIndex) => {
            if (buttonIndex === 0) {
                this.settings.themeId = Theme.Dark;
            } else if (buttonIndex === 1) {
                this.settings.themeId = Theme.Light;
            }
            HandleEvent ('theme_changed', this.settings.themeId === Theme.Light ? 'light' : 'dark');
            this.SwitchTheme (this.settings.themeId, true);
        });

        this.parameters.fileInput.addEventListener ('change', (ev) => {
            if (ev.target.files.length > 0) {
                HandleEvent ('model_load_started', 'open_file');
                this.LoadModelFromFileList (ev.target.files);
            }
        });
    }

    InitDragAndDrop ()
    {
        window.addEventListener ('dragstart', (ev) => {
            ev.preventDefault ();
        }, false);

        window.addEventListener ('dragover', (ev) => {
            ev.stopPropagation ();
            ev.preventDefault ();
            ev.dataTransfer.dropEffect = 'copy';
        }, false);

        window.addEventListener ('drop', (ev) => {
            ev.stopPropagation ();
            ev.preventDefault ();
            GetFilesFromDataTransfer (ev.dataTransfer, (files) => {
                if (files.length > 0) {
                    HandleEvent ('model_load_started', 'drop');
                    this.LoadModelFromFileList (files);
                }
            });
        }, false);
    }

    InitSidebar ()
    {
        this.sidebar.Init ({
            getShadingType : () => {
                return this.viewer.GetShadingType ();
            },
            getProjectionMode : () => {
                return this.viewer.GetProjectionMode ();
            },
            getDefaultMaterials : () => {
                return GetDefaultMaterials (this.model);
            },
            onEnvironmentMapChanged : () => {
                this.settings.SaveToCookies ();
                this.UpdateEnvironmentMap ();
                if (this.measureTool.IsActive ()) {
                    this.measureTool.UpdatePanel ();
                }
            },
            onBackgroundColorChanged : () => {
                this.settings.SaveToCookies ();
                this.viewer.SetBackgroundColor (this.settings.backgroundColor);
                if (this.measureTool.IsActive ()) {
                    this.measureTool.UpdatePanel ();
                }
            },
            onDefaultColorChanged : () => {
                this.settings.SaveToCookies ();
                let modelLoader = this.modelLoaderUI.GetModelLoader ();
                if (modelLoader.GetDefaultMaterials () !== null) {
                    ReplaceDefaultMaterialsColor (this.model, this.settings.defaultColor, this.settings.defaultLineColor);
                    modelLoader.ReplaceDefaultMaterialsColor (this.settings.defaultColor, this.settings.defaultLineColor);
                }
                this.viewer.Render ();
            },
            onEdgeDisplayChanged : () => {
                HandleEvent ('edge_display_changed', this.settings.showEdges ? 'on' : 'off');
                this.UpdateEdgeDisplay ();
            },
            onCubeViewSelected : (view) => {
                this.SetCubeView (view, true);
            },
            onModelRotate : (direction, angle) => {
                this.RotateModel (direction, angle);
            },
            onModelRotationReset : () => {
                this.ResetModelRotation ();
            },
            onModelMove : (direction, distance) => {
                this.MoveModel (direction, distance);
            },
            onModelMoveReset : () => {
                this.ResetModelMove ();
            },
            onHemiarchAxes : () => {
                this.StartHemiarchAxes ();
            },
            onResizeRequested : () => {
                this.layouter.Resize ();
            },
            onShowHidePanels : (show) => {
                ShowDomElement (this.parameters.sidebarSplitterDiv, show);
                CookieSetBoolVal ('ov_show_sidebar', show);
            }
        });
    }

    InitNavigator ()
    {
        function GetMeshUserDataArray (viewer, meshInstanceId)
        {
            let userDataArr = [];
            viewer.EnumerateMeshesAndLinesUserData ((meshUserData) => {
                if (meshUserData.originalMeshInstance.id.IsEqual (meshInstanceId)) {
                    userDataArr.push (meshUserData);
                }
            });
            return userDataArr;
        }

        function GetMeshesForMaterial (viewer, materialIndex)
        {
            let usedByMeshes = [];
            viewer.EnumerateMeshesAndLinesUserData ((meshUserData) => {
                if (materialIndex === null || meshUserData.originalMaterials.indexOf (materialIndex) !== -1) {
                    usedByMeshes.push (meshUserData.originalMeshInstance);
                }
            });
            return usedByMeshes;
        }

        function GetMaterialReferenceInfo (model, materialIndex)
        {
            const material = model.GetMaterial (materialIndex);
            return {
                index : materialIndex,
                name : material.name,
                color : material.color.Clone ()
            };
        }

        function GetMaterialsForMesh (viewer, model, meshInstanceId)
        {
            let usedMaterials = [];
            if (meshInstanceId === null) {
                for (let materialIndex = 0; materialIndex < model.MaterialCount (); materialIndex++) {
                    usedMaterials.push (GetMaterialReferenceInfo (model, materialIndex));
                }
            } else {
                let userDataArr = GetMeshUserDataArray (viewer, meshInstanceId);
                let addedMaterialIndices = new Set ();
                for (let userData of userDataArr) {
                    for (let materialIndex of userData.originalMaterials) {
                        if (addedMaterialIndices.has (materialIndex)) {
                            continue;
                        }
                        usedMaterials.push (GetMaterialReferenceInfo (model, materialIndex));
                        addedMaterialIndices.add (materialIndex);
                    }
                }
            }
            usedMaterials.sort ((a, b) => {
                return a.index - b.index;
            });
            return usedMaterials;
        }

        this.navigator.Init ({
            openFileBrowserDialog : () => {
                this.OpenFileBrowserDialog ();
            },
            fitMeshToWindow : (meshInstanceId) => {
                this.FitMeshToWindow (meshInstanceId);
            },
            fitMeshesToWindow : (meshInstanceIdSet) => {
                this.FitMeshesToWindow (meshInstanceIdSet);
            },
            getMeshesForMaterial : (materialIndex) => {
                return GetMeshesForMaterial (this.viewer, materialIndex);
            },
            getMaterialsForMesh : (meshInstanceId) => {
                return GetMaterialsForMesh (this.viewer, this.model, meshInstanceId);
            },
            onMeshVisibilityChanged : () => {
                this.UpdateMeshesVisibility ();
            },
            onMeshSelectionChanged : () => {
                this.UpdateMeshesSelection ();
            },
            onSelectionCleared : () => {
                this.sidebar.AddObject3DProperties (this.model, this.model);
            },
            onMeshSelected : (meshInstanceId) => {
                let meshInstance = this.model.GetMeshInstance (meshInstanceId);
                this.sidebar.AddObject3DProperties (this.model, meshInstance);
            },
            onMaterialSelected : (materialIndex) => {
                this.sidebar.AddMaterialProperties (this.model.GetMaterial (materialIndex));
            },
            onResizeRequested : () => {
                this.layouter.Resize ();
            },
            onShowHidePanels : (show) => {
                ShowDomElement (this.parameters.navigatorSplitterDiv, show);
                CookieSetBoolVal ('ov_show_navigator', show);
            }
        });
    }

    UpdatePanelsVisibility ()
    {
        // hidden for the dental use: the mesh list on the left is not shown, an arch is selected by clicking it on the
        // model (the navigator is still filled and keeps selection and visibility, see Navigator.IsPanelsVisible)
        // let showNavigator = CookieGetBoolVal ('ov_show_navigator', true);
        // this.navigator.ShowPanels (showNavigator);
        ShowDomElement (this.parameters.leftContainerDiv, false);
        let showSidebar = CookieGetBoolVal ('ov_show_sidebar', true);
        this.sidebar.ShowPanels (showSidebar);
    }

    // Language selector at the right of the header, always visible. The page is reloaded in the new language, and a
    // loaded model is saved first and opened again after the reload (see ChangeLanguageKeepingSession).
    InitLanguageSelect ()
    {
        let container = AddDomElement (this.parameters.headerButtonsDiv, 'div', 'ov_language_select');
        let currentIndex = Languages.findIndex ((language) => language.code === GetLanguageCode ());
        let flag = AddDomElement (container, 'span', 'ov_language_flag');
        flag.innerHTML = Languages[currentIndex].flag;
        let select = AddSelect (container, Languages.map ((language) => language.name), currentIndex, (index) => {
            this.ChangeLanguageKeepingSession (Languages[index].code, () => {
                select.selectedIndex = currentIndex;
            });
        });
        select.setAttribute ('title', Loc ('Language'));
        select.setAttribute ('aria-label', Loc ('Language'));
    }

    CreateHeaderButton (icon, title, link)
    {
        let buttonLink = CreateDomElement ('a');
        buttonLink.setAttribute ('href', link);
        buttonLink.setAttribute ('target', '_blank');
        buttonLink.setAttribute ('rel', 'noopener noreferrer');
        InstallTooltip (buttonLink, title);
        AddSvgIconElement (buttonLink, icon, 'header_button');
        this.parameters.headerButtonsDiv.appendChild (buttonLink);
        return buttonLink;
    }
}
