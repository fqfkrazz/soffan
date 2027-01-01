/*
 * The program for computers: a window with the same app as on the TV.
 *
 * The page has no more rights here than it would have in a browser. It is shut in (sandbox), it can only come from
 * the files of the app itself, and all it can ask of the computer is what preload.js lists.
 */
'use strict';
const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, screen, session } = require('electron');
const dgram = require('dgram');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const services = require('./services');

const ORIGIN = 'app://soffan';
const WIDTH = 1920; // what the pages are drawn for
const HEIGHT = 1080;
const BACKGROUND = '#10121a';
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.mp3': 'audio/mpeg'
};
// Stricter than the one in index.html, which has to suit old TVs too.
const POLICY = [
  "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self' http: https: data: blob:",
  "media-src 'self' http: https: blob:", "connect-src 'self' http: https:", 'frame-src http://127.0.0.1:*',
  "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"
].join('; ');

// In the finished program the app is next to this file, otherwise in the project.
const FILES = [path.join(__dirname, 'app'), path.join(__dirname, '..', 'app')].find((folder) => fs.existsSync(folder));
const HLS = [path.join(__dirname, 'hls'), path.join(__dirname, 'node_modules', 'hls.js', 'dist')].map((folder) => path.join(folder, 'hls.light.min.js')).find((file) => fs.existsSync(file));

let win = null;
const bridge = services.create(path.join(FILES, 'service', 'bridge.js'), ORIGIN);

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, supportFetchAPI: true, stream: true } }]);
app.enableSandbox();
// A Mac would otherwise keep a key for the cookies in the user's keychain, and ask for the password after every update.
// The app has no cookies of its own. All there can be are those that come with a trailer.
if (process.platform === 'darwin') app.commandLine.appendSwitch('use-mock-keychain');app.setAppUserModelId('io.github.fqfkrazz.soffan');

/* The file for an address in the app, or null. */
function fileFor(address) {
  const url = new URL(address);
  if (url.host !== 'soffan') return null;
  const name = path.posix.normalize(decodeURIComponent(url.pathname));
  if (name === '/js/hls.js') return HLS;
  const file = path.join(FILES, name);
  return file.startsWith(FILES + path.sep) && TYPES[path.extname(file)] && !name.startsWith('/service/') ? file : null;
}

async function serve(request) {
  const headers = { 'Content-Security-Policy': POLICY, 'X-Content-Type-Options': 'nosniff' };
  // What a Samsung TV provides itself.
  if (request.url.includes('/$WEBAPIS/')) return new Response('', { headers: { ...headers, 'Content-Type': TYPES['.js'] } });
  let file = null;
  let data;
  try {
    file = fileFor(request.url);
    data = file && await fs.promises.readFile(file);
  } catch { /* not there */ }
  if (!data) return new Response('', { status: 404, headers });
  // Where a Samsung TV draws its video. Elsewhere it would count as a plugin.
  if (file.endsWith('index.html')) data = Buffer.from(data.toString().replace(/<object id="av-surface".*?<\/object>/, ''));
  headers['Content-Type'] = TYPES[path.extname(file)];
  headers['Accept-Ranges'] = 'bytes';
  // Sound is asked for in parts, and could not start over again otherwise.
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('range') || '');
  if (!range) return new Response(data, { headers });
  const from = Number(range[1]);
  const to = Math.min(range[2] ? Number(range[2]) : Infinity, data.length - 1);
  if (from > to) return new Response('', { status: 416, headers: { ...headers, 'Content-Range': `bytes */${data.length}` } });
  headers['Content-Range'] = `bytes ${from}-${to}/${data.length}`;
  return new Response(data.subarray(from, to + 1), { status: 206, headers });
}

/*
 * The computer's own address on the home network, or ''. There can be several, for virtual machines and the like.
 * The right one is what would be used to get out. Choosing it this way sends nothing.
 */
function homeAddress() {
  const all = Object.values(os.networkInterfaces()).flat().filter((a) => a.family === 'IPv4' && !a.internal).map((a) => a.address);
  const home = all.filter((a) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a));
  return new Promise((resolve) => {
    const socket = dgram.createSocket('udp4');
    const done = (address) => {
      clearTimeout(timer);
      try { socket.close(); } catch { /* closed already */ }
      resolve(home.includes(address) ? address : home[0] || '');
    };
    const timer = setTimeout(done, 500, '');
    socket.on('error', () => done(''));
    socket.connect(53, '192.0.2.1', () => done(socket.address().address)); // an address that is for examples only
  });
}

// Where the app looks for servers, and the only things it asks there. See app/js/network.js.
const PROBES = { 8096: '/System/Info/Public', 5055: '/api/v1/status', 5056: '/soffan' };
const MOST = 20000; // longer answers are something else

function probe(address, name, ms) {
  const parts = /^((?:10|127|192\.168|172\.(?:1[6-9]|2\d|3[01]))(?:\.\d{1,3}){2,3}):(\d{4})$/.exec(address);
  const nothing = { status: 0, body: '' };
  if (!parts || PROBES[parts[2]] !== name) return Promise.resolve(nothing);
  return new Promise((resolve) => {
    const request = http.get({ host: parts[1], port: parts[2], path: name, agent: false }, (answer) => {
      let body = '';
      answer.setEncoding('utf8');
      answer.on('data', (piece) => {
        body += piece;
        if (body.length > MOST) request.destroy();
      });
      answer.on('end', () => done({ status: answer.statusCode, body }));
      answer.on('error', () => done(nothing));
    });
    const timer = setTimeout(() => request.destroy(), Math.max(100, Math.min(5000, ms || 0)));
    function done(result) {
      clearTimeout(timer);
      resolve(result);
    }
    request.on('error', () => done(nothing));
    request.on('close', () => done(nothing));
  });
}

/* Only the page of the app may ask for anything, not a trailer inside it. */
function fromApp(event) {
  const frame = event.senderFrame;
  return !!win && !!frame && frame === win.webContents.mainFrame && frame.url.startsWith(ORIGIN + '/');
}

ipcMain.on('address', async (event) => { event.returnValue = fromApp(event) ? await homeAddress() : ''; });
ipcMain.handle('launch', (event, name, value) => (fromApp(event) && name === 'soffan.bridge' ? bridge.start(String(value)) : 'not here'));
ipcMain.handle('probe', (event, address, name, ms) => (fromApp(event) ? probe(String(address), String(name), Number(ms)) : { status: 0, body: '' }));
ipcMain.on('full-screen', (event) => { if (fromApp(event)) win.setFullScreen(!win.isFullScreen()); });
ipcMain.on('leave', (event) => { if (fromApp(event)) win.setFullScreen(false); });

/* ---------- the window ---------- */

const placeFile = () => path.join(app.getPath('userData'), 'window.json');

function savedPlace() {
  const usual = { width: 1280, height: 720 };
  try {
    const saved = JSON.parse(fs.readFileSync(placeFile(), 'utf8'));
    const { x, y, width, height } = saved;
    if (![x, y, width, height].every(Number.isInteger) || width < 640 || height < 360) return usual;
    // The screen it was on may be gone.
    const area = screen.getDisplayMatching({ x, y, width, height }).workArea;
    const seen = x < area.x + area.width - 100 && x + width > area.x + 100 && y >= area.y - 10 && y < area.y + area.height - 100;
    return seen ? { x, y, width, height, maximized: saved.maximized === true, fullScreen: saved.fullScreen === true } : { ...usual, maximized: saved.maximized === true };
  } catch { return usual; }
}
function savePlace() {
  const state = { ...win.getNormalBounds(), maximized: win.isMaximized(), fullScreen: win.isFullScreen() };
  try { fs.writeFileSync(placeFile(), JSON.stringify(state)); } catch { /* then it opens as usual next time */ }
}

/* The pages have one size. They are made to fit the window by zooming. */
function fit() {
  const [width, height] = win.getContentSize();
  if (width && height) win.webContents.setZoomFactor(Math.max(0.25, Math.min(width / WIDTH, height / HEIGHT)));
}

function open() {
  const place = savedPlace();
  win = new BrowserWindow({
    title: 'Soffan', show: false, useContentSize: !('x' in place), minWidth: 640, minHeight: 400, backgroundColor: BACKGROUND,
    width: place.width, height: place.height, x: place.x, y: place.y,
    fullscreen: place.fullScreen === true,
    icon: process.platform === 'linux' ? path.join(FILES, 'icon.png') : undefined, // the others take it from the program
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false,
      autoplayPolicy: 'no-user-gesture-required', spellcheck: false, backgroundThrottling: false,
      devTools: !app.isPackaged
    }
  });
  if (place.maximized) win.maximize();
  win.on('resize', fit);
  win.on('close', savePlace);
  win.on('closed', () => { win = null; });
  win.once('ready-to-show', () => win.show());

  const page = win.webContents;
  page.on('did-finish-load', fit);
  page.on('will-navigate', (event) => event.preventDefault());
  page.on('page-title-updated', (event) => event.preventDefault());
  page.setWindowOpenHandler(() => ({ action: 'deny' }));
  page.on('before-input-event', (event, input) => {
    const full = input.key === 'F11' || (input.key === 'Enter' && input.alt);
    if (input.type === 'keyDown' && full && !input.isAutoRepeat) win.setFullScreen(!win.isFullScreen());
    if (full) event.preventDefault();
  });
  win.loadURL(ORIGIN + '/index.html');
}

/* The texts of the app, in the language of the computer. Gives what finds one. */
function texts() {
  const script = fs.readFileSync(path.join(FILES, 'js', 'languages.js'), 'utf8');
  const all = JSON.parse(script.slice(script.indexOf('{'), script.lastIndexOf('}') + 1));
  const own = all[app.getLocale()] || all[app.getLocale().split('-')[0]] || all.en;
  return (key, english) => (!english && own.texts['desktop.' + key]) || all.en.texts['desktop.' + key];
}

/* On a Mac the shortcuts for copying, leaving and the like come from the menu, so there has to be one. Others need none. */
function menu() {
  if (process.platform !== 'darwin') return null;
  const t = texts();
  const item = (role, key) => ({ role, label: t(key) });
  const line = { type: 'separator' };
  return Menu.buildFromTemplate([
    { label: 'Soffan', submenu: [item('hide', 'hide'), item('hideOthers', 'hideOthers'), line, item('quit', 'quit')] },
    { label: t('edit'), submenu: [item('undo', 'undo'), item('redo', 'redo'), line, item('cut', 'cut'), item('copy', 'copy'), item('paste', 'paste'), item('selectAll', 'selectAll')] },
    { label: t('window'), submenu: [item('minimize', 'minimize'), item('togglefullscreen', 'fullScreen'), line, item('close', 'close')] }
  ]);
}

/*
 * An AppImage is started without the sandbox where the system does not allow it one, as in Ubuntu. Soffan shows what
 * comes from servers and has to be shut in, so then it says why and leaves.
 */
function refuse() {
  const t = texts();
  console.error('Soffan: ' + t('notShutIn', true));
  dialog.showErrorBox('Soffan', t('notShutIn'));
  app.exit(1);
}

if (process.argv.includes('--no-sandbox')) app.whenReady().then(refuse);
else if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.on('web-contents-created', (event, contents) => contents.on('will-attach-webview', (e) => e.preventDefault()));
  app.on('window-all-closed', () => app.quit());
  app.on('quit', bridge.stop);
  app.whenReady().then(() => {
    Menu.setApplicationMenu(menu());
    protocol.handle('app', serve);
    // The app needs no camera, no position and nothing else that has to be asked for.
    session.defaultSession.setPermissionRequestHandler((contents, permission, answer) => answer(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    session.defaultSession.on('will-download', (event) => event.preventDefault());
    open();
  });
}
