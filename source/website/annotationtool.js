import { AddDiv, AddDomElement } from '../engine/viewer/domutils.js';
import { Loc } from '../engine/core/localization.js';
import { DownloadUrlAsFile } from './utils.js';

// Tools of the annotation mode.
export const AnnotationToolType =
{
    Pen : 'pen',
    Line : 'line',
    Text : 'text'
};

// Colors offered for the pen and the text.
const annotationColors = ['#e53935', '#1e88e5', '#43a047', '#000000', '#ffffff'];
// pen and straight line width and text size in CSS pixels, scaled with the snapshot resolution
const penWidth = 3;
const textSize = 20;
// distance in CSS pixels within which a new straight line starts from an end of an existing one
const lineSnapDistance = 12;

// Snapshot mode: the current view of the viewer is frozen into an image placed over the canvas, so the camera can no
// longer move, and the operator annotates it with the pen (freehand drawing), with segmented lines (clicked point by
// point, a double click ends them) or with text typed on the keyboard. The annotations are kept as a list (strokes, lines and texts in snapshot pixels), drawn again on every change. Every
// change (a stroke, a text, clearing all) adds a state of the list to a history, so it can be undone and redone.
// The annotated image can be saved as PNG. Closing the mode discards the snapshot.
export class AnnotationTool
{
    constructor (viewer)
    {
        this.viewer = viewer;
        this.button = null;
        this.isActive = false;
        this.overlay = null;
        this.canvas = null;
        this.context = null;
        this.snapshot = null;
        // the pixel ratio of the snapshot (device pixels per CSS pixel)
        this.pixelRatio = 1.0;
        this.annotations = [];
        // states of the annotation list after each change (the first one is empty) and the index of the shown one;
        // the annotations are not changed after they are added, so the states share them
        this.history = [[]];
        this.historyIndex = 0;
        this.undoButton = null;
        this.redoButton = null;
        this.clearButton = null;
        this.isSaved = true;
        this.toolType = AnnotationToolType.Pen;
        this.color = annotationColors[0];
        this.toolButtons = new Map ();
        this.colorButtons = new Map ();
        // the pen stroke being drawn, changed while the pointer moves
        this.currentStroke = null;
        // the segmented line being drawn (its points are the clicked ones) and the position of the pointer, where its
        // next segment would end
        this.currentLine = null;
        this.linePreview = null;
        this.onKeyDown = null;
        this.textInput = null;
        this.toolbar = null;
        // position of the toolbar dragged by the operator (CSS pixels from the top left corner of the overlay), kept
        // for the next snapshots too; null keeps it centered at the top
        this.toolbarPosition = null;
    }

    SetButton (button)
    {
        this.button = button;
    }

    IsActive ()
    {
        return this.isActive;
    }

    // True when the snapshot is open and has notes that were not saved as image.
    HasUnsavedAnnotations ()
    {
        return this.isActive && !this.isSaved && this.annotations.length > 0;
    }

    // Enters the mode with a snapshot of the current view, or leaves it. Leaving with unsaved annotations asks for a
    // confirmation when ask is true; returns false when the operator keeps the mode.
    SetActive (isActive, ask)
    {
        if (this.isActive === isActive) {
            return true;
        }
        if (!isActive && ask && !this.isSaved && this.annotations.length > 0) {
            if (!window.confirm (Loc ('The annotations are not saved. Close the snapshot anyway?'))) {
                this.button.SetSelected (true);
                return false;
            }
        }
        this.isActive = isActive;
        this.button.SetSelected (isActive);
        if (isActive) {
            this.Open ();
        } else {
            this.Close ();
        }
        return true;
    }

    Open ()
    {
        // the snapshot has the resolution of the canvas in device pixels
        let canvasSize = this.viewer.GetCanvasSize ();
        this.pixelRatio = window.devicePixelRatio || 1.0;
        let width = Math.round (canvasSize.width * this.pixelRatio);
        let height = Math.round (canvasSize.height * this.pixelRatio);
        let dataUrl = this.viewer.GetImageAsDataUrl (width, height, false);

        this.annotations = [];
        this.history = [[]];
        this.historyIndex = 0;
        this.isSaved = true;
        this.overlay = AddDiv (document.body, 'ov_annotation_overlay');
        this.canvas = AddDomElement (this.overlay, 'canvas', 'ov_annotation_canvas');
        this.canvas.width = width;
        this.canvas.height = height;
        this.context = this.canvas.getContext ('2d');
        this.snapshot = new Image ();
        this.snapshot.onload = () => {
            this.Redraw ();
        };
        this.snapshot.src = dataUrl;
        this.AddToolbar ();
        this.AddCanvasEvents ();
        // Escape ends the line being drawn
        this.onKeyDown = (ev) => {
            if (ev.key === 'Escape' && this.currentLine !== null) {
                this.EndLine ();
            }
        };
        document.addEventListener ('keydown', this.onKeyDown);
        this.SetToolType (this.toolType);
        this.Resize ();
    }

    Close ()
    {
        document.removeEventListener ('keydown', this.onKeyDown);
        this.onKeyDown = null;
        this.textInput = null;
        this.currentStroke = null;
        this.currentLine = null;
        this.linePreview = null;
        this.overlay.remove ();
        this.overlay = null;
        this.toolbar = null;
        this.canvas = null;
        this.context = null;
        this.snapshot = null;
        this.annotations = [];
        this.history = [[]];
        this.historyIndex = 0;
        this.undoButton = null;
        this.redoButton = null;
        this.clearButton = null;
        this.toolButtons.clear ();
        this.colorButtons.clear ();
    }

    AddToolbar ()
    {
        let toolbar = AddDiv (this.overlay, 'ov_annotation_toolbar');
        this.toolbar = toolbar;
        this.AddToolbarHandle (toolbar);
        let AddToolbarButton = (text, title, onClick) => {
            let button = AddDiv (toolbar, 'ov_button outline ov_annotation_button', text);
            button.setAttribute ('title', title);
            button.addEventListener ('click', onClick);
            return button;
        };
        this.toolButtons.set (AnnotationToolType.Pen, AddToolbarButton (Loc ('Pen'), Loc ('Draw on the snapshot'), () => {
            this.SetToolType (AnnotationToolType.Pen);
        }));
        this.toolButtons.set (AnnotationToolType.Line, AddToolbarButton (Loc ('Line'), Loc ('Click the points of the line one after the other, double click (or Escape) to end it; near an end of another line the point snaps to it, Shift for multiples of 45°'), () => {
            this.SetToolType (AnnotationToolType.Line);
        }));
        this.toolButtons.set (AnnotationToolType.Text, AddToolbarButton (Loc ('Text'), Loc ('Click on the snapshot and type a note, Enter to confirm'), () => {
            this.SetToolType (AnnotationToolType.Text);
        }));
        AddDiv (toolbar, 'ov_annotation_separator');
        for (let color of annotationColors) {
            let button = AddDiv (toolbar, 'ov_annotation_color');
            button.style.backgroundColor = color;
            button.setAttribute ('title', Loc ('Color'));
            button.addEventListener ('click', () => {
                this.SetColor (color);
            });
            this.colorButtons.set (color, button);
        }
        this.SetColor (this.color);
        AddDiv (toolbar, 'ov_annotation_separator');
        this.undoButton = AddToolbarButton (Loc ('Undo'), Loc ('Undo the last change'), () => {
            this.EndLine ();
            this.CommitText ();
            this.MoveInHistory (-1);
        });
        this.redoButton = AddToolbarButton (Loc ('Redo'), Loc ('Redo the undone change'), () => {
            this.EndLine ();
            this.CommitText ();
            this.MoveInHistory (1);
        });
        this.clearButton = AddToolbarButton (Loc ('Clear'), Loc ('Remove all the annotations'), () => {
            this.EndLine ();
            this.CancelText ();
            if (this.annotations.length > 0) {
                this.SetAnnotations ([]);
            }
        });
        this.UpdateHistoryButtons ();
        AddToolbarButton (Loc ('Save image'), Loc ('Save the annotated snapshot as PNG'), () => {
            this.Save ();
        });
        AddToolbarButton (Loc ('Close'), Loc ('Close the snapshot and go back to the 3D view'), () => {
            this.SetActive (false, true);
        });
    }

    // The handle at the left of the toolbar drags it anywhere over the snapshot, so it does not hide the part to annotate.
    AddToolbarHandle (toolbar)
    {
        let handle = AddDiv (toolbar, 'ov_annotation_handle', '⠿');
        handle.setAttribute ('title', Loc ('Drag to move the toolbar'));
        let dragOffset = null;
        handle.addEventListener ('pointerdown', (ev) => {
            if (ev.button !== 0) {
                return;
            }
            ev.preventDefault ();
            this.CommitText ();
            let toolbarRect = toolbar.getBoundingClientRect ();
            dragOffset = { x : ev.clientX - toolbarRect.left, y : ev.clientY - toolbarRect.top };
            handle.setPointerCapture (ev.pointerId);
            handle.classList.add ('dragging');
        });
        handle.addEventListener ('pointermove', (ev) => {
            if (dragOffset === null) {
                return;
            }
            let overlayRect = this.overlay.getBoundingClientRect ();
            this.toolbarPosition = {
                x : ev.clientX - overlayRect.left - dragOffset.x,
                y : ev.clientY - overlayRect.top - dragOffset.y
            };
            this.UpdateToolbarPosition ();
        });
        let EndDrag = () => {
            dragOffset = null;
            handle.classList.remove ('dragging');
        };
        handle.addEventListener ('pointerup', EndDrag);
        handle.addEventListener ('pointercancel', EndDrag);
    }

    // Places the toolbar at the dragged position, kept inside the overlay (also when the window gets smaller).
    UpdateToolbarPosition ()
    {
        if (this.toolbar === null || this.toolbarPosition === null) {
            return;
        }
        let overlayRect = this.overlay.getBoundingClientRect ();
        let toolbarRect = this.toolbar.getBoundingClientRect ();
        let x = Math.max (0.0, Math.min (this.toolbarPosition.x, overlayRect.width - toolbarRect.width));
        let y = Math.max (0.0, Math.min (this.toolbarPosition.y, overlayRect.height - toolbarRect.height));
        this.toolbar.style.transform = 'none';
        this.toolbar.style.left = x + 'px';
        this.toolbar.style.top = y + 'px';
    }

    // A change of the annotations: the new list becomes the last state of the history, and the undone states after the
    // shown one can no longer be redone.
    SetAnnotations (annotations)
    {
        this.history.splice (this.historyIndex + 1);
        this.history.push (annotations);
        this.historyIndex = this.history.length - 1;
        this.annotations = annotations.slice ();
        this.isSaved = false;
        this.UpdateHistoryButtons ();
        this.Redraw ();
    }

    AddAnnotation (annotation)
    {
        this.SetAnnotations ([...this.annotations, annotation]);
    }

    // Shows the previous (step -1, undo) or the next (step 1, redo) state of the history.
    MoveInHistory (step)
    {
        let index = this.historyIndex + step;
        if (index < 0 || index >= this.history.length) {
            return;
        }
        this.historyIndex = index;
        this.annotations = this.history[index].slice ();
        this.isSaved = false;
        this.UpdateHistoryButtons ();
        this.Redraw ();
    }

    // Undo is disabled at the first state, redo at the last one, clear when there is nothing to remove.
    UpdateHistoryButtons ()
    {
        if (this.undoButton === null) {
            return;
        }
        this.undoButton.classList.toggle ('disabled', this.historyIndex === 0);
        this.redoButton.classList.toggle ('disabled', this.historyIndex === this.history.length - 1);
        this.clearButton.classList.toggle ('disabled', this.annotations.length === 0);
    }

    SetToolType (toolType)
    {
        this.EndLine ();
        this.CommitText ();
        this.toolType = toolType;
        for (let [type, button] of this.toolButtons) {
            button.classList.toggle ('selected', type === toolType);
        }
        this.canvas.style.cursor = (toolType === AnnotationToolType.Text ? 'text' : 'crosshair');
    }

    SetColor (color)
    {
        this.color = color;
        // the line being drawn takes the new color
        if (this.currentLine !== null) {
            this.currentLine.color = color;
            this.Redraw ();
        }
        for (let [buttonColor, button] of this.colorButtons) {
            button.classList.toggle ('selected', buttonColor === color);
        }
        if (this.textInput !== null) {
            this.textInput.element.style.color = color;
            this.textInput.color = color;
            this.textInput.element.focus ();
        }
    }

    // Converts the position of a pointer event to snapshot pixels (the canvas may be shown scaled).
    GetCanvasPoint (ev)
    {
        let rect = this.canvas.getBoundingClientRect ();
        return {
            x : (ev.clientX - rect.left) * this.canvas.width / rect.width,
            y : (ev.clientY - rect.top) * this.canvas.height / rect.height
        };
    }

    AddCanvasEvents ()
    {
        this.canvas.addEventListener ('pointerdown', (ev) => {
            if (ev.button !== 0) {
                return;
            }
            ev.preventDefault ();
            let point = this.GetCanvasPoint (ev);
            if (this.toolType === AnnotationToolType.Pen) {
                this.CommitText ();
                this.canvas.setPointerCapture (ev.pointerId);
                this.currentStroke = {
                    type : AnnotationToolType.Pen,
                    color : this.color,
                    width : penWidth * this.pixelRatio,
                    points : [point]
                };
                // the stroke is added to the history now and grows while the pointer moves
                this.AddAnnotation (this.currentStroke);
            } else if (this.toolType === AnnotationToolType.Line) {
                // the points of the line are added on click, so a double click can end it
                this.CommitText ();
            } else if (this.toolType === AnnotationToolType.Text) {
                this.CommitText ();
                this.StartText (ev, point);
            }
        });
        this.canvas.addEventListener ('click', (ev) => {
            // the second click of a double click adds nothing: the double click ends the line at the first one
            if (this.toolType !== AnnotationToolType.Line || ev.button !== 0 || ev.detail > 1) {
                return;
            }
            this.AddLinePoint (this.GetLinePoint (this.GetCanvasPoint (ev), ev.shiftKey));
        });
        this.canvas.addEventListener ('dblclick', (ev) => {
            if (this.toolType === AnnotationToolType.Line) {
                ev.preventDefault ();
                this.EndLine ();
            }
        });
        this.canvas.addEventListener ('pointermove', (ev) => {
            if (this.currentLine !== null) {
                this.linePreview = this.GetLinePoint (this.GetCanvasPoint (ev), ev.shiftKey);
                this.Redraw ();
                return;
            }
            if (this.currentStroke === null) {
                return;
            }
            // the coalesced events keep the line smooth when the pointer moves fast
            let events = (ev.getCoalescedEvents ? ev.getCoalescedEvents () : [ev]);
            for (let event of (events.length > 0 ? events : [ev])) {
                this.currentStroke.points.push (this.GetCanvasPoint (event));
            }
            this.Redraw ();
        });
        let EndStroke = () => {
            this.currentStroke = null;
        };
        this.canvas.addEventListener ('pointerup', EndStroke);
        this.canvas.addEventListener ('pointercancel', EndStroke);
    }

    // The end of an existing line (or the first point of the line being drawn) nearest to the point within the snap
    // distance, or null.
    GetNearestLineEnd (point)
    {
        let nearest = null;
        let nearestDistance = lineSnapDistance * this.pixelRatio;
        let ends = [];
        for (let annotation of this.annotations) {
            if (annotation.type === AnnotationToolType.Line && annotation !== this.currentLine) {
                ends.push (annotation.points[0], annotation.points[annotation.points.length - 1]);
            }
        }
        // the first point closes the line being drawn
        if (this.currentLine !== null && this.currentLine.points.length > 1) {
            ends.push (this.currentLine.points[0]);
        }
        for (let end of ends) {
            let distance = Math.hypot (end.x - point.x, end.y - point.y);
            if (distance <= nearestDistance) {
                nearest = { x : end.x, y : end.y };
                nearestDistance = distance;
            }
        }
        return nearest;
    }

    // Where a point clicked at the given position goes: with Shift, the segment from the last point of the line is
    // turned to the nearest multiple of 45° (horizontal, vertical or diagonal), keeping its length; otherwise near an
    // end of a line the point snaps to it.
    GetLinePoint (point, snapAngle)
    {
        if (snapAngle && this.currentLine !== null) {
            let last = this.currentLine.points[this.currentLine.points.length - 1];
            let dx = point.x - last.x;
            let dy = point.y - last.y;
            let length = Math.sqrt (dx * dx + dy * dy);
            let angle = Math.round (Math.atan2 (dy, dx) / (Math.PI / 4.0)) * (Math.PI / 4.0);
            return { x : last.x + length * Math.cos (angle), y : last.y + length * Math.sin (angle) };
        }
        let end = this.GetNearestLineEnd (point);
        return end !== null ? end : point;
    }

    // Adds a clicked point to the line being drawn, or starts a new line. The line enters the history with its second
    // point (a single click leaves nothing) and grows with the next ones.
    AddLinePoint (point)
    {
        if (this.currentLine === null) {
            this.currentLine = {
                type : AnnotationToolType.Line,
                color : this.color,
                width : penWidth * this.pixelRatio,
                points : [point]
            };
            this.linePreview = point;
            this.Redraw ();
            return;
        }
        let last = this.currentLine.points[this.currentLine.points.length - 1];
        if (last.x === point.x && last.y === point.y) {
            return;
        }
        this.currentLine.points.push (point);
        this.linePreview = point;
        if (this.currentLine.points.length === 2) {
            this.AddAnnotation (this.currentLine);
        } else {
            this.isSaved = false;
            this.Redraw ();
        }
    }

    // Ends the line being drawn: the points clicked stay, the segment following the pointer goes away.
    EndLine ()
    {
        if (this.currentLine === null) {
            return;
        }
        this.currentLine = null;
        this.linePreview = null;
        this.Redraw ();
    }

    // Opens a text field where the operator clicked; Enter or a click elsewhere confirms it, Escape cancels it.
    StartText (ev, point)
    {
        let element = AddDomElement (this.overlay, 'input', 'ov_annotation_text_input');
        element.setAttribute ('type', 'text');
        element.setAttribute ('placeholder', Loc ('Type a note'));
        element.style.color = this.color;
        element.style.fontSize = this.GetDisplayedTextSize () + 'px';
        let overlayRect = this.overlay.getBoundingClientRect ();
        element.style.left = (ev.clientX - overlayRect.left) + 'px';
        element.style.top = (ev.clientY - overlayRect.top - this.GetDisplayedTextSize () / 2) + 'px';
        this.textInput = {
            element : element,
            point : point,
            color : this.color
        };
        element.addEventListener ('keydown', (keyEv) => {
            keyEv.stopPropagation ();
            if (keyEv.key === 'Enter') {
                this.CommitText ();
            } else if (keyEv.key === 'Escape') {
                this.CancelText ();
            }
        });
        element.addEventListener ('blur', () => {
            this.CommitText ();
        });
        // the focus is given after the pointer event, otherwise the click takes it away again
        setTimeout (() => {
            if (this.textInput !== null && this.textInput.element === element) {
                element.focus ();
            }
        }, 0);
    }

    // Size of the text on the screen, in CSS pixels, so the text field looks like the drawn text.
    GetDisplayedTextSize ()
    {
        let rect = this.canvas.getBoundingClientRect ();
        return textSize * this.pixelRatio * rect.height / this.canvas.height;
    }

    CommitText ()
    {
        if (this.textInput === null) {
            return;
        }
        let textInput = this.textInput;
        this.textInput = null;
        let text = textInput.element.value.trim ();
        textInput.element.remove ();
        if (text.length === 0) {
            return;
        }
        this.AddAnnotation ({
            type : AnnotationToolType.Text,
            color : textInput.color,
            size : textSize * this.pixelRatio,
            point : textInput.point,
            text : text
        });
    }

    CancelText ()
    {
        if (this.textInput === null) {
            return;
        }
        let element = this.textInput.element;
        this.textInput = null;
        element.remove ();
    }

    Redraw ()
    {
        let context = this.context;
        context.clearRect (0, 0, this.canvas.width, this.canvas.height);
        if (this.snapshot !== null && this.snapshot.complete) {
            context.drawImage (this.snapshot, 0, 0, this.canvas.width, this.canvas.height);
        }
        for (let annotation of this.annotations) {
            if (annotation.type === AnnotationToolType.Pen) {
                context.strokeStyle = annotation.color;
                context.fillStyle = annotation.color;
                context.lineWidth = annotation.width;
                context.lineCap = 'round';
                context.lineJoin = 'round';
                let points = annotation.points;
                if (points.length === 1) {
                    // a single click leaves a dot
                    context.beginPath ();
                    context.arc (points[0].x, points[0].y, annotation.width / 2.0, 0.0, 2.0 * Math.PI);
                    context.fill ();
                    continue;
                }
                context.beginPath ();
                context.moveTo (points[0].x, points[0].y);
                for (let i = 1; i < points.length; i++) {
                    context.lineTo (points[i].x, points[i].y);
                }
                context.stroke ();
            } else if (annotation.type === AnnotationToolType.Line) {
                this.DrawLine (annotation, annotation === this.currentLine ? this.linePreview : null);
            } else if (annotation.type === AnnotationToolType.Text) {
                context.font = annotation.size + 'px Quicksand, sans-serif';
                context.textBaseline = 'middle';
                // a thin outline of the opposite brightness keeps the text readable on the model and on the background
                context.lineWidth = annotation.size / 8.0;
                context.lineJoin = 'round';
                context.strokeStyle = (annotation.color === '#000000' ? '#ffffff' : 'rgba(0,0,0,0.6)');
                context.strokeText (annotation.text, annotation.point.x, annotation.point.y);
                context.fillStyle = annotation.color;
                context.fillText (annotation.text, annotation.point.x, annotation.point.y);
            }
        }
        // a line with its first point only is not in the list yet
        if (this.currentLine !== null && !this.annotations.includes (this.currentLine)) {
            this.DrawLine (this.currentLine, this.linePreview);
        }
    }

    // Draws a segmented line, plus the segment from its last point to the pointer while it is being drawn.
    DrawLine (line, preview)
    {
        let context = this.context;
        let points = (preview !== null ? [...line.points, preview] : line.points);
        context.strokeStyle = line.color;
        context.fillStyle = line.color;
        context.lineWidth = line.width;
        context.lineCap = 'round';
        context.lineJoin = 'round';
        if (points.length === 1) {
            context.beginPath ();
            context.arc (points[0].x, points[0].y, line.width / 2.0, 0.0, 2.0 * Math.PI);
            context.fill ();
            return;
        }
        context.beginPath ();
        context.moveTo (points[0].x, points[0].y);
        for (let i = 1; i < points.length; i++) {
            context.lineTo (points[i].x, points[i].y);
        }
        context.stroke ();
    }

    Save ()
    {
        this.EndLine ();
        this.CommitText ();
        let date = new Date ();
        let Pad = (value) => value.toString ().padStart (2, '0');
        let fileName = 'snapshot_' + date.getFullYear () + Pad (date.getMonth () + 1) + Pad (date.getDate ()) + '_' + Pad (date.getHours ()) + Pad (date.getMinutes ()) + Pad (date.getSeconds ()) + '.png';
        DownloadUrlAsFile (this.canvas.toDataURL ('image/png'), fileName);
        this.isSaved = true;
    }

    // Places the overlay over the viewer canvas: the snapshot keeps its proportions when the window changes.
    Resize ()
    {
        if (!this.isActive || this.overlay === null) {
            return;
        }
        let viewerCanvas = this.viewer.GetCanvas ();
        let rect = viewerCanvas.getBoundingClientRect ();
        this.overlay.style.left = (rect.left + window.scrollX) + 'px';
        this.overlay.style.top = (rect.top + window.scrollY) + 'px';
        this.overlay.style.width = rect.width + 'px';
        this.overlay.style.height = rect.height + 'px';
        let scale = Math.min (rect.width / this.canvas.width, rect.height / this.canvas.height);
        this.canvas.style.width = (this.canvas.width * scale) + 'px';
        this.canvas.style.height = (this.canvas.height * scale) + 'px';
        this.UpdateToolbarPosition ();
        if (this.textInput !== null) {
            this.CommitText ();
        }
    }
}
