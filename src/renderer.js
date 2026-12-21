// Notez — renderer
// Note shape: { id, title, content (HTML), created, updated }
// Content can hold headings (h1 Title, h2 Heading, h3 Subheading), lists, checklists
// (<ul class="checklist"><li class="checked">, plus <li class="note"> for a line of text under an item), dividers and links to other notes
// (<a class="note-link" data-note="ID" contenteditable="false">Title</a>).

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
  const history = []; // note ids visited via links, for Back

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

  // ---------- Saving ----------
  function serialize() {
    const clone = el.content.cloneNode(true);
    // Drop inline styles and stray spans/fonts the browser sometimes adds while editing.
    clone.querySelectorAll('[style]').forEach((x) => x.removeAttribute('style'));
    clone.querySelectorAll('a.note-link').forEach((a) => { a.removeAttribute('title'); a.classList.remove('broken'); });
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
    listTimer = setTimeout(renderList, 150);
    el.meta.textContent = 'Edited ' + fmtDate(n.updated);
  }

  function onContentChange() {
    current().content = serialize();
    updateBlank();
    touch();
  }

  // ---------- Sidebar ----------
  function renderList() {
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
        </li>`).join('')
      : `<li class="none">${notes.length ? 'No matching notes' : 'No notes yet'}</li>`;

    el.count.textContent = notes.length === 1 ? '1 note' : `${notes.length} notes`;
  }

  el.list.addEventListener('click', (e) => {
    const li = e.target.closest('li[data-id]');
    if (li && li.dataset.id !== currentId) { history.length = 0; open(li.dataset.id); }
  });
  el.search.addEventListener('input', () => { query = el.search.value; renderList(); });

  // ---------- Opening notes ----------
  function refreshLinks() {
    el.content.querySelectorAll('a.note-link').forEach((a) => {
      const target = byId(a.dataset.note);
      a.textContent = target ? titleOf(target) : 'Deleted note';
      a.classList.toggle('broken', !target);
      a.setAttribute('contenteditable', 'false');
      a.title = target ? 'Open “' + titleOf(target) + '”' : 'This note was deleted';
    });
  }

  function updateBack() {
    const prev = byId(history[history.length - 1]);
    el.back.hidden = !prev;
    if (prev) el.backLabel.textContent = titleOf(prev);
  }

  function open(id) {
    currentId = id;
    const n = current();
    renderList();
    updateBack();
    if (!n) { el.note.hidden = true; el.empty.hidden = false; return; }
    el.empty.hidden = true;
    el.note.hidden = false;
    el.title.value = n.title;
    el.content.innerHTML = n.content || '<p><br></p>';
    refreshLinks();
    updateBlank();
    el.meta.textContent = 'Edited ' + fmtDate(n.updated);
    el.scroller.scrollTop = 0;
    updateToolbar();
  }

  function followLink(id) {
    const target = byId(id);
    if (!target || id === currentId) return;
    history.push(currentId);
    open(id);
  }

  el.back.addEventListener('click', goBack);
  function goBack() {
    while (history.length) {
      const id = history.pop();
      if (byId(id)) { open(id); return; }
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
    if (a && e.button === 0) { e.preventDefault(); followLink(a.dataset.note); }
  });

  // ---------- Drag checklist items to reorder ----------
  // Grab the dotted handle to drag at once, or press and hold anywhere on an item.
  // An item's note lines (Tab lines under it) move with it.
  const HOLD_MS = 350;
  let hold = null;   // pending press-and-hold
  let drag = null;   // active drag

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

  el.content.addEventListener('mousemove', (e) => {
    if (drag) return;
    const li = e.target.closest('ul.checklist > li:not(.note)');
    el.content.classList.toggle('over-grip', !!li && e.target === li && gutterX(li, e) < GRIP);
  });

  el.content.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || drag) return;
    const li = e.target.closest('ul.checklist > li');
    if (!li || e.target.closest('a.note-link')) return;
    const item = itemOf(li);
    if (!item) return;
    const x = gutterX(li, e);
    if (e.target === li && x >= GRIP && x < BOX && !li.classList.contains('note')) return; // checkbox
    if (e.target === li && x < GRIP && !li.classList.contains('note')) {
      e.preventDefault();
      startDrag(item, e);
      return;
    }
    hold = { item, x: e.clientX, y: e.clientY, id: e.pointerId,
      timer: setTimeout(() => { const h = hold; hold = null; if (h) startDrag(h.item, h); }, HOLD_MS) };
  });

  function cancelHold() { if (hold) { clearTimeout(hold.timer); hold = null; } }

  function startDrag(item, at) {
    const group = groupOf(item);
    drag = {
      group, list: item.parentNode,
      home: { parent: item.parentNode, next: group[group.length - 1].nextSibling },
      moved: false
    };
    group.forEach((g) => g.classList.add('drag'));
    item.classList.add('drag-lead');
    el.content.classList.add('dragging');
    el.content.classList.remove('over-grip');
    getSelection().removeAllRanges();
    moveTo(at.clientY);
  }

  // Put the dragged group before or after the item group under the pointer.
  function moveTo(y) {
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
      const frag = document.createDocumentFragment();
      drag.group.forEach((n) => frag.appendChild(n));
      it.parentNode.insertBefore(frag, anchor);
      drag.moved = true;
      return;
    }
  }

  function endDrag(cancel) {
    if (!drag) return;
    if (cancel && drag.moved) {
      const frag = document.createDocumentFragment();
      drag.group.forEach((n) => frag.appendChild(n));
      drag.home.parent.insertBefore(frag, drag.home.next && drag.home.next.parentNode === drag.home.parent ? drag.home.next : null);
    }
    drag.group.forEach((g) => g.classList.remove('drag', 'drag-lead'));
    el.content.classList.remove('dragging');
    const moved = drag.moved && !cancel;
    // Leave the caret at the end of the moved item.
    const lead = drag.group[0];
    drag = null;
    el.content.focus();
    placeCaret(lead);
    // Remove any list emptied by moving its last item away.
    el.content.querySelectorAll('ul.checklist:empty').forEach((u) => u.remove());
    if (moved || cancel) onContentChange();
  }

  document.addEventListener('pointermove', (e) => {
    if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 5) cancelHold(); // normal text selection
    if (!drag) return;
    e.preventDefault();
    if (!getSelection().isCollapsed || getSelection().rangeCount) getSelection().removeAllRanges();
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

  // Paste and drop as plain text so outside formatting doesn't leak in.
  el.content.addEventListener('paste', (e) => {
    e.preventDefault();
    const text = e.clipboardData.getData('text/plain');
    if (text) exec('insertText', text);
  });
  el.content.addEventListener('drop', (e) => {
    e.preventDefault();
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

  function closePicker(restore = true) {
    el.picker.hidden = true;
    if (restore && savedRange) {
      el.content.focus();
      const s = getSelection(); s.removeAllRanges(); s.addRange(savedRange);
    }
  }

  function renderPicker() {
    const q = el.pickQ.value.trim().toLowerCase();
    const matches = notes
      .filter((n) => n.id !== currentId)
      .filter((n) => !q || titleOf(n).toLowerCase().includes(q))
      .sort((a, b) => {
        const ax = titleOf(a).toLowerCase().startsWith(q) ? 0 : 1, bx = titleOf(b).toLowerCase().startsWith(q) ? 0 : 1;
        return ax - bx || b.updated - a.updated;
      })
      .slice(0, 30);
    pickRows = matches.map((n) => ({ id: n.id }));
    const exact = matches.some((n) => titleOf(n).toLowerCase() === q);
    if (q && !exact) pickRows.push({ create: el.pickQ.value.trim() });
    pickSel = Math.min(pickSel, Math.max(0, pickRows.length - 1));
    if (!pickRows.length) { el.pickList.innerHTML = '<li class="none">Type a name to create a new note</li>'; return; }
    el.pickList.innerHTML = pickRows.map((r, i) => {
      if (r.create) return `<li data-i="${i}" class="${i === pickSel ? 'sel' : ''}"><span class="pt new">+ New note “${esc(r.create)}”</span></li>`;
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
    insertLink(target);
  }

  function insertLink(target) {
    const s = selectionInEditor();
    if (!s) return;
    const r = s.getRangeAt(0);
    r.deleteContents();
    const a = document.createElement('a');
    a.className = 'note-link';
    a.dataset.note = target.id;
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
    while (history.length && !byId(history[history.length - 1])) history.pop();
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
