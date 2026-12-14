// preload.js — the only bridge between gradesheet.html and the OS.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('gsPrint', {
  // html: full printable document string (<!doctype html>...)
  // opts: { mode:'preview'|'save'|'print', fileName, paper:'a4'|'letter'|'legal'|'long',
  //         landscape, margins:{top,bottom,left,right} (inches),
  //         pageNumbers:true, headerHtml:'', footerHtml:'' }
  run: (html, opts = {}) => ipcRenderer.invoke('gs:print', { html, opts }),
  pdf: (html, opts = {}) => ipcRenderer.invoke('gs:pdf', { html, opts }),   // live preview bytes
  printers: () => ipcRenderer.invoke('gs:printers'),
  logo: (which) => ipcRenderer.invoke('gs:logo', which),
  theme: (t, c) => ipcRenderer.send('gs:theme', t, c),      // t: 'auto' | 'light' | 'dark', c: 'amber' | 'blue' | 'rose' | 'sage' -> splash follows both next launch
});

// The class file (.gradesheet): the page reads it synchronously at start-up, then saves through here.
contextBridge.exposeInMainWorld('gsFile', {
  loadSync: () => ipcRenderer.sendSync('gs:f:load'),                  // { path, name, text } | { path:null } | { path, missing, error }
  save: (text) => ipcRenderer.invoke('gs:f:save', text),              // -> { ok } | { error }
  saveSync: (text) => ipcRenderer.sendSync('gs:f:savesync', text),    // for the moment the window closes
  saveAs: (text, name) => ipcRenderer.invoke('gs:f:saveas', { text, name }),
  open: () => ipcRenderer.invoke('gs:f:open'),                        // success reloads the app on the new file
  create: (name) => ipcRenderer.invoke('gs:f:new', name),
  openExternal: () => ipcRenderer.invoke('gs:f:openExternal'),
  onExternal: (cb) => ipcRenderer.on('gs:f:external', (_e, name) => cb(name)),
  reveal: () => ipcRenderer.invoke('gs:f:reveal'),
  backups: () => ipcRenderer.invoke('gs:f:backups'),
});

// Clipboard for the Tables tab: formatted table (html + text) or a picture (png data URL).
contextBridge.exposeInMainWorld('gsClip', { write: (o) => ipcRenderer.invoke('gs:clip', o) });

// Tables tab: save a chart as a .pptx / .xlsx / .docx with a native chart (opens a Save dialog).
contextBridge.exposeInMainWorld('gsChart', { export: (spec) => ipcRenderer.invoke('gs:chartx', spec) });

// Updates: the installed app checks GitHub in the background; the page shows "update ready" and asks to restart.
contextBridge.exposeInMainWorld('gsUpdate', {
  info: () => ipcRenderer.invoke('gs:upd:info'),                     // { current:'1.1.0', packaged, state, version?, percent? }
  check: () => ipcRenderer.invoke('gs:upd:check'),
  install: () => ipcRenderer.invoke('gs:upd:install'),               // silent install + restart (only when state is 'ready')
  onStatus: (cb) => ipcRenderer.on('gs:upd', (_e, s) => cb(s)),
  whatsNew: () => ipcRenderer.invoke('gs:upd:whatsnew'),             // { version, notes (HTML), seen } for the running version, or null
  notesSeen: () => ipcRenderer.invoke('gs:upd:seen'),
});

contextBridge.exposeInMainWorld('gsEnv', { isElectron: true, version: ipcRenderer.sendSync('gs:ver') });
