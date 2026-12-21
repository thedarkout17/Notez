# Notez

A simple, dark-themed notes app for Windows.

- **Sidebar** lists every note, newest first, with a preview and date. Notes with checklists show how many items are done. Search filters the list as you type.
- **Formatting** to section up a note: **Title**, **Heading** and **Subheading** text styles, plus bold, italic, underline, strikethrough, bulleted and numbered lists, and dividers.
- **Checklists** can go anywhere in a note, next to normal text and headings. Click a box (or press Ctrl+Enter) to tick an item. Press Tab on a new line to write a note under an item instead of adding another box. To reorder, press and hold an item and drag it, or drag the dotted handle that appears to its left. Notes under an item move with it; Esc cancels a drag.
- **Links to other notes**: click **Link note**, press Ctrl+K or type `[[`, then pick a note or type a new name to create one. Clicking a link opens that note, and **← Back** returns you to where you were.
- Notes save automatically to `%APPDATA%\Notez\notes.json`. Notes from the first version convert over automatically.

## Get the app

**Download a build:** open the repo's **Actions** tab → latest *Build Windows app* run → download **Notez-windows**. Inside are:
- `Notez Setup 1.2.0.exe` – installer (adds a Start menu shortcut)
- `Notez 1.2.0.exe` – portable, runs without installing

Windows SmartScreen may warn because the app isn't code-signed: click **More info → Run anyway**.

**Run from source** (needs [Node.js](https://nodejs.org) 18+):

```
npm install
npm start
```

**Build the .exe yourself:** `npm run dist`. The installer and portable .exe land in `dist/`.

## Typing shortcuts

Type these at the start of an empty line, then press Space:

| Type | You get |
| --- | --- |
| `#` | Title |
| `##` | Heading |
| `###` | Subheading |
| `-` or `*` | Bulleted list |
| `1.` | Numbered list |
| `[]` | Checklist |
| `---` | Divider |
| `[[` (anywhere) | Link to a note |

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| Ctrl+N | New note |
| Ctrl+F | Search notes |
| Ctrl+K | Link to a note |
| Ctrl+Alt+1 / 2 / 3 / 0 | Title / Heading / Subheading / Body text |
| Ctrl+B / I / U | Bold / italic / underline |
| Ctrl+Shift+8 / 7 / 9 | Bulleted / numbered list / checklist |
| Ctrl+Enter | Tick or untick a checklist item |
| Tab (in a checklist) | Turn the line into text under the item above, with no checkbox. Shift+Tab, or Enter on the empty line, brings the checkbox back |
| Tab / Shift+Tab (other lists) | Indent / outdent a list item |
| Alt+← | Back to the previous note after following a link |
