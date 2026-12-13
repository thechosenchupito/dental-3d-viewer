# Desktop app

The website packaged as a desktop program with [Electron](https://www.electronjs.org/) and
[electron-builder](https://www.electron.build/). Everything runs on the computer: the scans are opened from the disk and
never leave it.

## Files

- `main.js`: main process of Electron. It opens a window on `https://dental-3d-viewer.localhost/` and answers those
  requests with the files of `app/`, so the page has a fixed origin of its own (cookies and the language-change session
  are kept). Other addresses go to the network, links to other sites open in the system browser.
- `prepare.mjs`: fills `app/` with `website/index.html` (pointed to the production bundle), `website/assets/` (without
  the example models) and `build/website/`, and copies the version of the root `package.json`. Nothing of `test/` is
  copied.
- `package.json`: dependencies and electron-builder configuration (targets, product name, app id).
- `app/` and `dist/` are generated and ignored by git.

## Commands

Run them from the repository root.

| Command | What it does |
| --- | --- |
| `npm run desktop_install` | Installs Electron and electron-builder in `desktop/node_modules` (once, downloads about 100–200 MB). |
| `npm run desktop_start` | Builds the website, prepares `app/` and opens the app, to try it. |
| `npm run desktop_dist` | Builds the executables for the current system into `desktop/dist/`. |
| `npm run desktop_dist_win` / `_linux` / `_mac` | Same, for one system. |

Targets: Windows installer (NSIS) and portable `.exe`, Linux AppImage, macOS `.dmg`.

## Notes

- If `desktop_start` fails because the Electron binary is missing (npm sometimes skips its download), run
  `node desktop/node_modules/electron/install.js` once.
- Build each system on that system: Windows executables built on Linux need Wine, macOS ones can be built only on a
  Mac.
- The executables are not signed: Windows SmartScreen and macOS Gatekeeper warn the first time they are opened.
- Icon: without one the app has the Electron icon. Put a square PNG of at least 512×512 px in
  `desktop/build/icon.png` (electron-builder reads it from there).
