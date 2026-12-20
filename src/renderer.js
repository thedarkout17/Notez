// Notez — renderer
// Note shape: { id, title, type: 'text' | 'checklist', body, items: [{ id, text, done }], created, updated }

(() => {
  const $ = (id) => document.getElementById(id);
  const el = {
    search: $('search'), newNote: $('newNote'), list: $('noteList'), count: $('count'),
    empty: $('empty'), emptyNew: $('emptyNew'), note: $('note'),
    modeText: $('modeText'), modeList: $('modeList'), meta: $('meta'), del: $('deleteNote'),
    title: $('title'), body: $('body'), checklist: $('checklist'), progress: $('progress'),
    items: $('items'), addItem: $('addItem'),
    confirm: $('confirm'), cancelDel: $('cancelDel'), okDel: $('okDel')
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

  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const current = () => notes.find((n) => n.id === currentId);

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function fmtDate(ts) {
    const d = new Date(ts), now = new Date();
    if (d.toDateString() === now.toDateString()) {
      return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    }
    const y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return 'Yesterday';
    return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
  }

  function preview(n) {
    if (n.type === 'checklist') {
      if (!n.items.length) return 'Empty checklist';
      const done = n.items.filter((i) => i.done).length;
      return `${done}/${n.items.length} done · ${n.items.map((i) => i.text).filter(Boolean).join(', ')}`;
    }
    return n.body.trim().split('\n').find((l) => l.trim()) || 'No additional text';
  }

  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => store.save(notes), 300);
  }
  window.addEventListener('beforeunload', () => { clearTimeout(saveTimer); store.save(notes); });

  function touch() {
    const n = current();
    if (!n) return;
    n.updated = Date.now();
    scheduleSave();
    renderList();
    el.meta.textContent = 'Edited ' + fmtDate(n.updated);
  }

  // ---------- Sidebar ----------
  const checkIcon = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="4"/><path d="M8 12l3 3 5-6"/></svg>';

  function renderList() {
    const q = query.toLowerCase();
    const shown = notes
      .filter((n) => !q || (n.title + ' ' + n.body + ' ' + n.items.map((i) => i.text).join(' ')).toLowerCase().includes(q))
      .sort((a, b) => b.updated - a.updated);

    el.list.innerHTML = shown.length
      ? shown.map((n) => `
        <li data-id="${n.id}" class="${n.id === currentId ? 'active' : ''}">
          <div class="t">${n.type === 'checklist' ? checkIcon : ''}<span>${esc(n.title.trim() || 'Untitled')}</span></div>
          <div class="p">${esc(preview(n))}</div>
          <div class="d">${fmtDate(n.updated)}</div>
        </li>`).join('')
      : `<li class="none">${notes.length ? 'No matching notes' : 'No notes yet'}</li>`;

    el.count.textContent = notes.length === 1 ? '1 note' : `${notes.length} notes`;
  }

  el.list.addEventListener('click', (e) => {
    const li = e.target.closest('li[data-id]');
    if (li) open(li.dataset.id);
  });

  el.search.addEventListener('input', () => { query = el.search.value; renderList(); });

  // ---------- Editor ----------
  function open(id) {
    currentId = id;
    const n = current();
    renderList();
    if (!n) {
      el.note.hidden = true;
      el.empty.hidden = false;
      return;
    }
    el.empty.hidden = true;
    el.note.hidden = false;
    el.title.value = n.title;
    el.body.value = n.body;
    el.meta.textContent = 'Edited ' + fmtDate(n.updated);
    renderMode();
  }

  function renderMode() {
    const n = current();
    const isList = n.type === 'checklist';
    el.modeText.classList.toggle('on', !isList);
    el.modeList.classList.toggle('on', isList);
    el.modeText.setAttribute('aria-selected', !isList);
    el.modeList.setAttribute('aria-selected', isList);
    el.body.hidden = isList;
    el.checklist.hidden = !isList;
    if (isList) renderItems();
  }

  function newNote(type = 'text') {
    const now = Date.now();
    const n = { id: uid(), title: '', type, body: '', items: [], created: now, updated: now };
    if (type === 'checklist') n.items.push({ id: uid(), text: '', done: false });
    notes.push(n);
    query = '';
    el.search.value = '';
    scheduleSave();
    open(n.id);
    el.title.focus();
  }

  el.newNote.addEventListener('click', () => newNote());
  el.emptyNew.addEventListener('click', () => newNote());

  el.title.addEventListener('input', () => { current().title = el.title.value; touch(); });
  el.title.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const n = current();
      if (n.type === 'checklist') {
        if (!n.items.length) addItem(0);
        else focusItem(0);
      } else el.body.focus();
    }
  });
  el.body.addEventListener('input', () => { current().body = el.body.value; touch(); });

  function setMode(type) {
    const n = current();
    if (n.type === type) return;
    // Carry content across when the other side is empty.
    if (type === 'checklist' && !n.items.length && n.body.trim()) {
      n.items = n.body.split('\n').map((l) => l.replace(/^\s*([-*•]|\[[ xX]?\])\s*/, '').trim())
        .filter(Boolean).map((text) => ({ id: uid(), text, done: false }));
      n.body = '';
      el.body.value = '';
    } else if (type === 'text' && !n.body.trim() && n.items.length) {
      n.body = n.items.filter((i) => i.text.trim()).map((i) => (i.done ? '[x] ' : '[ ] ') + i.text).join('\n');
      n.items = [];
      el.body.value = n.body;
    }
    if (type === 'checklist' && !n.items.length) n.items.push({ id: uid(), text: '', done: false });
    n.type = type;
    touch();
    renderMode();
    if (type === 'checklist') focusItem(n.items.length - 1);
    else el.body.focus();
  }
  el.modeText.addEventListener('click', () => setMode('text'));
  el.modeList.addEventListener('click', () => setMode('checklist'));

  // ---------- Checklist ----------
  const tick = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5 9-10"/></svg>';
  const grip = '<svg viewBox="0 0 12 18" width="10" height="16" fill="currentColor"><circle cx="3" cy="4" r="1.5"/><circle cx="9" cy="4" r="1.5"/><circle cx="3" cy="9" r="1.5"/><circle cx="9" cy="9" r="1.5"/><circle cx="3" cy="14" r="1.5"/><circle cx="9" cy="14" r="1.5"/></svg>';
  const xIcon = '<svg viewBox="0 0 24 24" width="14" height="14"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

  function renderProgress() {
    const n = current();
    const total = n.items.length;
    const done = n.items.filter((i) => i.done).length;
    const pct = total ? Math.round((done / total) * 100) : 0;
    el.progress.innerHTML = total
      ? `<span class="bar"><i></i></span><span>${done} of ${total} done</span>`
      : '';
    const fill = el.progress.querySelector('.bar i');
    if (fill) fill.style.width = pct + '%'; // set via JS: the CSP blocks inline style attributes
  }

  function renderItems() {
    const n = current();
    el.items.innerHTML = n.items.map((it) => `
      <li data-id="${it.id}" class="${it.done ? 'done' : ''}">
        <span class="grip" draggable="true" title="Drag to reorder">${grip}</span>
        <button class="box" role="checkbox" aria-checked="${it.done}" aria-label="Toggle item">${tick}</button>
        <input class="item-text" value="${esc(it.text)}" placeholder="List item" autocomplete="off">
        <button class="rm" title="Remove item" aria-label="Remove item">${xIcon}</button>
      </li>`).join('');
    renderProgress();
  }

  const itemIndex = (node) => {
    const li = node.closest('li[data-id]');
    return li ? current().items.findIndex((i) => i.id === li.dataset.id) : -1;
  };

  function focusItem(i, atEnd = true) {
    const inputs = el.items.querySelectorAll('.item-text');
    const input = inputs[Math.max(0, Math.min(i, inputs.length - 1))];
    if (!input) return;
    input.focus();
    const pos = atEnd ? input.value.length : 0;
    input.setSelectionRange(pos, pos);
  }

  function addItem(at, text = '') {
    const n = current();
    n.items.splice(at, 0, { id: uid(), text, done: false });
    touch();
    renderItems();
    focusItem(at, false);
  }

  el.addItem.addEventListener('click', () => addItem(current().items.length));

  el.items.addEventListener('input', (e) => {
    if (!e.target.classList.contains('item-text')) return;
    current().items[itemIndex(e.target)].text = e.target.value;
    touch();
  });

  el.items.addEventListener('click', (e) => {
    const i = itemIndex(e.target);
    if (i < 0) return;
    const n = current();
    if (e.target.closest('.box')) {
      n.items[i].done = !n.items[i].done;
      const li = e.target.closest('li');
      li.classList.toggle('done', n.items[i].done);
      e.target.closest('.box').setAttribute('aria-checked', n.items[i].done);
      renderProgress();
      touch();
    } else if (e.target.closest('.rm')) {
      n.items.splice(i, 1);
      touch();
      renderItems();
    }
  });

  el.items.addEventListener('keydown', (e) => {
    if (!e.target.classList.contains('item-text')) return;
    const input = e.target;
    const i = itemIndex(input);
    const n = current();
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      // Ctrl+Enter ticks the focused item.
      e.preventDefault();
      input.closest('li').querySelector('.box').click();
      input.focus();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      // Split the item at the cursor, like a real list editor.
      const pos = input.selectionStart;
      const rest = input.value.slice(pos);
      n.items[i].text = input.value.slice(0, pos);
      addItem(i + 1, rest);
    } else if (e.key === 'Backspace' && input.selectionStart === 0 && input.selectionEnd === 0 && i > 0) {
      e.preventDefault();
      // Merge into the item above.
      const prev = n.items[i - 1];
      const join = prev.text.length;
      prev.text += n.items[i].text;
      n.items.splice(i, 1);
      touch();
      renderItems();
      focusItem(i - 1);
      el.items.querySelectorAll('.item-text')[i - 1].setSelectionRange(join, join);
    } else if (e.key === 'ArrowUp' && i > 0) {
      e.preventDefault(); focusItem(i - 1);
    } else if (e.key === 'ArrowDown' && i < n.items.length - 1) {
      e.preventDefault(); focusItem(i + 1);
    }
  });

  // Drag to reorder
  let dragId = null;
  el.items.addEventListener('dragstart', (e) => {
    const li = e.target.closest('li[data-id]');
    if (!li) return;
    dragId = li.dataset.id;
    li.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setDragImage(li, 20, 20);
  });
  el.items.addEventListener('dragover', (e) => {
    if (!dragId) return;
    e.preventDefault();
    el.items.querySelectorAll('.over').forEach((x) => x.classList.remove('over'));
    const li = e.target.closest('li[data-id]');
    if (li && li.dataset.id !== dragId) li.classList.add('over');
  });
  el.items.addEventListener('drop', (e) => {
    e.preventDefault();
    const li = e.target.closest('li[data-id]');
    const n = current();
    if (li && dragId && li.dataset.id !== dragId) {
      const from = n.items.findIndex((i) => i.id === dragId);
      const [moved] = n.items.splice(from, 1);
      const to = n.items.findIndex((i) => i.id === li.dataset.id);
      n.items.splice(to, 0, moved);
      touch();
      renderItems();
    }
  });
  el.items.addEventListener('dragend', () => {
    dragId = null;
    el.items.querySelectorAll('.dragging, .over').forEach((x) => x.classList.remove('dragging', 'over'));
  });

  // ---------- Delete ----------
  el.del.addEventListener('click', () => { el.confirm.hidden = false; el.okDel.focus(); });
  el.cancelDel.addEventListener('click', () => { el.confirm.hidden = true; });
  el.confirm.addEventListener('click', (e) => { if (e.target === el.confirm) el.confirm.hidden = true; });
  el.okDel.addEventListener('click', () => {
    el.confirm.hidden = true;
    notes = notes.filter((n) => n.id !== currentId);
    scheduleSave();
    const next = [...notes].sort((a, b) => b.updated - a.updated)[0];
    open(next ? next.id : null);
  });

  // ---------- Shortcuts ----------
  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === 'Escape' && !el.confirm.hidden) el.confirm.hidden = true;
    if (!mod) return;
    const k = e.key.toLowerCase();
    if (k === 'n' && !e.shiftKey) { e.preventDefault(); newNote(); }
    else if (k === 'n' && e.shiftKey) { e.preventDefault(); newNote('checklist'); }
    else if (k === 'f') { e.preventDefault(); el.search.focus(); el.search.select(); }
    else if (k === 'l' && current()) { e.preventDefault(); setMode(current().type === 'checklist' ? 'text' : 'checklist'); }
  });

  // ---------- Boot ----------
  store.load().then((loaded) => {
    notes = Array.isArray(loaded) ? loaded.map((n) => ({
      id: n.id || uid(), title: n.title || '', type: n.type === 'checklist' ? 'checklist' : 'text',
      body: n.body || '', items: Array.isArray(n.items) ? n.items : [],
      created: n.created || Date.now(), updated: n.updated || Date.now()
    })) : [];
    const first = [...notes].sort((a, b) => b.updated - a.updated)[0];
    open(first ? first.id : null);
  });
})();
