# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Fork of Online 3D Viewer 0.19.0 (git remote `upstream` = kovacsv/Online3DViewer, `origin` = this fork) extended with dental-analysis tools for intraoral STL scans: arch split, cusp detection, reference grid, cube views and a virtual model base. Vanilla JavaScript ES modules, three.js 0.176, esbuild bundles, Mocha tests; no UI framework.

The owner writes in Italian (chat and commit messages): reply in Italian. Code, comments and identifiers stay in English.

## Commands

- `npm start`: builds the dev website bundle and serves the repo root (`http-server -c-1`, port 8080). Open http://localhost:8080/website/ (the page loads `build/website_dev/`). There is no watch mode: after a source change run `npm run build_website_dev` and reload.
- `npm test`: runs `mocha test`, i.e. `test/test.js`, which imports and calls every suite in `test/tests/` (a few seconds).
- One suite or test: `npx mocha test --grep "Tooth Segmentation"` (matches `describe`/`it` names). Suite files are not standalone: a new one must be imported and called in `test/test.js`.
- `npm run lint` / `npm run lint_fix`: ESLint on `source/` (config inside `package.json`).
- `npm run update_engine_exports`: regenerates `source/engine/main.js` from every `export` in `source/engine/*/`. Run it after adding, removing or renaming an engine export; never edit `main.js` by hand. The tests and `source/website/index.js` import `main.js`; the `build_engine*` scripts regenerate it, `npm test` and `build_website*` do not. Needs Python (`run-python3` calls `python` on Windows).
- `npm run build_website`, `build_engine`, `build_engine_module`: production bundles in `build/` (gitignored). `npm run create_dist` is the full CI pipeline (docs, bundles, package, lint, test).

Test baseline: everything passes except `Property Test / Property to string`, which expects `3.14` and gets `3,14` because of the Italian locale of the dev machine. Only other failures are regressions.

## Architecture

`source/engine/` is the upstream library, exported as `OV` (model, geometry, importers/exporters, three.js conversion, `Viewer`). `source/website/` is the browser app built around the engine's `Viewer`; `website.js` owns the app state and wires toolbar, sidebar, navigator and tools.

Dental code:
- Engine (pure geometry, no three.js, covered by Node tests): `model/toothsegmentation.js` (`SegmentTeeth`: splits a model at concave grooves; on dense scans the concavity uses a neighborhood radius relative to the model size), `model/cuspdetection.js` (`DetectCusps`: maxima along an up direction ranked by topological persistence), `model/weldedmesh.js` (`GetWeldedMesh`, shared by both).
- Website (three.js, no automated tests, so behavior must be checked in the browser): `cusptool.js` (`SplitModelIntoArches`, `DetectArchOrientation`, arch axis/symmetry heuristics, `CuspTool` for markers and grids), `dentalgrid.js` (grid rectangles traced from `test/testfiles/dental/grid_reference.svg`), `dentalbase.js` (virtual upper base), `sidebardetailspanel.js` (`CubeView` buttons; for now the Details panel shows only these).

Cross-file behavior to know before changing dental code:
- **Two coordinate spaces.** `Model` data keeps file coordinates; the displayed `mainThreeObject` is rotated by `ThreeModelLoader` (quaternion derived from the importer's `upVector`). Markers, grids and base are built in model coordinates inside objects that copy that quaternion. Directions crossing the boundary are converted: `GetModelUpDirection` (world to model), `ToWorld` in `SetArchView` (model to world).
- **The viewer up vector is the occlusal direction.** `CuspTool` and `SplitArches` read the camera up, which the user can change with the toolbar up-vector buttons. For a single arch, `SetArchView` (run with `RunTaskAsync` after the model is shown) snaps the up vector to the nearest of ±X/±Y/±Z (the only ones the viewer supports) and opens the Top view for a lower arch or the Bottom view for an upper one, incisors at the top of the screen.
- **The arch split replaces the model.** `SplitArches` builds a new `Model` with meshes named exactly `Lower arch` / `Upper arch`, converts it to a new three object with the same rotation, swaps `this.model`, a copy of `importResult` and `mainThreeObject`, and refills the navigator. The mesh selection passes the selected mesh name to `CuspTool.SetSelectedArch`, which shows only the matching arch group: these names link the two sides.
- **The upper-base cut is display-only.** `CreateArchBase` returns the base object plus an `IsKept` predicate; `HideCutTriangles` filters only the three.js geometry index, so the cut gum is neither drawn nor picked while the `Model` stays complete for segmentation, cusps and grid. The base STL is fetched from `assets/dental/MAX.stl` relative to the page (`website/assets/dental/`, copies in `test/testfiles/dental/`; `MAN.stl` is not used yet) and is included in the framing (`GetModelBoundingSphere`).
- **Extra objects.** Each tool adds and removes only its own objects (`Viewer.AddExtraObject` / `RemoveExtraObject`); `ClearExtra` would also remove the other tools' objects.
- **Stale async results.** Callbacks after `RunTaskAsync` or `fetch` check `this.model !== model` and stop when the model was replaced. A new camera animation replaces the running one; `MoveCamera` / `FitSphereToWindowFromDirection` accept `onFinished`; a user orbit (`SetUserOrbitHandler`) clears the highlighted cube view.
- `SegmentTeeth` is the costly step, and each caller (`DetectArchOrientation`, `SplitModelIntoArches`, `CuspTool.Show`) runs it again.

## Conventions

- Upstream code style: 4-space indent, a space before parentheses in calls and declarations (`Foo (a, b)`), opening brace of functions, classes and methods on its own line, of `if`/`for` on the same line, single quotes, `let` (module-level constants `const`), PascalCase functions and methods. ESLint checks only part of this: copy the surrounding code.
- Every change gets an entry in both `CHANGELOG.md` and `CHANGELOG.it.md`, same content, under the existing sections Added/Changed/Fixed = Aggiunto/Modificato/Corretto.
- UI strings go through `Loc (...)`.
- `.github/skills/*/SKILL.md` hold more detailed rules: `o3dv-engine-formats` (engine, importers/exporters, tests), `o3dv-website-viewer` (website UI), `threejs-webgl` (three.js rendering; written for three 0.182+, check every API against the installed 0.176). Read the relevant one before working in that area.

## Data and privacy

- The fixtures in `test/testfiles/dental/` are public CC BY 4.0 models; keep the attribution in its `README.md`.
- Folders `test/testfiles/dental/human_lower_jaw/<6 digits>-<name>/` are real patient scans, gitignored on purpose: use them only locally, never `git add -f` them, never send their content or the patient names to external services, and do not write patient names in tracked files. The `Tooth Segmentation / Dense single arch scan` test reads one of them, so it fails where the scans are missing (fresh clone, CI).
