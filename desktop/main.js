// Desktop app: a window of Electron that shows the website prepared in app/ by prepare.mjs. The pages are served from
// https://dental-3d-viewer.localhost/, intercepted here and answered with the local files, so the page keeps a fixed
// origin of its own: fetch of the relative assets works, and the cookies (language, settings) and the IndexedDB
// session of a language change are kept between launches. Requests to any other address go to the network as usual
// (some importers of other formats load their libraries from a CDN).

const { app, BrowserWindow, protocol, net, shell } = require ('electron');
const fs = require ('node:fs/promises');
const path = require ('node:path');

const appHost = 'dental-3d-viewer.localhost';
const appUrl = 'https://' + appHost + '/index.html';
const appRoot = path.join (__dirname, 'app');

const contentTypes = {
    '.html' : 'text/html; charset=utf-8',
    '.js' : 'text/javascript; charset=utf-8',
    '.css' : 'text/css; charset=utf-8',
    '.json' : 'application/json',
    '.svg' : 'image/svg+xml',
    '.png' : 'image/png',
    '.jpg' : 'image/jpeg',
    '.ico' : 'image/x-icon',
    '.woff' : 'font/woff',
    '.ttf' : 'font/ttf',
    '.wasm' : 'application/wasm'
};

// Answers a request to the app address with a file of app/, never with a file outside it.
async function ServeAppFile (url)
{
    let relativePath = decodeURIComponent (url.pathname);
    if (relativePath.endsWith ('/')) {
        relativePath += 'index.html';
    }
    let filePath = path.normalize (path.join (appRoot, relativePath));
    if (!filePath.startsWith (appRoot + path.sep)) {
        return new Response ('Not found', { status : 404 });
    }
    try {
        let content = await fs.readFile (filePath);
        let contentType = contentTypes[path.extname (filePath).toLowerCase ()] || 'application/octet-stream';
        return new Response (content, { status : 200, headers : { 'Content-Type' : contentType } });
    } catch {
        return new Response ('Not found', { status : 404 });
    }
}

function CreateWindow ()
{
    let window = new BrowserWindow ({
        width : 1400,
        height : 900,
        autoHideMenuBar : true,
        webPreferences : {
            contextIsolation : true,
            nodeIntegration : false,
            sandbox : true
        }
    });

    // links that open a new window (e.g. the info pages) go to the system browser
    window.webContents.setWindowOpenHandler ((details) => {
        let url = new URL (details.url);
        if ((url.protocol === 'https:' || url.protocol === 'http:') && url.hostname !== appHost) {
            shell.openExternal (details.url);
        }
        return { action : 'deny' };
    });
    // the window shows only the app: any other page is opened in the system browser
    window.webContents.on ('will-navigate', (event, targetUrl) => {
        if (new URL (targetUrl).hostname !== appHost) {
            event.preventDefault ();
            shell.openExternal (targetUrl);
        }
    });

    window.loadURL (appUrl);
}

app.whenReady ().then (() => {
    protocol.handle ('https', (request) => {
        let url = new URL (request.url);
        if (url.hostname === appHost) {
            return ServeAppFile (url);
        }
        return net.fetch (request, { bypassCustomProtocolHandlers : true });
    });

    CreateWindow ();
    // macOS: a click on the dock icon reopens the window
    app.on ('activate', () => {
        if (BrowserWindow.getAllWindows ().length === 0) {
            CreateWindow ();
        }
    });
});

app.on ('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit ();
    }
});
