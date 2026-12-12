# Changelog

Italian version: [CHANGELOG.it.md](./CHANGELOG.it.md)

## Added
- Dental test models (31 STL files) in `test/testfiles/dental/`.
- Reference grid assets: `grid_reference.svg`, `.stl`, `.obj`, `.mtl`.
- Engine: `DetectCusps` (cusp detection by topological persistence of local maxima along the occlusal direction), `SegmentTeeth` (tooth separation from concave grooves) and `GetWeldedMesh` (vertex welding and vertex graph), with tests.
- Website: new toolbar button that, in a single step:
  - splits the model into two separately selectable meshes, "Lower arch" and "Upper arch" (once per loaded model);
  - detects the cusps of every tooth and shows them as small red markers;
  - aligns a black reference grid to each arch, using the current up vector as occlusal direction.
- Markers and grids are visible only while the matching arch is selected.
- "Show/hide cusps" toggle button: visible only when the grid is enabled, on by default every time the grid is enabled. It hides only the markers, the grid stays.
- Viewer: `RemoveExtraObject` / `ViewerModel.RemoveObject` to remove a single extra object.
- Explanatory comments on the new functions and changes.
- Cube views: the Details panel has six buttons (Top, Bottom, Front, Back, Left, Right), laid out like an unfolded cube, that fit the visible meshes from each face of a cube aligned to the current up vector.
- Viewer: `FitSphereToWindowFromDirection` and `GetUpVectorDirection`.
- Arch view on load: when the model is a single dental arch, the up vector is set to the arch axis and the camera looks at the chewing surfaces (where the grid lies) with the incisors at the top of the screen, like in the reference grid: Top view for a lower arch, Bottom view for an upper arch. The cube views are aligned to the arch midline (Front faces the incisors).
- Website: `DetectArchOrientation` (single arch, upper or lower, up axis, direction of the incisors).
- Cube view buttons: the button of the current view is highlighted (until the camera is rotated by hand or the up vector changes); while the camera moves to a view the buttons are disabled and mouse/touch rotation, pan and zoom are ignored.
- Viewer/navigation: `IsCameraAnimating`, `SetUserOrbitHandler`, and an optional `onFinished` callback for `MoveCamera` / `FitSphereToWindowFromDirection`; a new camera animation now replaces the running one instead of overlapping with it.
- Virtual model base for the upper arch, following the "Virtual Base" workflow of 3Shape Ortho Analyzer (ABO max base): when a single upper arch is loaded, the outer (vestibular) gum is cut 2 mm beyond the gum margin of the teeth, while the palate is kept up to the line of the last teeth; the standard maxillary base `MAX.stl` (`website/assets/dental/`) takes the place of the cut gum. Its outline is scaled across and along the arch to enclose the whole kept scan with a 2 mm margin, centered on the palatal midline with its front tip towards the incisors; its face towards the teeth lies at the cut height around the teeth and has a hole for the palate, and the base is thick enough to contain the palate. The cut only hides triangles of the displayed model (they are neither drawn nor picked): the model data, the cusps and the grid are not affected. The base has a plaster (beige) color, so it stands out from the scan, and it is included in the framing of the cube views. `MAN.stl` (mandibular base) is copied too, not used yet. The base is disabled for now (see Changed).
- Model rotation: below the cube views, the Details panel has buttons that rotate the model relative to the screen, tilt forward/back (↑ ↓), tilt left/right (← →) and turn in the screen plane (↺ ↻), by the selected step (1°, 5°, 15° or 90°, 5° at start), and a "Reset rotation" button that brings back the orientation of the file. The rotation changes the model data (transformation of the root node): arch recognition, cusps, grid, virtual base and export use the rotated model. After a rotation the measurement and the base with its cut are removed, the grids stay in place and the cusp markers follow the teeth (see Changed); the camera does not move.
- Model move: below the rotation buttons, the Details panel has buttons that move the model relative to the screen, up/down (↑ ↓), left/right (← →) and towards/away from the viewer (⊙ ⊗), by the selected step (0.1, 0.5, 1 or 5 mm, 1 mm at start), and a "Reset position" button that brings back the position of the file (the rotation stays, and "Reset rotation" keeps the move). The move changes the model data like the rotation, and the model keeps rotating around its own center. As with the rotation, the grids stay in place and the cusp markers follow the teeth.
- Snapshot mode for notes: a new toolbar button (camera icon, next to the grid buttons) locks the current view into a snapshot placed over the 3D view, so the camera can no longer move. On the snapshot the operator writes notes with the Pen (freehand drawing with mouse, touch or stylus) or with Text (click where the note goes, type it on the keyboard, Enter or a click elsewhere confirms it, Escape cancels it), in five colors (red, blue, green, black, white). Undo cancels the last change and Redo applies it again (Clear can be undone too); Undo is disabled at the first change, Redo at the last one and Clear when there are no notes. Clear removes all the notes, "Save image" downloads the annotated snapshot as PNG (`snapshot_<date>_<time>.png`), and Close (or the toolbar button again) goes back to the 3D view, asking for a confirmation when there are unsaved notes. The toolbar of the snapshot can be dragged anywhere over it by the handle (⠿) at its left, so it does not hide the part to annotate; it stays inside the view and keeps its place for the next snapshots. The snapshot is discarded when it is closed or a new model is loaded.
- Loading screen: while the model loads and while the dental steps run (arch recognition after loading, arch split, cusps and grids, the new computation after a rotation or a move when the grid has to be built again), a screen with a spinner and the name of the running step covers the page, so it is clear that the page is working and nothing can be clicked meanwhile. On the website it replaces the "Loading Model" dialog; the embedded viewer keeps the dialog.
- Multilingual interface: Italian (default), English, Spanish, French, German and Russian. A selector at the right of the header, always visible, changes the language: the choice is saved in a cookie and the page is reloaded in the new language (with a model loaded it asks first, because the model is closed). Every text of the interface and the error messages of the importers are translated; the translations are in `source/website/locales/` (one file per language, keyed by the English text), and a test checks that every language has all the texts with the same placeholders.
- Viewer: `UpdateMainObject`, to call after changing the transformation or the geometry of the main object (the edges are generated again).

## Changed
- Model rotation is immediate and only the model moves: the reference grids stay in place and the cusp markers follow the teeth, with nothing computed again (before, markers and grids were removed and computed again after every rotation, which was slow). The front of the cube views does not change either. The grids and the cusps are computed again only when the grid is on but was not built (e.g. the arch split failed in the old orientation), or when the grid is turned off and on, which aligns it to the rotated model.
- The virtual model base of the upper arch is disabled for now: its calls are commented out in `website.js` (`SetArchView`, `UpdateDentalObjects`), so the gum is no longer cut and the base is not shown. The code of the base stays in place, ready to be enabled again.
- For the moment the Details panel no longer shows the properties of the selected mesh or material: it contains only the cube view buttons and the model rotation and move buttons.
- The dense single-arch segmentation test reads the local scan from an anonymized folder (`092226-P01`) and is skipped when the local scans are missing (fresh clone, CI).
- Cusp detection is no longer a separate button: it is part of the grid loading.
- Cusp markers are smaller (radius 0.4% of the model diagonal).
- The grid scale also takes the arch depth into account, so deep arches fit inside it.

## Fixed

- The "Reset to Default" button of the settings goes through `Loc`, so it is translated too.
- The dense single-arch segmentation test has a 60 s timeout: the scan takes several seconds, more than the 2 s default of mocha.
- The front side of the arch (incisors) is detected from the arch width (narrow at the incisors, wide at the molars) instead of the skewness of the tooth centers, which picked the wrong side on some lower arches.
- The grid central axis is aligned with the palatal midline: it is the mirror symmetry axis of the whole arch (palate included) seen from the occlusal side, instead of the main axis of the tooth centers, which palatal fragments taken for teeth could rotate by about 20°. The grid is centered on that axis.
- Tooth-size filter widened (up to 2.5x the median), so large molars are no longer discarded.
- Distal molars fused with the gum segment now get cusps too (gum cusps at crown height are recovered).
- Measure tool and grid no longer interfere: each tool removes only its own extra objects instead of clearing all of them.
- Marker rotation and cusp precision (the upper arch no longer shows cusps on the roots).
- Tooth segmentation on dense scans: the concavity is measured on a neighborhood radius proportional to the model size (`relativeRadius`), so real single-arch scans are split into teeth.
- Arch split no longer triggers on a single arch with isolated misdetected fragments (each arch needs at least 3 teeth).
- A single upper arch gets its occlusal direction flipped automatically, so cusps are detected on the crowns and not on the roots.
- With the edges shown, the edges of the gum hidden by the cut of the virtual base are no longer drawn (the edges are generated again after the cut).
