# Notez

A simple, dark-themed notes app for Windows.

- **Sidebar** lists every note, newest first, with a preview and date. Notes with checklists show how many items are done. Search filters the list as you type.
- **Formatting** to section up a note: **Title**, **Heading** and **Subheading** text styles, plus bold, italic, underline, strikethrough, bulleted and numbered lists, and dividers.
- **Checklists** can go anywhere in a note, next to normal text and headings. Click a box (or press Ctrl+Enter) to tick an item. Press Tab on a new line to write a note under an item instead of adding another box. To reorder, press and hold an item and drag it, or drag the dotted handle that appears to its left. Notes under an item move with it; Esc cancels a drag.
- **Sections**: every Title, Heading and Subheading in the open note is listed under it in the sidebar. Click one to jump there; the section you're reading is highlighted as you scroll.
- **Move sections**: drag a heading by its dotted handle (or press and hold it) to move it together with everything under it, up to the next heading of the same or higher level. You can also drag headings in the sidebar's section list. Esc cancels a drag.
- **Links**: click **Link**, press Ctrl+K or type `[[`, then pick a note, a section (`#`) in this note or another one, or type a new name to create a note. Clicking a link opens the note or jumps to the section, and **← Back** returns you to where you were. Links to a section keep working if you rename the heading or change its level.
- **Spellcheck**: misspelled words are underlined. Right-click one for suggestions, or to add it to your dictionary. The English (US) dictionary ships with the app, so it works offline.
- Notes save automatically. Notes from earlier versions convert over automatically.

## Get the app

**Download a build:** open the repo's **Actions** tab → latest *Build Windows app* run → download **Notez-windows**. Inside are:
- `Notez Setup 1.3.1.exe` – installer (adds a Start menu shortcut)
- `Notez 1.3.1.exe` – portable, runs without installing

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
| `[[` (anywhere) | Link to a note or section |

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| Ctrl+N | New note |
| Ctrl+F | Search notes |
| Ctrl+K | Link to a note or section |
| Ctrl+Alt+1 / 2 / 3 / 0 | Title / Heading / Subheading / Body text |
| Ctrl+Z | Undo, including links, checklists, ticks, headings and drags |
| Ctrl+Y or Ctrl+Shift+Z | Redo |
| Ctrl+B / I / U | Bold / italic / underline |
| Ctrl+Shift+8 / 7 / 9 | Bulleted / numbered list / checklist |
| Ctrl+Enter | Tick or untick a checklist item |
| Tab (in a checklist) | Turn the line into text under the item above, with no checkbox. Shift+Tab, or Enter on the empty line, brings the checkbox back |
| Tab / Shift+Tab (other lists) | Indent / outdent a list item |
| Alt+← | Back to the previous note after following a link |

## How your notes are stored

All notes live in one file: `%APPDATA%\Notez\notes.json` (paste that into File Explorer's address bar to open the folder). It's saved a moment after you stop typing and again when you close the app, and it's written to a temporary file first so a crash can't corrupt it.

The file is a JSON list with one entry per note:

```json
{
  "id": "mxwd9pbaodm5i",
  "title": "Garden plan",
  "content": "<p>Notes for spring.</p><h1 data-id=\"h…\">Vegetables</h1><ul class=\"checklist\"><li class=\"checked\">Buy seeds</li></ul>",
  "created": 1797802682973,
  "updated": 1797802695551
}
```

- `content` is the note's text as HTML. Headings are `h1` (Title), `h2` (Heading) and `h3` (Subheading). Checklists are `<ul class="checklist">`, where ticked items have `class="checked"` and notes under an item have `class="note"`. Links to other notes are `<a class="note-link" data-note="…">`, with `data-section` added for links to a heading.
- `created` and `updated` are timestamps in milliseconds since 1970.

To back up your notes or move them somewhere else, copy that file. Any tool that reads JSON and HTML can pull the text out.

