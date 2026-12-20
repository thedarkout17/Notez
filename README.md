# Notez

A simple, dark-themed notes app for Windows.

- **Sidebar** lists every note, newest first, with a preview and date. Search filters it as you type.
- **Text notes** or **checklists**: switch any note between the two with the toggle at the top. Text lines become checklist items and back.
- **Checklists** show progress, can be reordered by dragging the handle, and behave like a real list editor (Enter splits an item, Backspace at the start merges it into the one above).
- Notes save automatically to `%APPDATA%\Notez\notes.json`.

## Get the app

**Download a build:** open the repo's **Actions** tab → latest *Build Windows app* run → download **Notez-windows**. Inside are:
- `Notez Setup 1.0.0.exe` – installer (adds a Start menu shortcut)
- `Notez 1.0.0.exe` – portable, runs without installing

Windows SmartScreen may warn because the app isn't code-signed: click **More info → Run anyway**.

**Run from source** (needs [Node.js](https://nodejs.org) 18+):

```
npm install
npm start
```

**Build the .exe yourself:**

```
npm run dist
```

The installer and portable .exe land in `dist/`.

## Shortcuts

| Keys | Action |
| --- | --- |
| Ctrl+N | New note |
| Ctrl+Shift+N | New checklist |
| Ctrl+L | Switch note between text and checklist |
| Ctrl+F | Search notes |
| Enter (in checklist) | New item / split item |
| Ctrl+Enter (in checklist) | Tick or untick the item |
| Backspace at start of item | Merge into the item above |
| ↑ / ↓ | Move between checklist items |
