import { AddDiv, ClearDomElement, GetDomElementClientCoordinates } from '../engine/viewer/domutils.js';
import { FLoc, Loc } from '../engine/core/localization.js';

import * as THREE from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';

// The three lines, picked in this order with two points each: the axis of the left side, the axis of the right side
// and the midline. Dark colors, so they stand out on the model and differ from each other.
const HemiarchLine = {
    Left : 0,
    Right : 1,
    Midline : 2
};
const hemiarchLineColors = [0x0d47a1, 0x1b5e20, 0xb71c1c];
const hemiarchLineWidth = 3.0;
const hemiarchPointCount = 6;
// beyond this distance (in grid sizes) two lines are taken as parallel: their crossing is not shown
const maxCrossingDistance = 20.0;
// distance in pixels within which a point is grabbed by the mouse
const grabDistance = 10.0;

// Draws the axes of the two hemiarches and the midline on the plane of the reference grid: each line goes through two
// points picked by the user, which are the clicks projected on the grid plane. When the last point is picked, the
// lines are extended to their crossings and the zoom handler gets the crossings, so the view can show them. The
// points can be dragged with the mouse at any time, also while the others are picked: the lines follow in real time,
// and the zoom handler gets the new crossings when the point is released. The
// objects are added to the grid group of the CuspTool: they stay fixed and are shown with the grid, and they go away
// with it.
export class HemiarchAxesTool
{
    constructor (viewer, cuspTool)
    {
        this.viewer = viewer;
        this.cuspTool = cuspTool;
        this.group = null;
        this.frame = null;
        // picked points in the coordinates of the grid group
        this.points = [];
        this.markers = [];
        this.lines = [null, null, null];
        this.isPicking = false;
        this.panel = null;
        this.message = null;
        this.onCrossingsReady = null;
        // index of the dragged point, -1 when none; isHovering tells that the cursor was changed over a point
        this.draggedIndex = -1;
        this.isHovering = false;
        this.mouseEventsInstalled = false;
    }

    // The mouse events are caught on the document before they reach the canvas, so pressing on a point drags it and
    // does not rotate the camera (or add a point, or select a mesh).
    InstallMouseEvents ()
    {
        if (this.mouseEventsInstalled) {
            return;
        }
        this.mouseEventsInstalled = true;
        document.addEventListener ('mousedown', (ev) => this.OnMouseDown (ev), true);
        document.addEventListener ('mousemove', (ev) => this.OnMouseMove (ev), true);
        document.addEventListener ('mouseup', (ev) => this.OnMouseUp (ev), true);
    }

    GetMouseCoordinates (ev)
    {
        return GetDomElementClientCoordinates (this.viewer.GetCanvas (), ev.clientX, ev.clientY);
    }

    OnMouseDown (ev)
    {
        if (ev.button !== 0 || ev.target !== this.viewer.GetCanvas ()) {
            return;
        }
        let index = this.GetPointUnderMouse (this.GetMouseCoordinates (ev));
        if (index === -1) {
            return;
        }
        ev.stopPropagation ();
        ev.preventDefault ();
        this.draggedIndex = index;
    }

    OnMouseMove (ev)
    {
        if (this.draggedIndex !== -1) {
            ev.stopPropagation ();
            ev.preventDefault ();
            this.MovePoint (this.draggedIndex, this.GetMouseCoordinates (ev));
            return;
        }
        let isHovering = ev.target === this.viewer.GetCanvas () && this.GetPointUnderMouse (this.GetMouseCoordinates (ev)) !== -1;
        if (isHovering !== this.isHovering) {
            this.isHovering = isHovering;
            this.viewer.GetCanvas ().style.cursor = isHovering ? 'move' : '';
        }
    }

    OnMouseUp (ev)
    {
        if (this.draggedIndex === -1) {
            return;
        }
        // the release does not reach the navigation, which did not get the press either
        ev.stopPropagation ();
        this.draggedIndex = -1;
        if (this.points.length === hemiarchPointCount && this.onCrossingsReady !== null) {
            let crossings = this.ExtendLines ();
            this.viewer.Render ();
            this.onCrossingsReady (crossings.map ((crossing) => crossing.clone ().applyMatrix4 (this.group.matrixWorld)));
        }
    }

    // Index of the point drawn within the grab distance of the mouse (the nearest one), -1 when none or when the
    // points are not visible.
    GetPointUnderMouse (mouseCoordinates)
    {
        if (this.group === null || this.markers.length === 0) {
            return -1;
        }
        for (let object = this.group; object !== null; object = object.parent) {
            if (!object.visible) {
                return -1;
            }
        }
        this.group.updateWorldMatrix (true, false);
        let mouse = new THREE.Vector2 (mouseCoordinates.x, mouseCoordinates.y);
        let nearest = -1;
        let nearestDistance = grabDistance;
        this.markers.forEach ((marker, index) => {
            let position = this.viewer.GetCanvasPosition (marker.position.clone ().applyMatrix4 (this.group.matrixWorld));
            let distance = position.distanceTo (mouse);
            if (distance <= nearestDistance) {
                nearest = index;
                nearestDistance = distance;
            }
        });
        return nearest;
    }

    // Moves the point to the mouse position on the grid plane and redraws the lines.
    MovePoint (index, mouseCoordinates)
    {
        let point = this.GetPlanePoint (mouseCoordinates);
        if (point === null) {
            return;
        }
        this.points[index].copy (point);
        this.markers[index].position.copy (point);
        if (this.points.length === hemiarchPointCount) {
            this.ExtendLines ();
        } else {
            let lineIndex = Math.floor (index / 2);
            if (2 * lineIndex + 1 < this.points.length) {
                this.SetLine (lineIndex, [this.points[2 * lineIndex], this.points[2 * lineIndex + 1]]);
            }
        }
        this.viewer.Render ();
    }

    // The point where the ray under the mouse meets the grid plane, in the coordinates of the grid group (null when the
    // ray is parallel to the plane).
    GetPlanePoint (mouseCoordinates)
    {
        this.group.updateWorldMatrix (true, false);
        let normalMatrix = new THREE.Matrix3 ().getNormalMatrix (this.group.matrixWorld);
        let plane = new THREE.Plane ().setFromNormalAndCoplanarPoint (
            this.frame.normal.clone ().applyMatrix3 (normalMatrix).normalize (),
            this.frame.origin.clone ().applyMatrix4 (this.group.matrixWorld)
        );
        let worldPoint = this.viewer.GetRayUnderMouse (mouseCoordinates).intersectPlane (plane, new THREE.Vector3 ());
        return worldPoint !== null ? this.group.worldToLocal (worldPoint) : null;
    }

    // Called with the crossings of the lines (world coordinates) when the lines are complete.
    SetCrossingsHandler (handler)
    {
        this.onCrossingsReady = handler;
    }

    IsPicking ()
    {
        return this.isPicking;
    }

    // Points of the complete lines in the coordinates of the grid group, null when the lines are not complete.
    GetPoints ()
    {
        if (this.isPicking || this.points.length !== hemiarchPointCount) {
            return null;
        }
        return this.points.map ((point) => [point.x, point.y, point.z]);
    }

    // Starts the picking of the points again, removing the old lines; returns false without a grid.
    Start ()
    {
        this.Clear ();
        if (!this.Init ()) {
            return false;
        }
        this.isPicking = true;
        this.panel = AddDiv (document.body, 'ov_grid_points_panel');
        this.UpdatePanel ();
        return true;
    }

    // Draws the lines of saved points (as GetPoints gives them) without asking anything; returns false without a grid.
    Restore (points)
    {
        this.Clear ();
        if (points.length !== hemiarchPointCount || !this.Init ()) {
            return false;
        }
        for (let [x, y, z] of points) {
            this.AddPoint (new THREE.Vector3 (x, y, z));
        }
        this.ExtendLines ();
        this.viewer.Render ();
        return true;
    }

    Init ()
    {
        this.InstallMouseEvents ();
        this.group = this.cuspTool.GetGridGroup ();
        this.frame = this.cuspTool.GetGridFrame ();
        return this.group !== null && this.frame !== null;
    }

    // Removes points, lines and panel.
    Clear ()
    {
        if (this.group !== null) {
            for (let object of [...this.markers, ...this.lines]) {
                if (object !== null) {
                    this.group.remove (object);
                    object.geometry.dispose ();
                    object.material.dispose ();
                }
            }
            this.viewer.Render ();
        }
        this.OnGridRemoved ();
    }

    // The grid group was removed with everything inside it: only the state is reset.
    OnGridRemoved ()
    {
        this.draggedIndex = -1;
        if (this.isHovering) {
            this.isHovering = false;
            this.viewer.GetCanvas ().style.cursor = '';
        }
        this.group = null;
        this.frame = null;
        this.points = [];
        this.markers = [];
        this.lines = [null, null, null];
        this.isPicking = false;
        this.message = null;
        if (this.panel !== null) {
            this.panel.remove ();
            this.panel = null;
        }
    }

    // Adds the point where the ray under the mouse meets the grid plane.
    Click (mouseCoordinates)
    {
        if (!this.isPicking) {
            return;
        }
        let point = this.GetPlanePoint (mouseCoordinates);
        if (point === null) {
            return;
        }
        // the second point of a line must not be the first one
        if (this.points.length % 2 === 1 && point.distanceTo (this.points[this.points.length - 1]) < 0.01 * this.frame.size) {
            this.message = Loc ('The two points of a line must be different.');
            this.UpdatePanel ();
            return;
        }
        this.message = null;
        this.AddPoint (point);
        if (this.points.length === hemiarchPointCount) {
            this.isPicking = false;
            this.panel.remove ();
            this.panel = null;
            let crossings = this.ExtendLines ();
            this.viewer.Render ();
            if (this.onCrossingsReady !== null) {
                this.onCrossingsReady (crossings.map ((crossing) => crossing.clone ().applyMatrix4 (this.group.matrixWorld)));
            }
            return;
        }
        this.UpdatePanel ();
        this.viewer.Render ();
    }

    // Removes the last picked point, and the line it completed.
    UndoPoint ()
    {
        if (!this.isPicking || this.points.length === 0) {
            return;
        }
        if (this.points.length % 2 === 0) {
            this.SetLine (this.points.length / 2 - 1, null);
        }
        this.points.pop ();
        let marker = this.markers.pop ();
        this.group.remove (marker);
        marker.geometry.dispose ();
        marker.material.dispose ();
        this.message = null;
        this.UpdatePanel ();
        this.viewer.Render ();
    }

    // Adds a point with its marker; the second point of a line draws the segment between the two.
    AddPoint (point)
    {
        let lineIndex = Math.floor (this.points.length / 2);
        let marker = new THREE.Mesh (
            new THREE.SphereGeometry (this.cuspTool.GetMarkerRadius (), 16, 12),
            new THREE.MeshBasicMaterial ({ color : hemiarchLineColors[lineIndex], depthTest : false })
        );
        // drawn over the model, whose crowns cross the grid plane
        marker.renderOrder = 2;
        marker.position.copy (point);
        this.group.add (marker);
        this.markers.push (marker);
        this.points.push (point);
        if (this.points.length % 2 === 0) {
            this.SetLine (lineIndex, [this.points[2 * lineIndex], this.points[2 * lineIndex + 1]]);
        }
    }

    // Replaces the line with the given index by a line through the given two points (none for null).
    SetLine (lineIndex, ends)
    {
        let oldLine = this.lines[lineIndex];
        if (oldLine !== null) {
            this.group.remove (oldLine);
            oldLine.geometry.dispose ();
            oldLine.material.dispose ();
            this.lines[lineIndex] = null;
        }
        if (ends === null) {
            return;
        }
        let geometry = new LineGeometry ();
        geometry.setPositions ([ends[0].x, ends[0].y, ends[0].z, ends[1].x, ends[1].y, ends[1].z]);
        let material = new LineMaterial ({
            color : hemiarchLineColors[lineIndex],
            linewidth : hemiarchLineWidth,
            depthTest : false
        });
        let line = new Line2 (geometry, material);
        line.renderOrder = 1;
        line.frustumCulled = false;
        // the width is in pixels: the material needs the size of the canvas
        line.onBeforeRender = (renderer) => {
            renderer.getSize (material.resolution);
        };
        this.group.add (line);
        this.lines[lineIndex] = line;
    }

    // Extends every line from its two points to its crossings with the other lines, with a small margin, and returns
    // the crossings (coordinates of the grid group). Lines that are (almost) parallel do not cross.
    ExtendLines ()
    {
        let ToPlane = (point) => new THREE.Vector2 (point.dot (this.frame.side), point.dot (this.frame.sagittal));
        let lines = [0, 1, 2].map ((index) => {
            let a = this.points[2 * index];
            let b = this.points[2 * index + 1];
            return { a, b, a2 : ToPlane (a), d2 : ToPlane (b).sub (ToPlane (a)), params : [0.0, 1.0] };
        });
        let crossings = [];
        let maxDistance = maxCrossingDistance * this.frame.size;
        for (let i = 0; i < 3; i++) {
            for (let j = i + 1; j < 3; j++) {
                let [l1, l2] = [lines[i], lines[j]];
                let denominator = l1.d2.cross (l2.d2);
                if (Math.abs (denominator) < 1.0e-12) {
                    continue;
                }
                let offset = l2.a2.clone ().sub (l1.a2);
                let t1 = offset.cross (l2.d2) / denominator;
                let t2 = offset.cross (l1.d2) / denominator;
                let crossing = l1.a.clone ().lerp (l1.b, t1);
                if (crossing.distanceTo (l1.a) > maxDistance) {
                    continue;
                }
                l1.params.push (t1);
                l2.params.push (t2);
                crossings.push (crossing);
            }
        }
        lines.forEach ((line, index) => {
            let min = Math.min (...line.params);
            let max = Math.max (...line.params);
            let margin = 0.05 * (max - min);
            this.SetLine (index, [line.a.clone ().lerp (line.b, min - margin), line.a.clone ().lerp (line.b, max + margin)]);
        });
        return crossings;
    }

    // Tells which point to click next, with undo and cancel buttons.
    UpdatePanel ()
    {
        if (this.panel === null) {
            return;
        }
        ClearDomElement (this.panel);
        let lineIndex = Math.floor (this.points.length / 2);
        let number = this.points.length % 2 + 1;
        let text = null;
        if (lineIndex === HemiarchLine.Left) {
            text = FLoc ('Click a point of the left side axis ({0} of 2)', number);
        } else if (lineIndex === HemiarchLine.Right) {
            text = FLoc ('Click a point of the right side axis ({0} of 2)', number);
        } else {
            text = FLoc ('Click a point of the midline ({0} of 2)', number);
        }
        let textDiv = AddDiv (this.panel, 'ov_grid_points_text', text);
        textDiv.style.color = '#' + new THREE.Color (hemiarchLineColors[lineIndex]).offsetHSL (0.0, 0.0, 0.45).getHexString ();
        if (this.message !== null) {
            AddDiv (this.panel, 'ov_grid_points_message', this.message);
        }
        if (this.points.length > 0) {
            let undoButton = AddDiv (this.panel, 'ov_grid_points_undo', Loc ('Undo last point'));
            undoButton.addEventListener ('click', () => {
                this.UndoPoint ();
            });
        }
        let cancelButton = AddDiv (this.panel, 'ov_grid_points_undo', Loc ('Cancel'));
        cancelButton.addEventListener ('click', () => {
            this.Clear ();
        });
        this.Resize ();
    }

    // Keeps the panel at the top center of the canvas.
    Resize ()
    {
        if (this.panel === null) {
            return;
        }
        let canvasRect = this.viewer.GetCanvas ().getBoundingClientRect ();
        let panelRect = this.panel.getBoundingClientRect ();
        this.panel.style.left = (canvasRect.left + (canvasRect.width - panelRect.width) / 2) + 'px';
        this.panel.style.top = (canvasRect.top + 10) + 'px';
    }
}
