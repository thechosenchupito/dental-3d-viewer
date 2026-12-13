// Prepares desktop/app/, the website shown by the desktop app: the page, its assets and the production bundle (run
// `npm run build_website` first, the `desktop_*` scripts of the root package.json do it). Like tools/create_package.py
// it points the page to the bundle copied next to it. Only website/ and build/website/ are copied: nothing of test/,
// where the patient scans are, ends up in the app. The version of the app follows the root package.json.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const desktopDir = path.dirname (fileURLToPath (import.meta.url));
const rootDir = path.dirname (desktopDir);
const appDir = path.join (desktopDir, 'app');
const bundleDir = path.join (rootDir, 'build', 'website');

// example models of the start page, hidden for the dental use: not needed in the app
const skippedAssets = ['models'];

function Fail (message)
{
    console.error ('prepare: ' + message);
    process.exit (1);
}

if (!fs.existsSync (path.join (bundleDir, 'o3dv.website.min.js'))) {
    Fail ('build/website/ is missing, run "npm run build_website" first');
}

fs.rmSync (appDir, { recursive : true, force : true });
fs.mkdirSync (appDir, { recursive : true });

// page: the website block points to the bundle in o3dv/ (the development page loads ../build/website_dev/)
let page = fs.readFileSync (path.join (rootDir, 'website', 'index.html'), 'utf8');
let blockStart = '<!-- website start -->';
let blockEnd = '<!-- website end -->';
let startIndex = page.indexOf (blockStart);
let endIndex = page.indexOf (blockEnd);
if (startIndex === -1 || endIndex === -1) {
    Fail ('the website block is missing in website/index.html');
}
let bundleLinks = [
    blockStart,
    '    <link rel="stylesheet" type="text/css" href="o3dv/o3dv.website.min.css">',
    '    <script type="text/javascript" src="o3dv/o3dv.website.min.js"></script>',
    '    '
].join ('\n');
page = page.substring (0, startIndex) + bundleLinks + page.substring (endIndex);
fs.writeFileSync (path.join (appDir, 'index.html'), page);

fs.cpSync (bundleDir, path.join (appDir, 'o3dv'), { recursive : true });
fs.cpSync (path.join (rootDir, 'website', 'assets'), path.join (appDir, 'assets'), {
    recursive : true,
    filter : (source) => !skippedAssets.includes (path.relative (path.join (rootDir, 'website', 'assets'), source))
});

// same version as the website
let rootPackage = JSON.parse (fs.readFileSync (path.join (rootDir, 'package.json'), 'utf8'));
let desktopPackagePath = path.join (desktopDir, 'package.json');
let desktopPackageText = fs.readFileSync (desktopPackagePath, 'utf8');
let desktopPackage = JSON.parse (desktopPackageText);
if (desktopPackage.version !== rootPackage.version) {
    desktopPackage.version = rootPackage.version;
    fs.writeFileSync (desktopPackagePath, JSON.stringify (desktopPackage, null, '\t') + '\n');
}

console.log ('prepare: desktop/app/ is ready (version ' + rootPackage.version + ')');
