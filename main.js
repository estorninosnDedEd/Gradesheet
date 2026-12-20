// main.js — Electron main process for the Adviser’s Desk app.
const { app, BrowserWindow, ipcMain, dialog, Menu, shell, nativeTheme, clipboard, nativeImage, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

// One instance only (two instances would fight over the same localStorage).
if (!app.requestSingleInstanceLock()) app.quit();

let win, splash;

// App icon for windows and the taskbar (the .exe's own icon and the installer / uninstaller icons come from the
// electron-builder config, see package.json). icon.ico sits in the project root and is packed with the app.
const ICON = path.join(__dirname, 'icon.ico');
// Windows groups taskbar icons / pins by this id: keep it identical to "appId" in package.json "build".
if (process.platform === 'win32') app.setAppUserModelId('com.electronic.gradesheet');
const SPLASH_MS = 5000;   // how long the splash stays up

// Splash: frameless card shown while the main window loads (and for at least SPLASH_MS).
function showSplash() {
  return new Promise(resolve => {
    splash = new BrowserWindow({
      width: 600, height: 380, frame: false, transparent: true, resizable: false,
      movable: false, center: true, show: false, alwaysOnTop: true, skipTaskbar: true,
      hasShadow: false, backgroundColor: '#00000000',
      webPreferences: { javascript: false, sandbox: true, contextIsolation: true },
    });
    splash.on('closed', () => { splash = null; });
    splash.webContents.once('did-fail-load', () => resolve());          // never block the app on a broken splash
    splash.once('ready-to-show', () => { splash.show(); setTimeout(resolve, SPLASH_MS); });
    // The splash runs no JavaScript, so the saved colour theme is stamped into the page before it loads.
    let html;
    try { html = fs.readFileSync(path.join(__dirname, 'splash.html'), 'utf8').replace('<html lang="en">', `<html lang="en" data-color="${savedColor()}">`).replace('{{VERSION}}', app.getVersion()); }
    catch (e) { return resolve(); }
    splash.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)).catch(() => resolve());
  });
}


// ---- UI scale -------------------------------------------------------------------------------------------------
// The layout was designed at Windows 125% display scaling. On higher scalings (150%, 175%...) Windows makes every CSS
// pixel physically bigger, which squeezes the table / charts. We soak up part of that growth with Chromium's zoom so
// the UI still gets bigger at 150%, but only a little, and the main area keeps its room.
//   DESIGN_SCALE : the Windows scaling the UI was tuned at (1.25 = 125%)
//   FOLLOW       : 0 = ignore Windows scaling above DESIGN_SCALE (looks exactly like 125%)
//                  1 = follow Windows fully (what you have now: 150% looks 150%)
//                  0.4 = a gentle middle: at 150% the UI looks about 135%
const DESIGN_SCALE = 1.25;
const FOLLOW = 0.4;
function uiZoomFor(sf) {
  if (!(sf > DESIGN_SCALE)) return 1;                                   // 100% / 125%: leave as designed
  return (DESIGN_SCALE + (sf - DESIGN_SCALE) * FOLLOW) / sf;            // 150% -> 0.90, 175% -> 0.83, 200% -> 0.78
}
function applyUiZoom() {
  if (!win || win.isDestroyed()) return;
  const d = screen.getDisplayMatching(win.getBounds());
  win.webContents.setZoomFactor(uiZoomFor(d.scaleFactor));
}

function createWindow() {
  win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 1000, minHeight: 650,
    backgroundColor: '#ffffff',
    icon: ICON,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  Menu.setApplicationMenu(null);
  const toggleDevTools = (event, input) => {
    if (input.type !== 'keyDown' || input.isAutoRepeat || !input.control || !input.shift ||
        typeof input.key !== 'string' || input.key.toLowerCase() !== 'i') return;
    event.preventDefault();
    if (win.webContents.isDevToolsOpened()) win.webContents.closeDevTools();
    else win.webContents.openDevTools({ mode: 'bottom' });
  };
  const hookedDevtools = new WeakSet();
  win.webContents.on('before-input-event', toggleDevTools);
  win.webContents.on('devtools-opened', () => {
    const devtools = win.webContents.devToolsWebContents;
    if (devtools && !hookedDevtools.has(devtools)) {
      hookedDevtools.add(devtools);
      devtools.on('before-input-event', toggleDevTools);
    }
  });
  win.on('page-title-updated', e => e.preventDefault());               // keep our "Adviser’s Desk - file name" title
  win.webContents.on('did-finish-load', titleFor);
  win.webContents.on('did-finish-load', applyUiZoom);                  // the page reloads when a file is opened: re-apply
  win.on('moved', applyUiZoom);                                        // dragged to a monitor with a different scaling
  win.on('maximize', applyUiZoom); win.on('unmaximize', applyUiZoom);
  screen.on('display-metrics-changed', applyUiZoom);                   // Windows scaling changed while the app is open
  win.webContents.setVisualZoomLevelLimits(1, 1);                      // no pinch-zoom surprises
  win.loadFile(path.join(__dirname, 'gradesheet.html'));

  // Block navigation / popups; open external links in the default browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', e => e.preventDefault());
}

// Theme: the app tells us its theme (auto/light/dark); we remember it so the splash can match on the next launch.
const THEME_FILE = () => path.join(app.getPath('userData'), 'theme.json');
const THEMES = { auto: 'system', light: 'light', dark: 'dark' };
const COLORS = ['amber', 'blue', 'rose', 'sage'];                      // colour themes: same names as in the app's Settings
function applyTheme(t) { nativeTheme.themeSource = THEMES[t] || 'system'; }
function savedColor() {
  try { const c = JSON.parse(fs.readFileSync(THEME_FILE(), 'utf8')).color; return COLORS.includes(c) ? c : 'amber'; } catch (e) { return 'amber'; }
}
ipcMain.on('gs:theme', (_e, t, c) => {
  if (!THEMES[t]) return;
  applyTheme(t);
  try { fs.writeFileSync(THEME_FILE(), JSON.stringify({ theme: t, color: COLORS.includes(c) ? c : 'amber' })); } catch (e) {}
});

// ---------------------------------------------------------------- updates (electron-updater + GitHub Releases)
// Checks in the background, downloads quietly, then tells the page "ready". The page asks the teacher; "Restart and update"
// runs the installer silently (no installer window) and reopens the app. If the teacher picks "Later", the update is
// installed silently anyway the next time the app is closed. Only active in the installed app, never in `npm start`.
let autoUpdater = null, upd = { state: 'idle' };
// Release notes: the text written on the GitHub release is saved when the update finishes downloading, then shown once as
// "What's new" the first time the new version opens. Kept in userData so it survives the silent restart.
const NOTES_FILE = () => path.join(app.getPath('userData'), 'release-notes.json');
function notesToHtml(n) {
  if (!n) return '';
  if (Array.isArray(n)) return n.map(x => `<h3>Version ${String(x.version || '').replace(/[<>&]/g, '')}</h3>${x.note || ''}`).join('');
  return String(n);
}
function notesSave(version, notes) {
  try { if (notes) fs.writeFileSync(NOTES_FILE(), JSON.stringify({ version, notes, seen: false })); } catch (e) {}
}
function updPush(s) { upd = s; if (win && !win.isDestroyed()) win.webContents.send('gs:upd', upd); }
function updCheck() {
  if (!autoUpdater || upd.state === 'downloading' || upd.state === 'ready') return;
  autoUpdater.checkForUpdates().catch(() => {});                        // errors arrive through the 'error' event
}
function setupUpdater() {
  if (!app.isPackaged) return;
  try { autoUpdater = require('electron-updater').autoUpdater; } catch (e) { return; }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = null;
  autoUpdater.fullChangelog = true;                                     // if versions were skipped, keep the notes of all of them
  autoUpdater.on('checking-for-update', () => updPush({ state: 'checking' }));
  autoUpdater.on('update-available', i => updPush({ state: 'downloading', version: i.version, percent: 0 }));
  autoUpdater.on('download-progress', p => updPush({ state: 'downloading', version: upd.version, percent: Math.round(p.percent) }));
  autoUpdater.on('update-not-available', () => updPush({ state: 'none' }));
  autoUpdater.on('update-downloaded', i => { notesSave(i.version, notesToHtml(i.releaseNotes)); updPush({ state: 'ready', version: i.version }); });
  autoUpdater.on('error', e => { if (upd.state !== 'ready') updPush({ state: 'error', message: String((e && e.message) || e).slice(0, 200) }); });
  updCheck();
  setInterval(updCheck, 4 * 60 * 60 * 1000);                            // and every 4 hours while the app stays open
}
ipcMain.on('gs:ver', e => { e.returnValue = app.getVersion(); });     // app version = "version" in package.json
ipcMain.handle('gs:upd:info', () => ({ current: app.getVersion(), packaged: app.isPackaged, ...upd }));
ipcMain.handle('gs:upd:whatsnew', () => {                                // notes of the version that is running now (null if none)
  try { const j = JSON.parse(fs.readFileSync(NOTES_FILE(), 'utf8')); if (j && j.version === app.getVersion() && j.notes) return j; } catch (e) {}
  return null;
});
ipcMain.handle('gs:upd:seen', () => {
  try { const j = JSON.parse(fs.readFileSync(NOTES_FILE(), 'utf8')); j.seen = true; fs.writeFileSync(NOTES_FILE(), JSON.stringify(j)); } catch (e) {}
  return true;
});
ipcMain.handle('gs:upd:check', () => {
  if (!autoUpdater) return { state: 'unavailable' };
  updCheck(); return upd;
});
ipcMain.handle('gs:upd:install', () => {
  if (!autoUpdater || upd.state !== 'ready') return false;
  setImmediate(() => autoUpdater.quitAndInstall(true, true));           // silent install, then start the app again
  return true;
});

app.whenReady().then(async () => {
  const launchFile = argFile(process.argv);                             // double-clicked a .gradesheet in Explorer
  if (launchFile) rememberFile(path.resolve(launchFile));
  try { applyTheme(JSON.parse(fs.readFileSync(THEME_FILE(), 'utf8')).theme); } catch (e) {}   // before the splash opens
  const splashDone = showSplash();
  createWindow();                                                       // loads hidden while the splash plays
  const mainReady = new Promise(r => win.once('ready-to-show', r));
  await Promise.all([splashDone, mainReady]);
  if (splash && !splash.isDestroyed()) splash.close();
  win.maximize(); win.show();
  setTimeout(setupUpdater, 8000);                                       // let the app finish starting before checking
});
app.on('second-instance', (_e, argv) => {
  if (win && win.isVisible()) { if (win.isMinimized()) win.restore(); win.focus(); }
  const f = argFile(argv);                                              // another .gradesheet was opened while the app is running
  if (f && win && path.resolve(f) !== curFile) { pendingExternal = path.resolve(f); win.webContents.send('gs:f:external', path.basename(f)); }
});
app.on('window-all-closed', () => app.quit());

// ---------------------------------------------------------------- printing
// Inches. 'long' = Philippine long bond (8.5 x 13).
const PAPER = {
  a4:     { width: 8.27, height: 11.69 },
  letter: { width: 8.5,  height: 11 },
  legal:  { width: 8.5,  height: 14 },
  long:   { width: 8.5,  height: 13 },
  a5:     { width: 5.83, height: 8.27 },   // SF9 report card
};

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

// Logos: drop deped-seal.png, deped-wordmark.png and school-logo.png (or .jpg/.svg/.webp) in <app>/assets or <userData>/assets.
// (deped-logo.* is still read as the seal when there is no deped-seal.*)
ipcMain.handle('gs:logo', (_e, which) => {
  const base = ['deped-seal', 'deped-wordmark', 'deped-logo', 'school-logo', 'gcash-qr'].includes(which) ? which : 'school-logo';   // whitelist: only these files are readable
  const mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
  for (const dir of [path.join(app.getPath('userData'), 'assets'), path.join(__dirname, 'assets')])
    for (const ext of Object.keys(mime)) {
      const f = path.join(dir, base + ext);
      try { if (fs.existsSync(f)) return `data:${mime[ext]};base64,` + fs.readFileSync(f).toString('base64'); } catch (e) {}
    }
  return '';
});

// printToPDF options shared by save / preview / live preview.
function pdfOpts(opts) {
  const paper = PAPER[opts.paper] || PAPER.a4;
  const m = Object.assign({ top: 0.6, bottom: 0.6, left: 0.5, right: 0.5 }, opts.margins);
  const pageNumbers = opts.pageNumbers !== false;
  return {
    pageSize: paper,
    landscape: opts.css ? false : !!opts.landscape,   // with css:true the page size/orientation comes from @page
    printBackground: true,
    margins: opts.css ? { marginType: 'default' }     // CSS @page margins win
                      : { marginType: 'custom', top: m.top, bottom: m.bottom, left: m.left, right: m.right },
    displayHeaderFooter: pageNumbers || !!opts.headerHtml || !!opts.footerHtml,
    headerTemplate: opts.headerHtml || '<span></span>',
    footerTemplate: opts.footerHtml || (pageNumbers
      ? '<div style="width:100%;font-size:8px;color:#666;text-align:center;font-family:Arial">Page <span class="pageNumber"></span> of <span class="totalPages"></span></div>'
      : '<span></span>'),
    preferCSSPageSize: !!opts.css,
  };
}

// Live preview: same PDF the Save/Print buttons produce, returned as bytes (no dialog, no file).
ipcMain.handle('gs:pdf', async (_e, { html, opts }) => {
  const tmpHtml = path.join(os.tmpdir(), `gs-prev-${Date.now()}-${Math.random().toString(36).slice(2)}.html`);
  let pw;
  try {
    fs.writeFileSync(tmpHtml, html, 'utf8');
    pw = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true, contextIsolation: true } });
    await pw.loadFile(tmpHtml);
    return await pw.webContents.printToPDF(pdfOpts(opts || {}));
  } catch (err) {
    return { error: String(err && err.message || err) };
  } finally {
    if (pw && !pw.isDestroyed()) pw.destroy();
    fs.unlink(tmpHtml, () => {});
  }
});

ipcMain.handle('gs:printers', () => win.webContents.getPrintersAsync());

ipcMain.handle('gs:print', async (_e, { html, opts }) => {
  opts = opts || {};
  const tmpHtml = path.join(os.tmpdir(), `gs-print-${Date.now()}.html`);
  let pw;
  try {
    fs.writeFileSync(tmpHtml, html, 'utf8');          // avoids data: URL size limits
    pw = new BrowserWindow({
      show: false,
      webPreferences: { javascript: false, sandbox: true, contextIsolation: true },
    });
    await pw.loadFile(tmpHtml);

    const paper = PAPER[opts.paper] || PAPER.a4;

    // Silent/system print dialog path
    if (opts.mode === 'print') {
      const tray = PAPER[opts.tray] || paper;   // saved printer settings; blank = match the document
      return await new Promise(res => pw.webContents.print(
        { silent: !!opts.device, deviceName: opts.device || '', duplexMode: opts.duplexMode || 'simplex',
          printBackground: true, landscape: opts.orient ? opts.orient === 'l' : !!opts.landscape,
          pageSize: { width: Math.round(tray.width * 25400), height: Math.round(tray.height * 25400) }, // microns
          margins: { marginType: 'default' } },
        (ok, reason) => {
          const canceled = !ok && /cancel/i.test(String(reason || ''));   // user closed the OS print dialog
          res({ ok, canceled, error: ok || canceled ? null : (reason || 'Unknown printer error') });
        }));
    }

    const pdf = await pw.webContents.printToPDF(pdfOpts(opts));

    const safe = (opts.fileName || 'gradesheet').replace(/[^\w.\- ]+/g, '_').replace(/\.pdf$/i, '');

    if (opts.mode === 'save') {
      const r = await dialog.showSaveDialog(win, {
        defaultPath: path.join(app.getPath('documents'), safe + '.pdf'),
        filters: [{ name: 'PDF', extensions: ['pdf'] }],
      });
      if (r.canceled || !r.filePath) return { ok: false, canceled: true };
      fs.writeFileSync(r.filePath, pdf);
      shell.showItemInFolder(r.filePath);
      return { ok: true, path: r.filePath };
    }

    // default: preview in a window using Chromium's built-in PDF viewer
    const tmpPdf = path.join(os.tmpdir(), `${safe}-${Date.now()}.pdf`);
    fs.writeFileSync(tmpPdf, pdf);
    const pv = new BrowserWindow({ width: 1000, height: 900, parent: win, title: safe, autoHideMenuBar: true, icon: ICON, show: false });
    pv.maximize(); pv.show();
    pv.loadFile(tmpPdf);
    pv.on('closed', () => fs.unlink(tmpPdf, () => {}));
    return { ok: true, path: tmpPdf };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  } finally {
    if (pw && !pw.isDestroyed()) pw.destroy();
    fs.unlink(tmpHtml, () => {});
  }
});


// ---------------------------------------------------------------- class file (.gradesheet)
// The class lives in one JSON file the teacher can keep anywhere. We remember its path, write it atomically
// (temp file + rename, so a crash can't leave half a file) and keep a daily copy in <userData>/backups.
const FILE_CFG = () => path.join(app.getPath('userData'), 'file.json');
const BACKUP_DIR = () => path.join(app.getPath('userData'), 'backups');
let curFile = null, lastBackupDay = '', pendingExternal = null;
try { curFile = JSON.parse(fs.readFileSync(FILE_CFG(), 'utf8')).file || null; } catch (e) {}

const isGs = p => typeof p === 'string' && /\.gradesheet$/i.test(p);
const argFile = argv => (argv || []).slice(1).find(a => isGs(a) && fs.existsSync(a));
function titleFor() {
  if (win && !win.isDestroyed()) win.setTitle(curFile ? `Adviser’s Desk — ${path.basename(curFile)}` : 'Adviser’s Desk');
}
function rememberFile(p) {
  curFile = p;
  try { fs.writeFileSync(FILE_CFG(), JSON.stringify({ file: p })); } catch (e) {}
  titleFor();
}
const FILTERS = [{ name: 'Adviser’s Desk file', extensions: ['gradesheet'] }];
const writeAtomic = (p, text) => { const tmp = p + '.tmp'; fs.writeFileSync(tmp, text, 'utf8'); fs.renameSync(tmp, p); };

// First write of each day: keep what the file held before, newest 30 copies overall.
// "Day" is the computer's local date. A copy already made today is never overwritten, even after the app is restarted.
function dailyBackup(p) {
  try {
    const now = new Date(), day = new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    const key = day + '|' + p;
    if (lastBackupDay === key || !fs.existsSync(p)) return;
    const old = fs.readFileSync(p, 'utf8');
    if (old.length < 40) return;                                        // an empty "new class" shell isn't worth keeping
    const dir = BACKUP_DIR(); fs.mkdirSync(dir, { recursive: true });
    const base = path.basename(p).replace(/\.gradesheet$/i, '').replace(/[^\w.\- ]+/g, '_');
    // the short tag keeps two class files with the same name (in different folders) from sharing one backup
    const tag = require('crypto').createHash('sha1').update(path.resolve(p).toLowerCase()).digest('hex').slice(0, 6);
    const dest = path.join(dir, `${base}-${day}-${tag}.gradesheet`);
    if (!fs.existsSync(dest)) writeAtomic(dest, old);
    lastBackupDay = key;
    fs.readdirSync(dir).filter(f => /\.gradesheet$/i.test(f))
      .map(f => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t)
      .slice(30).forEach(x => fs.unlink(path.join(dir, x.f), () => {}));
  } catch (e) {}
}
function doSave(text) {
  if (!curFile) return { error: 'No class file is selected.' };
  if (typeof text !== 'string' || !text) return { error: 'Nothing to save.' };
  try { dailyBackup(curFile); writeAtomic(curFile, text); return { ok: true }; }
  catch (err) { return { error: String(err && err.message || err) }; }
}
const looksRight = t => { const o = JSON.parse(t); return !!o && (o.gsNew || (o.students && o.subjects)); };
function adopt(p) {                                                     // validate, remember, then reload the app on it
  try {
    if (!looksRight(fs.readFileSync(p, 'utf8'))) throw new Error('This is not a Adviser’s Desk file.');
  } catch (err) { return { error: 'That file could not be opened: ' + (err && err.message || err) }; }
  rememberFile(p);
  setImmediate(() => { if (win && !win.isDestroyed()) win.webContents.reload(); });
  return { ok: true };
}

// Read the current file (sync: the page needs it before it starts).
ipcMain.on('gs:f:load', e => {
  if (!curFile) { e.returnValue = { path: null }; return; }
  const name = path.basename(curFile);
  try { e.returnValue = { path: curFile, name, text: fs.readFileSync(curFile, 'utf8') }; }
  catch (err) { e.returnValue = { path: curFile, name, missing: err.code === 'ENOENT', error: String(err && err.message || err) }; }
});
ipcMain.handle('gs:f:save', (_e, text) => doSave(text));
ipcMain.on('gs:f:savesync', (e, text) => { e.returnValue = doSave(text); });   // used when the window is closing

ipcMain.handle('gs:f:saveas', async (_e, { text, name }) => {
  const r = await dialog.showSaveDialog(win, {
    title: 'Save class file',
    defaultPath: path.join(curFile ? path.dirname(curFile) : app.getPath('documents'), (name || 'class').replace(/[^\w.\- ]+/g, '_') + '.gradesheet'),
    filters: FILTERS,
  });
  if (r.canceled || !r.filePath) return { canceled: true };
  const p = isGs(r.filePath) ? r.filePath : r.filePath + '.gradesheet';
  try { writeAtomic(p, text); rememberFile(p); return { ok: true, path: p, name: path.basename(p) }; }
  catch (err) { return { error: String(err && err.message || err) }; }
});
ipcMain.handle('gs:f:open', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Open class file', properties: ['openFile'], filters: FILTERS, defaultPath: curFile ? path.dirname(curFile) : app.getPath('documents') });
  if (r.canceled || !r.filePaths[0]) return { canceled: true };
  return adopt(r.filePaths[0]);
});
ipcMain.handle('gs:f:new', async (_e, name) => {
  const r = await dialog.showSaveDialog(win, {
    title: 'Create a new class file',
    defaultPath: path.join(curFile ? path.dirname(curFile) : app.getPath('documents'), (name || 'new-class').replace(/[^\w.\- ]+/g, '_') + '.gradesheet'),
    filters: FILTERS,
  });
  if (r.canceled || !r.filePath) return { canceled: true };
  const p = isGs(r.filePath) ? r.filePath : r.filePath + '.gradesheet';
  try { writeAtomic(p, JSON.stringify({ gsNew: 1 })); } catch (err) { return { error: String(err && err.message || err) }; }
  rememberFile(p);
  setImmediate(() => { if (win && !win.isDestroyed()) win.webContents.reload(); });
  return { ok: true };
});
ipcMain.handle('gs:f:openExternal', () => {                              // only ever the path main itself received
  const p = pendingExternal; pendingExternal = null;
  return p ? adopt(p) : { canceled: true };
});
ipcMain.handle('gs:f:reveal', () => { if (curFile) shell.showItemInFolder(curFile); });
ipcMain.handle('gs:f:backups', () => { const d = BACKUP_DIR(); try { fs.mkdirSync(d, { recursive: true }); } catch (e) {} return shell.openPath(d); });

// Chart export (Tables tab): saves a .pptx / .xlsx / .docx that holds a native, editable chart (built by chartx.js).
ipcMain.handle('gs:chartx', async (_e, spec) => {
  try {
    const base = String(spec && spec.title || 'Chart').replace(/[^\w.\- ]+/g, '_').trim().slice(0, 80) || 'Chart';
    const r = await dialog.showSaveDialog(win, {
      title: 'Export chart', defaultPath: path.join(app.getPath('documents'), base + '.pptx'),
      filters: [{ name: 'PowerPoint', extensions: ['pptx'] }, { name: 'Excel', extensions: ['xlsx'] }, { name: 'Word', extensions: ['docx'] }],
    });
    if (r.canceled || !r.filePath) return { canceled: true };
    let f = r.filePath; const ext = path.extname(f).toLowerCase().slice(1), kind = ['pptx', 'xlsx', 'docx'].includes(ext) ? ext : 'pptx';
    if (kind !== ext) f += '.pptx';
    fs.writeFileSync(f, require('./chartx').build(kind, spec));
    return { ok: true, path: f, name: path.basename(f) };
  } catch (err) { return { error: String(err && err.message || err) }; }
});

// Clipboard (Tables tab): { html, text } for a table, { png } (data URL) for a chart picture.
ipcMain.handle('gs:clip', (_e, o) => {
  try {
    const d = {};
    if (o && o.html) d.html = String(o.html);
    if (o && o.text) d.text = String(o.text);
    if (o && o.png) { const im = nativeImage.createFromDataURL(String(o.png)); if (!im.isEmpty()) d.image = im; }
    if (!d.html && !d.text && !d.image) return { error: 'Nothing to copy.' };
    clipboard.write(d);
    return { ok: true };
  } catch (err) { return { error: String(err && err.message || err) }; }
});
