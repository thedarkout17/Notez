const { app, BrowserWindow, ipcMain, Menu, session } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');

const dataFile = () => path.join(app.getPath('userData'), 'notes.json');

function loadNotes() {
  try {
    return JSON.parse(fs.readFileSync(dataFile(), 'utf8'));
  } catch {
    return [];
  }
}

function saveNotes(notes) {
  // Write to a temp file first so a crash mid-write never corrupts your notes.
  const tmp = dataFile() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(notes, null, 2), 'utf8');
  fs.renameSync(tmp, dataFile());
}

// ---------- Spellcheck (works offline) ----------
// On Windows, Electron's spellchecker normally downloads its dictionary from Google the first
// time it runs. Notez ships the English (US) dictionary itself and serves it to the spellchecker
// from a tiny server that only this computer can reach, so spelling works with no internet.
const dictDir = app.isPackaged
  ? path.join(process.resourcesPath, 'dictionaries')
  : path.join(__dirname, 'dictionaries');

function startDictionaryServer() {
  return new Promise((resolve) => {
    let files = [];
    try { files = fs.readdirSync(dictDir); } catch {}
    const server = http.createServer((req, res) => {
      const want = decodeURIComponent(path.basename(req.url.split('?')[0])).toLowerCase();
      const file = files.find((f) => f.toLowerCase() === want);
      if (!file) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      fs.createReadStream(path.join(dictDir, file)).pipe(res);
    });
    server.on('error', () => resolve(null));
    server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}/`));
  });
}

// Right-click menu: spelling suggestions first, then the usual edit commands.
function contextMenu(win, params) {
  const items = [];
  if (params.misspelledWord) {
    const suggestions = params.dictionarySuggestions.slice(0, 6);
    if (suggestions.length) {
      suggestions.forEach((s) => items.push({ label: s, click: () => win.webContents.replaceMisspelling(s) }));
    } else {
      items.push({ label: 'No spelling suggestions', enabled: false });
    }
    items.push({ type: 'separator' });
    items.push({
      label: `Add “${params.misspelledWord}” to dictionary`,
      click: () => win.webContents.session.addWordToSpellCheckerDictionary(params.misspelledWord)
    });
    items.push({ type: 'separator' });
  }
  if (params.isEditable) {
    items.push(
      // Notez keeps its own undo history (it covers links, checklists and drags), so these
      // ask the page to undo rather than using the browser's built-in undo.
      { label: 'Undo', accelerator: 'CmdOrCtrl+Z', click: () => win.webContents.send('menu', 'undo') },
      { label: 'Redo', accelerator: 'CmdOrCtrl+Y', click: () => win.webContents.send('menu', 'redo') },
      { type: 'separator' },
      { role: 'cut', enabled: params.editFlags.canCut },
      { role: 'copy', enabled: params.editFlags.canCopy },
      { role: 'paste', enabled: params.editFlags.canPaste },
      { type: 'separator' },
      { role: 'selectAll' }
    );
  } else if (params.selectionText) {
    items.push({ role: 'copy' });
  }
  if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1100,
    height: 720,
    minWidth: 640,
    minHeight: 420,
    backgroundColor: '#1f1e1d',
    title: 'Notez',
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#1a1918',
      symbolColor: '#e8e6e3',
      height: 36
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: true
    }
  });
  win.webContents.on('context-menu', (_e, params) => contextMenu(win, params));
  // Stay on the app page: never navigate away or open pop-up windows.
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
}

ipcMain.handle('notes:load', () => loadNotes());
ipcMain.handle('notes:save', (_e, notes) => {
  saveNotes(notes);
  return true;
});

// Used when the window closes, so the last keystrokes are written before quitting.
ipcMain.on('notes:saveSync', (e, notes) => {
  try { saveNotes(notes); e.returnValue = true; } catch { e.returnValue = false; }
});

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  const dictUrl = await startDictionaryServer();
  if (dictUrl) session.defaultSession.setSpellCheckerDictionaryDownloadURL(dictUrl);
  session.defaultSession.setSpellCheckerLanguages(['en-US']);
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
