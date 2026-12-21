// Notez — renderer
// Note shape: { id, title, content (HTML), created, updated }
// Content can hold headings (h1 Title, h2 Heading, h3 Subheading), lists, checklists
// (<ul class="checklist"><li class="checked">, plus <li class="note"> for a line of text under an item), dividers and links to other notes
// (<a class="note-link" data-note="ID" contenteditable="false">Title</a>), or to a heading
// (data-section="HEADING-ID"). Headings carry data-id so links to them survive edits.

(() => {
  const $ = (id) => document.getElementById(id);
  const el = {
    search: $('search'), newNote: $('newNote'), list: $('noteList'), count: $('count'),
    empty: $('empty'), emptyNew: $('emptyNew'), note: $('note'),
    toolbar: $('toolbar'), blockBtn: $('blockBtn'), blockLabel: $('blockLabel'), blockMenu: $('blockMenu'),
    del: $('deleteNote'), back: $('back'), backLabel: $('backLabel'),
    scroller: $('scroller'), title: $('title'), meta: $('meta'), content: $('content'),
    confirm: $('confirm'), cancelDel: $('cancelDel'), okDel: $('okDel'),
    picker: $('picker'), pickQ: $('pickQ'), pickList: $('pickList')
  };

  // Storage: the Electron app saves to a JSON file; in a plain browser fall back to localStorage.
  const store = window.notesApi || {
    load: async () => { try { return JSON.parse(localStorage.getItem('notez') || '[]'); } catch { return []; } },
    save: async (n) => { try { localStorage.setItem('notez', JSON.stringify(n)); } catch {} }
  };

  let notes = [];
  let currentId = null;
  let query = '';
  let saveTimer = null;
  let listTimer = null;
  let loaded = false;
  let side = null; // sidebar section drag: { row, startY, active, anchorId }
  const history = []; // { id, top } of places left by following a link, for Back

  document.execCommand('defaultParagraphSeparator', false, 'p');

  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const byId = (id) => notes.find((n) => n.id === id);
  const current = () => byId(currentId);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const titleOf = (n) => (n && n.title.trim()) || 'Untitled';

  function fmtDate(ts) {
    const d = new Date(ts), now = new Date();
    if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return 'Yesterday';
    return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
  }

  // Parse stored HTML without running anything (template content is inert).
  const tpl = document.createElement('template');
  function summary(n) {
    tpl.innerHTML = n.content || '';
    const f = tpl.content;
    f.querySelectorAll('a.note-link').forEach((a) => { a.textContent = titleOf(byId(a.dataset.note)); });
    const items = f.querySelectorAll('ul.checklist > li:not(.note)');
    const done = f.querySelectorAll('ul.checklist > li.checked:not(.note)').length;
    const blocks = [...f.querySelectorAll('p, h1, h2, h3, li')].map((b) => b.textContent.trim()).filter(Boolean);
    return { text: blocks.join(' '), first: blocks[0] || '', total: items.length, done };
  }

  // ---------- Headings (sections) ----------
  const HEADS = 'h1, h2, h3';

  // Give every heading a stable id; a heading split with Enter gets a fresh one.
  function ensureHeadingIds(root) {
    const seen = new Set();
    let changed = false;
    root.querySelectorAll(HEADS).forEach((h) => {
      if (!h.dataset.id || seen.has(h.dataset.id)) { h.dataset.id = 'h' + uid(); changed = true; }
      seen.add(h.dataset.id);
    });
    return changed;
  }

  // Headings of a note: from the live editor for the open note, else from its saved HTML.
  function sectionsOf(n) {
    let root;
    if (n.id === currentId && !el.note.hidden) root = el.content;
    else { tpl.innerHTML = n.content || ''; root = tpl.content; }
    return [...root.querySelectorAll(HEADS)]
      .map((h) => ({ id: h.dataset.id, level: +h.tagName[1], text: h.textContent.trim() }))
      .filter((h) => h.id);
  }

  // ---------- Saving ----------
  function serialize() {
    const clone = el.content.cloneNode(true);
    // Drop inline styles and stray spans/fonts the browser sometimes adds while editing.
    clone.querySelectorAll('[style]').forEach((x) => x.removeAttribute('style'));
    clone.querySelectorAll('a.note-link').forEach((a) => { a.removeAttribute('title'); a.classList.remove('broken'); });
    clone.querySelectorAll('.flash, .drag, .drag-lead, .drag-hidden').forEach((x) => x.classList.remove('flash', 'drag', 'drag-lead', 'drag-hidden'));
    clone.querySelectorAll('[data-more]').forEach((x) => delete x.dataset.more);
    clone.querySelectorAll('[class=""]').forEach((x) => x.removeAttribute('class'));
    clone.querySelectorAll('span:not([class]), font').forEach((x) => x.replaceWith(...x.childNodes));
    const html = clone.innerHTML.trim();
    return /^(<p>(<br>)?<\/p>)?$/.test(html) ? '' : html;
  }

  function scheduleSave() {
    clearTimeout(saveTimer);
    if (loaded) saveTimer = setTimeout(() => store.save(notes), 300);
  }
  window.addEventListener('beforeunload', () => {
    clearTimeout(saveTimer);
    if (loaded) (store.saveSync || store.save)(notes);
  });

  function touch() {
    const n = current();
    if (!n) return;
    n.updated = Date.now();
    scheduleSave();
    clearTimeout(listTimer);
    listTimer = setTimeout(() => { renderList(); trackSection(); }, 150);
    el.meta.textContent = 'Edited ' + fmtDate(n.updated);
  }

  function onContentChange() {
    ensureHeadingIds(el.content);
    current().content = serialize();
    updateBlank();
    touch();
  }

  // ---------- Sidebar ----------
  function renderList() {
    if (side && side.active) return;
    const q = query.trim().toLowerCase();
    const rows = notes
      .map((n) => ({ n, s: summary(n) }))
      .filter(({ n, s }) => !q || (n.title + ' ' + s.text).toLowerCase().includes(q))
      .sort((a, b) => b.n.updated - a.n.updated);

    el.list.innerHTML = rows.length
      ? rows.map(({ n, s }) => `
        <li class="row ${n.id === currentId ? 'active' : ''}" data-id="${n.id}">
          <div class="t"><span>${esc(titleOf(n))}</span>${s.total ? `<em>${s.done}/${s.total}</em>` : ''}</div>
          <div class="p">${esc(s.first || 'No additional text')}</div>
          <div class="d">${fmtDate(n.updated)}</div>
        </li>${n.id === currentId ? sectionRows(n) : ''}`).join('')
      : `<li class="none">${notes.length ? 'No matching notes' : 'No notes yet'}</li>`;

    el.count.textContent = notes.length === 1 ? '1 note' : `${notes.length} notes`;
  }

  // The open note's headings, listed under it in the sidebar.
  function sectionRows(n) {
    const secs = sectionsOf(n).filter((h) => h.text);
    if (!secs.length) return '';
    return '<li class="sections"><ul>' + secs.map((h) =>
      `<li data-sec="${h.id}" class="lvl${h.level}${h.id === curSection ? ' cur' : ''}" title="${esc(h.text)}">${esc(h.text)}</li>`).join('') + '</ul></li>';
  }

  let curSection = null;
  // Highlight the section being read as the note scrolls.
  function trackSection() {
    const top = el.scroller.getBoundingClientRect().top + 90;
    let cur = null;
    for (const h of el.content.querySelectorAll(HEADS)) {
      if (h.getBoundingClientRect().top <= top) cur = h.dataset.id; else break;
    }
    if (cur === curSection) return;
    curSection = cur;
    el.list.querySelectorAll('[data-sec]').forEach((x) => x.classList.toggle('cur', x.dataset.sec === cur));
  }
  el.scroller.addEventListener('scroll', trackSection, { passive: true });

  function scrollToSection(sec) {
    const h = sec && [...el.content.querySelectorAll(HEADS)].find((x) => x.dataset.id === sec);
    if (!h) return false;
    el.scroller.scrollTo({ top: el.scroller.scrollTop + h.getBoundingClientRect().top - el.scroller.getBoundingClientRect().top - 24 });
    h.classList.remove('flash'); void h.offsetWidth; h.classList.add('flash');
    setTimeout(() => h.classList.remove('flash'), 1300);
    // Put the caret at the end of the heading so typing continues there.
    el.content.focus({ preventScroll: true });
    placeCaret(h);
    trackSection();
    return true;
  }

  el.list.addEventListener('click', (e) => {
    const sec = e.target.closest('[data-sec]');
    if (sec) { scrollToSection(sec.dataset.sec); return; }
    const li = e.target.closest('li[data-id]');
    if (li && li.dataset.id !== currentId) { history.length = 0; open(li.dataset.id); }
  });
  el.search.addEventListener('input', () => { query = el.search.value; renderList(); });

  // ---------- Opening notes ----------
  // Bring each link's text up to date with the note title / heading it points to.
  // A link to a heading that changed level (and so lost its id) is matched again by its text.
  function refreshLinks() {
    let rebound = false;
    el.content.querySelectorAll('a.note-link').forEach((a) => {
      const target = byId(a.dataset.note);
      a.setAttribute('contenteditable', 'false');
      if (!target) {
        a.textContent = 'Deleted note'; a.classList.add('broken'); a.title = 'This note was deleted';
        return;
      }
      const same = target.id === currentId;
      if (!a.dataset.section) {
        a.textContent = titleOf(target); a.classList.remove('broken');
        a.title = 'Open “' + titleOf(target) + '”';
        return;
      }
      const secs = sectionsOf(target);
      let h = secs.find((x) => x.id === a.dataset.section);
      if (!h && a.dataset.label) {
        h = secs.find((x) => x.text === a.dataset.label);
        if (h) { a.dataset.section = h.id; rebound = true; }
      }
      const label = h ? h.text : (a.dataset.label || 'Missing section');
      if (h && a.dataset.label !== h.text) { a.dataset.label = h.text; rebound = true; }
      a.textContent = same ? label : titleOf(target) + ' › ' + label;
      a.classList.toggle('broken', !h);
      a.title = h ? 'Go to “' + label + '”' : 'This section was removed';
    });
    return rebound;
  }

  function updateBack() {
    const last = history[history.length - 1];
    const prev = last && byId(last.id);
    el.back.hidden = !prev;
    if (prev) el.backLabel.textContent = last.id === currentId ? 'Back' : titleOf(prev);
  }

  function open(id) {
    currentId = id;
    lastKind = null;
    const n = current();
    renderList();
    updateBack();
    if (!n) { el.note.hidden = true; el.empty.hidden = false; return; }
    el.empty.hidden = true;
    el.note.hidden = false;
    el.title.value = n.title;
    el.content.innerHTML = n.content || '<p><br></p>';
    curSection = null;
    // Older notes may have headings without ids, or links whose heading moved: save the fix quietly.
    const fixed = ensureHeadingIds(el.content) | refreshLinks();
    if (fixed) { n.content = serialize(); scheduleSave(); }
    updateBlank();
    el.meta.textContent = 'Edited ' + fmtDate(n.updated);
    el.scroller.scrollTop = 0;
    updateToolbar();
  }

  function followLink(id, section) {
    const target = byId(id);
    if (!target) return;
    if (id === currentId && !section) return;
    history.push({ id: currentId, top: el.scroller.scrollTop });
    if (id !== currentId) open(id);
    else updateBack();
    if (section) scrollToSection(section);
    renderList();
  }

  el.back.addEventListener('click', goBack);
  function goBack() {
    while (history.length) {
      const h = history.pop();
      if (!byId(h.id)) continue;
      if (h.id !== currentId) open(h.id);
      el.scroller.scrollTop = h.top;
      updateBack();
      trackSection();
      return;
    }
    updateBack();
  }

  function createNote(title = '') {
    const now = Date.now();
    const n = { id: uid(), title, content: '', created: now, updated: now };
    notes.push(n);
    scheduleSave();
    return n;
  }

  function newNote() {
    const n = createNote();
    query = ''; el.search.value = '';
    history.length = 0;
    open(n.id);
    el.title.focus();
  }
  el.newNote.addEventListener('click', newNote);
  el.emptyNew.addEventListener('click', newNote);

  el.title.addEventListener('input', () => { current().title = el.title.value; touch(); });
  el.title.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      el.content.focus();
      placeCaret(el.content.firstChild || el.content, true);
    }
  });

  // ---------- Undo / redo ----------
  // The browser's own undo misses the app's own changes (links, checklists, ticks, headings
  // from shortcuts, drags), so Notez keeps its own history per note: a snapshot of the note
  // and the caret before each change. Typing is grouped into words; every other change is
  // one step. Ctrl+Z undoes, Ctrl+Y or Ctrl+Shift+Z redoes.
  const histories = new Map(); // note id -> { undo: [], redo: [] }
  const MAX_STEPS = 300;
  let applying = false;
  let opOpen = false;          // one step per user action, however many edits it makes
  let lastKind = null, lastTime = 0, lastData = '';

  function hist() {
    if (!histories.has(currentId)) histories.set(currentId, { undo: [], redo: [] });
    return histories.get(currentId);
  }

  function pathOf(node) {
    const p = [];
    while (node && node !== el.content) {
      const parent = node.parentNode;
      if (!parent) return null;
      p.unshift([...parent.childNodes].indexOf(node));
      node = parent;
    }
    return node ? p : null;
  }
  function nodeAt(p) {
    let n = el.content;
    for (const i of p) { n = n && n.childNodes[i]; }
    return n || null;
  }
  function snapshot() {
    let sel = null;
    const s = selectionInEditor();
    if (s) {
      const r = s.getRangeAt(0);
      sel = { s: pathOf(r.startContainer), so: r.startOffset, e: pathOf(r.endContainer), eo: r.endOffset };
    }
    return { html: el.content.innerHTML, sel };
  }

  // Record the state before a change. kind: 'type' | 'delete' (grouped) or 'cmd' (always its own step).
  function checkpoint(kind = 'cmd', data = '') {
    if (applying || !current() || el.note.hidden) return;
    const now = Date.now();
    if (kind === 'cmd') {
      if (opOpen) return;
      opOpen = true;
      setTimeout(() => { opOpen = false; });
    } else {
      const sameRun = lastKind === kind && now - lastTime < 1200 && !(kind === 'type' && /\s/.test(lastData) && !/\s/.test(data));
      lastTime = now; lastData = data;
      if (sameRun) return;
    }
    lastKind = kind;
    if (kind === 'cmd') lastTime = now;
    const h = hist();
    const snap = snapshot();
    if (h.undo.length && h.undo[h.undo.length - 1].html === snap.html) { h.redo.length = 0; return; }
    h.undo.push(snap);
    if (h.undo.length > MAX_STEPS) h.undo.shift();
    h.redo.length = 0;
  }

  function applyState(st) {
    applying = true;
    el.content.innerHTML = st.html;
    applying = false;
    let placed = false;
    if (st.sel && st.sel.s && st.sel.e) {
      try {
        const r = document.createRange();
        r.setStart(nodeAt(st.sel.s), st.sel.so);
        r.setEnd(nodeAt(st.sel.e), st.sel.eo);
        el.content.focus({ preventScroll: true });
        const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
        placed = true;
      } catch {}
    }
    if (!placed) { el.content.focus({ preventScroll: true }); placeCaret(el.content.lastChild || el.content); }
    const s2 = getSelection();
    if (s2.rangeCount) {
      const n = s2.anchorNode.nodeType === 3 ? s2.anchorNode.parentNode : s2.anchorNode;
      n && n.scrollIntoView && n.scrollIntoView({ block: 'nearest' });
    }
    lastKind = null;
    ensureHeadingIds(el.content);
    refreshLinks();
    current().content = serialize();
    updateBlank();
    touch();
    renderList();
    updateToolbar();
  }

  function undo() { step('undo', 'redo'); }
  function redo() { step('redo', 'undo'); }
  function step(from, to) {
    if (!current() || el.note.hidden) return;
    const h = hist();
    const now = snapshot();
    // Skip steps that changed nothing.
    while (h[from].length && h[from][h[from].length - 1].html === now.html) h[from].pop();
    if (!h[from].length) return;
    h[to].push(now);
    applyState(h[from].pop());
  }

  // Native edits announce themselves here, before they happen.
  el.content.addEventListener('beforeinput', (e) => {
    const t = e.inputType;
    if (t === 'historyUndo') { e.preventDefault(); undo(); return; }
    if (t === 'historyRedo') { e.preventDefault(); redo(); return; }
    if (t === 'insertText' || t === 'insertReplacementText' || t === 'insertCompositionText') checkpoint('type', e.data || '');
    else if (t.startsWith('delete') && t !== 'deleteByDrag' && t !== 'deleteByCut') checkpoint('delete');
    else checkpoint('cmd');
  });

  // The right-click menu's Undo / Redo (sent from the main process).
  if (window.notesApi && window.notesApi.onMenu) {
    window.notesApi.onMenu((cmd) => { if (cmd === 'undo') undo(); else if (cmd === 'redo') redo(); });
  }

  // ---------- Editor helpers ----------
  function updateBlank() {
    const t = el.content.textContent.trim();
    const blank = !t && !el.content.querySelector('li, hr, a, h1, h2, h3');
    el.content.classList.toggle('blank', blank);
  }

  function placeCaret(node, atStart = false) {
    const r = document.createRange();
    r.selectNodeContents(node);
    r.collapse(atStart);
    const s = getSelection();
    s.removeAllRanges(); s.addRange(r);
  }

  function selectionInEditor() {
    const s = getSelection();
    return s.rangeCount && el.content.contains(s.anchorNode) ? s : null;
  }

  // The block (p / heading / li) the caret is in.
  function currentBlock() {
    const s = selectionInEditor();
    if (!s) return null;
    let node = s.anchorNode.nodeType === 3 ? s.anchorNode.parentNode : s.anchorNode;
    while (node && node !== el.content) {
      if (/^(P|H1|H2|H3|LI|DIV)$/.test(node.tagName)) return node;
      node = node.parentNode;
    }
    return null;
  }

  function exec(cmd, val = null) {
    checkpoint('cmd');
    el.content.focus();
    document.execCommand(cmd, false, val);
    normalize();
  }

  // Chrome sometimes puts lists inside <p>. Lift them out, keeping the caret where it was.
  function normalize() {
    const bad = el.content.querySelectorAll('p > ul, p > ol, p > h1, p > h2, p > h3, p > p');
    if (!bad.length) return;
    const s = getSelection();
    const r = s.rangeCount ? s.getRangeAt(0) : null;
    const keep = r && [r.startContainer, r.startOffset, r.endContainer, r.endOffset];
    new Set([...bad].map((x) => x.parentNode)).forEach((para) => {
      if (!para.isConnected) return;
      [...para.childNodes].forEach((c) => { if (c.nodeName === 'BR' && para.childNodes.length > 1) c.remove(); });
      para.replaceWith(...para.childNodes);
    });
    if (keep) {
      try { const nr = document.createRange(); nr.setStart(keep[0], keep[1]); nr.setEnd(keep[2], keep[3]); s.removeAllRanges(); s.addRange(nr); } catch {}
    }
  }

  function setBlock(tag) {
    checkpoint('cmd');
    const b = currentBlock();
    // A heading inside a list item: lift it out of the list first.
    if (b && b.tagName === 'LI' && tag !== 'p') exec(b.parentNode.tagName === 'OL' ? 'insertOrderedList' : 'insertUnorderedList');
    exec('formatBlock', '<' + tag + '>');
    onContentChange();
    updateToolbar();
  }

  function listOf(node) {
    while (node && node !== el.content) {
      if (node.tagName === 'UL' || node.tagName === 'OL') return node;
      node = node.parentNode;
    }
    return null;
  }

  function toggleChecklist() {
    checkpoint('cmd');
    const b = currentBlock();
    const list = listOf(b);
    if (list && list.tagName === 'UL' && list.classList.contains('checklist')) {
      exec('insertUnorderedList'); // turn the list off
    } else {
      if (b && /^H[123]$/.test(b.tagName)) exec('formatBlock', '<p>');
      if (!list || list.tagName === 'OL') exec('insertUnorderedList');
      const ul = listOf(currentBlock());
      if (ul) ul.classList.add('checklist');
    }
    onContentChange();
    updateToolbar();
  }

  function toggleItem(li) {
    checkpoint('cmd');
    li.classList.toggle('checked');
    if (!li.className) li.removeAttribute('class');
    onContentChange();
  }

  // ---------- Toolbar ----------
  const blockNames = { H1: 'Title', H2: 'Heading', H3: 'Subheading' };

  el.toolbar.addEventListener('mousedown', (e) => {
    // Keep the text selection while clicking toolbar buttons.
    if (e.target.closest('button')) e.preventDefault();
  });

  el.toolbar.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn === el.blockBtn) { el.blockMenu.hidden = !el.blockMenu.hidden; return; }
    if (btn.dataset.block) { el.blockMenu.hidden = true; setBlock(btn.dataset.block); return; }
    const cmd = btn.dataset.cmd;
    if (!cmd) return;
    if (!selectionInEditor()) { el.content.focus(); placeCaret(el.content.lastChild || el.content); }
    if (cmd === 'checklist') toggleChecklist();
    else if (cmd === 'link') openPicker();
    else {
      if ((cmd === 'insertUnorderedList' || cmd === 'insertOrderedList')) {
        const b = currentBlock();
        if (b && /^H[123]$/.test(b.tagName)) exec('formatBlock', '<p>');
        const list = listOf(b);
        if (cmd === 'insertUnorderedList' && list && list.classList.contains('checklist')) {
          list.classList.remove('checklist'); // checklist → plain bullets
          list.querySelectorAll(':scope > li.checked').forEach((li) => li.classList.remove('checked'));
          onContentChange(); updateToolbar(); return;
        }
      }
      exec(cmd);
      onContentChange();
      updateToolbar();
    }
  });

  document.addEventListener('mousedown', (e) => {
    if (!el.blockMenu.hidden && !e.target.closest('.dd')) el.blockMenu.hidden = true;
  });

  function updateToolbar() {
    const s = selectionInEditor();
    const b = s ? currentBlock() : null;
    const tag = b ? b.tagName : 'P';
    el.blockLabel.textContent = blockNames[tag] || 'Body';
    el.blockMenu.querySelectorAll('button').forEach((m) => m.classList.toggle('on', m.dataset.block.toUpperCase() === tag || (m.dataset.block === 'p' && !blockNames[tag])));
    const list = b ? listOf(b) : null;
    const isCheck = !!(list && list.classList.contains('checklist'));
    el.toolbar.querySelectorAll('[data-cmd]').forEach((btn) => {
      const c = btn.dataset.cmd;
      let on = false;
      if (!s) on = false;
      else if (c === 'checklist') on = isCheck;
      else if (c === 'insertUnorderedList') on = !!list && list.tagName === 'UL' && !isCheck;
      else if (c === 'insertOrderedList') on = !!list && list.tagName === 'OL';
      else if (c === 'strikeThrough') {
        // Ticked checklist items look struck through, so check the markup, not the style.
        let n = s.anchorNode.nodeType === 3 ? s.anchorNode.parentNode : s.anchorNode;
        while (n && n !== el.content && !on) { on = /^(S|STRIKE|DEL)$/.test(n.tagName); n = n.parentNode; }
      }
      else if (['bold', 'italic', 'underline'].includes(c)) {
        try { on = document.queryCommandState(c); } catch {}
      }
      btn.classList.toggle('on', on);
    });
  }
  document.addEventListener('selectionchange', () => { if (!el.note.hidden) updateToolbar(); });

  // ---------- Editing behaviour ----------
  el.content.addEventListener('input', onContentChange);

  // Markdown-style shortcuts typed at the start of a line, then Space.
  const shortcuts = {
    '#': () => setBlock('h1'), '##': () => setBlock('h2'), '###': () => setBlock('h3'),
    '-': () => exec('insertUnorderedList'), '*': () => exec('insertUnorderedList'),
    '1.': () => exec('insertOrderedList'),
    '[]': () => toggleChecklist(), '[ ]': () => toggleChecklist(),
    '---': () => exec('insertHorizontalRule')
  };

  el.content.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;

    if (mod && !e.altKey && (e.key.toLowerCase() === 'z' || e.key.toLowerCase() === 'y')) {
      e.preventDefault();
      if (e.key.toLowerCase() === 'y' || e.shiftKey) redo(); else undo();
      return;
    }

    if (e.key === ' ' && !mod) {
      const b = currentBlock();
      const s = selectionInEditor();
      if (b && s && s.isCollapsed && !listOf(b)) {
        const pre = document.createRange();
        pre.selectNodeContents(b);
        pre.setEnd(s.anchorNode, s.anchorOffset);
        const typed = pre.toString();
        if (shortcuts[typed] && b.textContent === typed) {
          e.preventDefault();
          checkpoint('cmd');
          b.innerHTML = '<br>';
          placeCaret(b, true);
          shortcuts[typed]();
          onContentChange();
          return;
        }
      }
    }

    if (e.key === 'Enter' && mod) {
      // Ctrl+Enter ticks the checklist item the caret is in.
      const b = currentBlock();
      const list = listOf(b);
      if (b && b.tagName === 'LI' && list.classList.contains('checklist') && !b.classList.contains('note')) { e.preventDefault(); toggleItem(b); }
      return;
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      const b = currentBlock();
      const list = listOf(b);
      if (b && b.tagName === 'LI' && list && list.classList.contains('checklist')) {
        // Enter on an empty text line under an item gives the checkbox back.
        if (b.classList.contains('note') && !b.textContent.trim()) {
          e.preventDefault();
          setItemNote(b, false);
          return;
        }
      }
    }

    if (e.key === 'Tab') {
      const b = currentBlock();
      e.preventDefault();
      const list = b && b.tagName === 'LI' ? listOf(b) : null;
      if (list && list.classList.contains('checklist') && !list.closest('li')) {
        // In a checklist, Tab turns the item into a line of text under the item above
        // (no checkbox); Shift+Tab turns it back into a checklist item.
        setItemNote(b, !e.shiftKey);
      } else if (b && b.tagName === 'LI') {
        exec(e.shiftKey ? 'outdent' : 'indent');
        fixNestedChecklists();
        onContentChange();
      } else if (!e.shiftKey) exec('insertText', '\t');
    }

    // Backspace at the very start of a heading turns it back into body text.
    if (e.key === 'Backspace') {
      const b = currentBlock();
      const s = selectionInEditor();
      if (b && s && s.isCollapsed && /^H[123]$/.test(b.tagName)) {
        const pre = document.createRange();
        pre.selectNodeContents(b);
        pre.setEnd(s.anchorNode, s.anchorOffset);
        if (pre.toString() === '') { e.preventDefault(); setBlock('p'); }
      }
    }
  });

  function setItemNote(li, on) {
    checkpoint('cmd');
    li.classList.toggle('note', on);
    if (on) li.classList.remove('checked');
    if (!li.className) li.removeAttribute('class');
    onContentChange();
  }

  // Nested lists made inside a checklist stay checklists.
  function fixNestedChecklists() {
    el.content.querySelectorAll('ul.checklist ul:not(.checklist)').forEach((u) => u.classList.add('checklist'));
  }

  // New checklist items made with Enter start unticked, with a checkbox.
  el.content.addEventListener('input', (e) => {
    if (e.inputType !== 'insertParagraph') return;
    const nb = currentBlock();
    const list = nb && nb.tagName === 'LI' ? listOf(nb) : null;
    if (list && list.classList.contains('checklist')) {
      nb.classList.remove('checked', 'note');
      if (!nb.className) nb.removeAttribute('class');
    }
    fixNestedChecklists();
    onContentChange();
  });

  // "[[" opens the note-link picker.
  el.content.addEventListener('input', (e) => {
    if (e.inputType !== 'insertText' || e.data !== '[') return;
    const s = selectionInEditor();
    if (!s || !s.isCollapsed || s.anchorNode.nodeType !== 3) return;
    const t = s.anchorNode.textContent, o = s.anchorOffset;
    if (t.slice(o - 2, o) === '[[') {
      const r = document.createRange();
      r.setStart(s.anchorNode, o - 2); r.setEnd(s.anchorNode, o);
      checkpoint('cmd');
      linkFromBrackets = true;
      s.removeAllRanges(); s.addRange(r);
      document.execCommand('delete');
      onContentChange();
      openPicker();
    }
  });

  // Clicks: tick checkboxes and follow note links.
  // A checklist item has a 22px drag-handle gutter, then the 26px checkbox, then its text.
  const GRIP = 22, BOX = 48;
  const gutterX = (li, e) => e.clientX - li.getBoundingClientRect().left;

  el.content.addEventListener('mousedown', (e) => {
    const li = e.target.closest('ul.checklist > li:not(.note)');
    if (li && e.target === li) {
      const x = gutterX(li, e);
      if (x >= GRIP && x < BOX) { e.preventDefault(); toggleItem(li); return; }
    }
    const a = e.target.closest('a.note-link');
    if (a && e.button === 0) { e.preventDefault(); followLink(a.dataset.note, a.dataset.section); }
  });

  // ---------- Drag to reorder: checklist items and heading sections ----------
  // Grab the dotted handle to drag at once, or press and hold on the item or heading.
  // A checklist item carries its note lines (Tab lines under it). A heading carries its whole
  // section: everything up to the next heading of the same or a higher level.
  const HOLD_MS = 350;
  let hold = null;   // pending press-and-hold
  let drag = null;   // active drag: { kind: 'item' | 'head', lead, group, home, moved }

  const itemOf = (li) => {
    while (li && li.classList.contains('note')) li = li.previousElementSibling;
    return li;
  };
  const groupOf = (item) => {
    const g = [item];
    let n = item.nextElementSibling;
    while (n && n.classList.contains('note')) { g.push(n); n = n.nextElementSibling; }
    return g;
  };

  const isHead = (n) => n && n.nodeType === 1 && /^H[123]$/.test(n.tagName);
  const levelOf = (h) => +h.tagName[1];
  // Top-level heading the event is on (headings inside other blocks aren't draggable).
  const headAt = (t) => { const h = t.closest && t.closest(HEADS); return h && h.parentNode === el.content ? h : null; };
  // A heading plus the blocks under it, until a heading of the same or higher level.
  function sectionGroup(h) {
    const g = [h];
    let n = h.nextSibling;
    while (n && !(isHead(n) && levelOf(n) <= levelOf(h))) { g.push(n); n = n.nextSibling; }
    return g;
  }
  // Where a section may be dropped: before a heading of the same or higher level (or at the end).
  const dropTargets = (h, group) => [...el.content.children]
    .filter((x) => isHead(x) && levelOf(x) <= levelOf(h) && !group.includes(x));

  function moveNodes(group, parent, anchor) {
    const frag = document.createDocumentFragment();
    group.forEach((n) => frag.appendChild(n));
    parent.insertBefore(frag, anchor);
  }

  el.content.addEventListener('mousemove', (e) => {
    if (drag) return;
    const li = e.target.closest('ul.checklist > li:not(.note)');
    const h = headAt(e.target);
    const onGrip = (li && e.target === li && gutterX(li, e) < GRIP) || (h && gutterX(h, e) < GRIP);
    el.content.classList.toggle('over-grip', !!onGrip);
  });

  el.content.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || drag || e.target.closest('a.note-link')) return;
    const h = headAt(e.target);
    if (h) {
      if (gutterX(h, e) < GRIP) { e.preventDefault(); startDrag('head', h, e); return; }
      hold = { kind: 'head', el: h, x: e.clientX, y: e.clientY,
        timer: setTimeout(() => { const x = hold; hold = null; if (x) startDrag('head', x.el, x); }, HOLD_MS) };
      return;
    }
    const li = e.target.closest('ul.checklist > li');
    if (!li) return;
    const item = itemOf(li);
    if (!item) return;
    const x = gutterX(li, e);
    if (e.target === li && x >= GRIP && x < BOX && !li.classList.contains('note')) return; // checkbox
    if (e.target === li && x < GRIP && !li.classList.contains('note')) {
      e.preventDefault();
      startDrag('item', item, e);
      return;
    }
    hold = { kind: 'item', el: item, x: e.clientX, y: e.clientY,
      timer: setTimeout(() => { const h2 = hold; hold = null; if (h2) startDrag('item', h2.el, h2); }, HOLD_MS) };
  });

  function cancelHold() { if (hold) { clearTimeout(hold.timer); hold = null; } }

  function startDrag(kind, lead, at) {
    checkpoint('cmd');
    const group = kind === 'head' ? sectionGroup(lead) : groupOf(lead);
    const last = group[group.length - 1];
    drag = { kind, lead, group, home: { parent: lead.parentNode, next: last.nextSibling }, moved: false };
    if (kind === 'head') {
      // Fold the section away while dragging so it moves as one line.
      const hidden = group.slice(1).filter((n) => n.nodeType === 1);
      hidden.forEach((n) => n.classList.add('drag-hidden'));
      if (hidden.length) lead.dataset.more = hidden.length === 1 ? '+1 block' : `+${hidden.length} blocks`;
      lead.classList.add('drag', 'drag-lead');
    } else {
      group.forEach((g) => g.classList.add('drag'));
      lead.classList.add('drag-lead');
    }
    el.content.classList.add('dragging');
    el.content.classList.remove('over-grip');
    getSelection().removeAllRanges();
    moveTo(at.clientY);
  }

  function moveTo(y) {
    if (drag.kind === 'head') {
      const targets = dropTargets(drag.lead, drag.group);
      const anchor = targets.find((t) => { const r = t.getBoundingClientRect(); return y < r.top + r.height / 2; }) || null;
      const after = drag.group[drag.group.length - 1].nextSibling;
      // Already right before that spot? Nothing to do (ignoring blank text between blocks).
      let n = after;
      while (n && n.nodeType === 3 && !n.textContent.trim()) n = n.nextSibling;
      if (n === anchor) return;
      moveNodes(drag.group, el.content, anchor);
      drag.moved = true;
      return;
    }
    // Checklist item: before or after the item group under the pointer.
    const items = [...el.content.querySelectorAll('ul.checklist > li:not(.note)')]
      .filter((it) => !drag.group.includes(it));
    for (const it of items) {
      const g = groupOf(it);
      const top = it.getBoundingClientRect().top;
      const bottom = g[g.length - 1].getBoundingClientRect().bottom;
      if (y < top || y > bottom) continue;
      const before = y < (top + bottom) / 2;
      const anchor = before ? it : g[g.length - 1].nextSibling;
      if (anchor === drag.group[0] || (anchor && drag.group.includes(anchor))) return;
      moveNodes(drag.group, it.parentNode, anchor);
      drag.moved = true;
      return;
    }
  }

  function endDrag(cancel) {
    if (!drag) return;
    if (cancel && drag.moved) {
      const { parent, next } = drag.home;
      moveNodes(drag.group, parent, next && next.parentNode === parent ? next : null);
    }
    drag.group.forEach((g) => { if (g.nodeType === 1) { g.classList.remove('drag', 'drag-lead', 'drag-hidden'); delete g.dataset.more; } });
    el.content.classList.remove('dragging');
    const moved = drag.moved && !cancel;
    const lead = drag.lead;
    drag = null;
    el.content.focus({ preventScroll: true });
    placeCaret(lead);
    lead.scrollIntoView({ block: 'nearest' });
    // Remove any list emptied by moving its last item away.
    el.content.querySelectorAll('ul.checklist:empty').forEach((u) => u.remove());
    if (moved || cancel) { onContentChange(); renderList(); }
  }

  document.addEventListener('pointermove', (e) => {
    if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 5) cancelHold(); // normal text selection
    if (!drag) return;
    e.preventDefault();
    if (getSelection().rangeCount) getSelection().removeAllRanges();
    // Scroll when dragging near the top or bottom edge.
    const r = el.scroller.getBoundingClientRect();
    if (e.clientY < r.top + 40) el.scroller.scrollTop -= 12;
    else if (e.clientY > r.bottom - 40) el.scroller.scrollTop += 12;
    moveTo(e.clientY);
  });
  document.addEventListener('pointerup', () => { cancelHold(); endDrag(false); });
  document.addEventListener('pointercancel', () => { cancelHold(); endDrag(true); });
  document.addEventListener('keydown', (e) => { if (drag && e.key === 'Escape') { e.preventDefault(); endDrag(true); } }, true);
  // While holding, stop the browser from starting a text selection or native drag.
  el.content.addEventListener('selectstart', (e) => { if (drag) e.preventDefault(); });
  el.content.addEventListener('dragstart', (e) => { if (drag || hold) e.preventDefault(); });

  // ---------- Drag sections in the sidebar ----------
  // Drag a heading in the sidebar's section list to move that section within the note.
  let swallowClick = false;

  el.list.addEventListener('pointerdown', (e) => {
    const row = e.target.closest('[data-sec]');
    if (!row || e.button !== 0) return;
    side = { row, startY: e.clientY, active: false, anchorId: undefined };
  });

  document.addEventListener('pointermove', (e) => {
    if (!side) return;
    if (!side.active) {
      if (Math.abs(e.clientY - side.startY) < 5) return;
      side.active = true;
      side.row.classList.add('dragging');
      el.list.classList.add('sorting');
    }
    e.preventDefault();
    // Scroll the sidebar near its edges.
    const lr = el.list.getBoundingClientRect();
    if (e.clientY < lr.top + 30) el.list.scrollTop -= 10;
    else if (e.clientY > lr.bottom - 30) el.list.scrollTop += 10;
    const h = headById(side.row.dataset.sec);
    if (!h) return;
    const group = sectionGroup(h);
    const ok = new Set(dropTargets(h, group).map((x) => x.dataset.id));
    const rows = [...el.list.querySelectorAll('[data-sec]')];
    const target = rows.find((r) => ok.has(r.dataset.sec) && (() => { const b = r.getBoundingClientRect(); return e.clientY < b.top + b.height / 2; })());
    rows.forEach((r) => r.classList.remove('drop-before', 'drop-after'));
    if (target) target.classList.add('drop-before');
    else rows[rows.length - 1].classList.add('drop-after');
    side.anchorId = target ? target.dataset.sec : null;
  });

  document.addEventListener('pointerup', () => {
    if (!side) return;
    const s2 = side;
    side = null;
    if (!s2.active) return; // plain click: handled by the click listener (scrolls to the section)
    swallowClick = true;
    el.list.classList.remove('sorting');
    const h = headById(s2.row.dataset.sec);
    if (h && s2.anchorId !== undefined) {
      const anchor = s2.anchorId ? headById(s2.anchorId) : null;
      const group = sectionGroup(h);
      if (!group.includes(anchor)) {
        checkpoint('cmd');
        moveNodes(group, el.content, anchor);
        onContentChange();
      }
    }
    renderList();
    if (h) scrollToSection(h.dataset.id);
  });
  el.list.addEventListener('click', (e) => { if (swallowClick) { swallowClick = false; e.stopImmediatePropagation(); } }, true);

  const headById = (id) => [...el.content.querySelectorAll(HEADS)].find((x) => x.dataset.id === id && x.parentNode === el.content);

  // Paste and drop as plain text so outside formatting doesn't leak in.
  el.content.addEventListener('paste', (e) => {
    e.preventDefault();
    checkpoint('cmd');
    const text = e.clipboardData.getData('text/plain');
    if (text) exec('insertText', text);
  });
  el.content.addEventListener('drop', (e) => {
    e.preventDefault();
    checkpoint('cmd');
    const text = e.dataTransfer.getData('text/plain');
    if (!text) return;
    const r = document.caretRangeFromPoint(e.clientX, e.clientY);
    if (r) { const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
    exec('insertText', text);
  });

  // ---------- Link picker ----------
  let savedRange = null;
  let pickRows = [];
  let pickSel = 0;

  function openPicker() {
    const s = selectionInEditor();
    savedRange = s ? s.getRangeAt(0).cloneRange() : null;
    const selected = s && !s.isCollapsed ? s.toString().trim() : '';
    el.pickQ.value = selected;
    el.picker.hidden = false;
    renderPicker();
    el.pickQ.focus();
    el.pickQ.select();
  }

  let linkFromBrackets = false; // the [[ that opened the picker was already recorded as a step
  function closePicker(restore = true) {
    el.picker.hidden = true;
    setTimeout(() => { linkFromBrackets = false; });
    if (restore && savedRange) {
      el.content.focus();
      const s = getSelection(); s.removeAllRanges(); s.addRange(savedRange);
    }
  }

  function renderPicker() {
    const q = el.pickQ.value.trim().toLowerCase();
    // Sections: this note's headings first, then headings in other notes once you type.
    const here = current();
    const secRows = [];
    sectionsOf(here).filter((h) => h.text && (!q || h.text.toLowerCase().includes(q)))
      .forEach((h) => secRows.push({ id: here.id, sec: h, here: true }));
    if (q) {
      notes.filter((n) => n.id !== currentId).forEach((n) => sectionsOf(n)
        .filter((h) => h.text && (h.text.toLowerCase().includes(q) || titleOf(n).toLowerCase().includes(q)))
        .forEach((h) => secRows.push({ id: n.id, sec: h })));
    }
    const matches = notes
      .filter((n) => n.id !== currentId)
      .filter((n) => !q || titleOf(n).toLowerCase().includes(q))
      .sort((a, b) => {
        const ax = titleOf(a).toLowerCase().startsWith(q) ? 0 : 1, bx = titleOf(b).toLowerCase().startsWith(q) ? 0 : 1;
        return ax - bx || b.updated - a.updated;
      })
      .slice(0, 30);
    pickRows = matches.map((n) => ({ id: n.id })).concat(secRows.slice(0, 40));
    const exact = matches.some((n) => titleOf(n).toLowerCase() === q);
    if (q && !exact) pickRows.push({ create: el.pickQ.value.trim() });
    pickSel = Math.min(pickSel, Math.max(0, pickRows.length - 1));
    if (!pickRows.length) { el.pickList.innerHTML = '<li class="none">Type a name to create a new note</li>'; return; }
    el.pickList.innerHTML = pickRows.map((r, i) => {
      if (r.create) return `<li data-i="${i}" class="${i === pickSel ? 'sel' : ''}"><span class="pt new">+ New note “${esc(r.create)}”</span></li>`;
      if (r.sec) return `<li data-i="${i}" class="${i === pickSel ? 'sel' : ''}"><span class="pt"><span class="hash">#</span> ${esc(r.sec.text)}</span><span class="pp">${r.here ? 'Section in this note' : esc(titleOf(byId(r.id)))}</span></li>`;
      const n = byId(r.id);
      return `<li data-i="${i}" class="${i === pickSel ? 'sel' : ''}"><span class="pt">${esc(titleOf(n))}</span><span class="pp">${esc(summary(n).first)}</span></li>`;
    }).join('');
    el.pickList.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
  }

  function choose(i) {
    const r = pickRows[i];
    if (!r) return;
    const target = r.create ? createNote(r.create) : byId(r.id);
    closePicker(true);
    insertLink(target, r.sec);
  }

  function insertLink(target, sec) {
    const s = selectionInEditor();
    if (!s) return;
    // Undo after a link typed with [[ brings back the [[ text; otherwise it just removes the link.
    if (!linkFromBrackets) checkpoint('cmd');
    const r = s.getRangeAt(0);
    r.deleteContents();
    const a = document.createElement('a');
    a.className = 'note-link';
    a.dataset.note = target.id;
    if (sec) { a.dataset.section = sec.id; a.dataset.label = sec.text; }
    a.setAttribute('contenteditable', 'false');
    a.textContent = titleOf(target);
    const space = document.createTextNode('\u00a0');
    r.insertNode(space);
    r.insertNode(a);
    // Remove a placeholder <br> left in an otherwise empty block.
    const br = a.parentNode && [...a.parentNode.childNodes].find((n) => n.nodeName === 'BR');
    if (br && a.parentNode.lastChild === br) br.remove();
    const after = document.createRange();
    after.setStart(space, 1); after.collapse(true);
    s.removeAllRanges(); s.addRange(after);
    refreshLinks();
    onContentChange();
    renderList();
  }

  el.pickQ.addEventListener('input', () => { pickSel = 0; renderPicker(); });
  el.pickQ.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); pickSel = Math.min(pickSel + 1, pickRows.length - 1); renderPicker(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); pickSel = Math.max(pickSel - 1, 0); renderPicker(); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(pickSel); }
    else if (e.key === 'Escape') { e.preventDefault(); closePicker(true); }
  });
  el.pickList.addEventListener('mousedown', (e) => e.preventDefault());
  el.pickList.addEventListener('click', (e) => {
    const li = e.target.closest('li[data-i]');
    if (li) choose(+li.dataset.i);
  });
  el.picker.addEventListener('mousedown', (e) => { if (e.target === el.picker) closePicker(true); });

  // ---------- Delete ----------
  el.del.addEventListener('click', () => { el.confirm.hidden = false; el.okDel.focus(); });
  el.cancelDel.addEventListener('click', () => { el.confirm.hidden = true; });
  el.confirm.addEventListener('click', (e) => { if (e.target === el.confirm) el.confirm.hidden = true; });
  el.okDel.addEventListener('click', () => {
    el.confirm.hidden = true;
    notes = notes.filter((n) => n.id !== currentId);
    scheduleSave();
    // Go back if we came here through a link, otherwise to the most recent note.
    while (history.length && (!byId(history[history.length - 1].id))) history.pop();
    if (history.length) { goBack(); return; }
    const next = [...notes].sort((a, b) => b.updated - a.updated)[0];
    open(next ? next.id : null);
  });

  // ---------- Shortcuts ----------
  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === 'Escape' && !el.confirm.hidden) { el.confirm.hidden = true; return; }
    if (e.key === 'Escape' && !el.blockMenu.hidden) { el.blockMenu.hidden = true; return; }
    if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); goBack(); return; }
    if (!mod) return;
    const k = e.key.toLowerCase();
    if (k === 'n') { e.preventDefault(); newNote(); }
    else if (k === 'f') { e.preventDefault(); el.search.focus(); el.search.select(); }
    if (!current() || !el.picker.hidden) return;
    const inEditor = !!selectionInEditor();
    if (k === 'k') { e.preventDefault(); if (!inEditor) { el.content.focus(); placeCaret(el.content.lastChild || el.content); } openPicker(); }
    if (!inEditor) return;
    if (e.altKey && ['0', '1', '2', '3'].includes(e.key)) { e.preventDefault(); setBlock(e.key === '0' ? 'p' : 'h' + e.key); }
    else if (e.shiftKey && (e.code === 'Digit8')) { e.preventDefault(); exec('insertUnorderedList'); onContentChange(); }
    else if (e.shiftKey && (e.code === 'Digit7')) { e.preventDefault(); exec('insertOrderedList'); onContentChange(); }
    else if (e.shiftKey && (e.code === 'Digit9')) { e.preventDefault(); toggleChecklist(); }
  });

  // ---------- Boot ----------
  // Older versions stored { type, body, items }: convert them to rich content.
  function migrate(n) {
    const out = {
      id: n.id || uid(), title: n.title || '',
      created: n.created || Date.now(), updated: n.updated || Date.now()
    };
    if (typeof n.content === 'string') { out.content = n.content; return out; }
    let html = '';
    if (n.body && n.body.trim()) html += n.body.split('\n').map((l) => `<p>${l ? esc(l) : '<br>'}</p>`).join('');
    if (Array.isArray(n.items) && n.items.length) {
      html += '<ul class="checklist">' + n.items.map((i) => `<li${i.done ? ' class="checked"' : ''}>${esc(i.text || '') || '<br>'}</li>`).join('') + '</ul>';
    }
    out.content = html;
    return out;
  }

  store.load().then((data) => {
    notes = Array.isArray(data) ? data.map(migrate) : [];
    loaded = true;
    if (Array.isArray(data) && data.some((n) => typeof n.content !== 'string')) scheduleSave();
    const first = [...notes].sort((a, b) => b.updated - a.updated)[0];
    open(first ? first.id : null);
  });
})();
