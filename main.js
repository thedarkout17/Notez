const { app, BrowserWindow, ipcMain, Menu } = require('electron');
const path = require('path');
const fs = require('fs');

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
      nodeIntegration: false
    }
  });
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

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
