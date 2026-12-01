(() => {
  'use strict';

  const STORE_KEY = 'ladybug-planner-v1';
  const $ = (sel) => document.querySelector(sel);

  /* ---------- dates ---------- */
  const pad = (n) => String(n).padStart(2, '0');
  const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const fromKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const startOfWeek = (d) => { const x = startOfDay(d); return addDays(x, -((x.getDay() + 6) % 7)); }; // Monday
  const fmt = (d, o) => d.toLocaleDateString(undefined, o);
  const uid = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);

  /* ---------- state ---------- */
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(STORE_KEY));
      if (s && s.days && Array.isArray(s.clubs) && Array.isArray(s.other)) return s;
    } catch { /* ignore */ }
    return { days: {}, clubs: [], other: [] };
  }
  let state = load();

  function save() {
    for (const k in state.days) if (!state.days[k].length) delete state.days[k];
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch { /* storage unavailable */ }
  }

  let weekStart = startOfWeek(new Date());
  let pendingClubDelete = null;
  let monthCursor = new Date(new Date().getFullYear(), new Date().getMonth(), 1);

  // A list is addressed by a ref: "day:YYYY-MM-DD", "club:<id>" or "other".
  function getList(ref, create = false) {
    const i = ref.indexOf(':');
    const kind = i < 0 ? ref : ref.slice(0, i);
    const id = i < 0 ? '' : ref.slice(i + 1);
    if (kind === 'day') {
      if (!state.days[id]) { if (!create) return []; state.days[id] = []; }
      return state.days[id];
    }
    if (kind === 'club') {
      const c = state.clubs.find((c) => c.id === id);
      return c ? c.tasks : [];
    }
    return state.other;
  }

  /* ---------- DOM helpers ---------- */
  function h(tag, attrs = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      el.setAttribute(k, v === true ? '' : v);
    }
    el.append(...kids); // strings become text nodes (safe)
    return el;
  }
  function icon(id, cls) {
    const ns = 'http://www.w3.org/2000/svg';
    const s = document.createElementNS(ns, 'svg');
    s.setAttribute('class', cls);
    s.setAttribute('aria-hidden', 'true');
    const u = document.createElementNS(ns, 'use');
    u.setAttribute('href', '#' + id);
    s.append(u);
    return s;
  }

  /* ---------- rendering ---------- */
  function renderTask(t) {
    return h('li', { class: 'task' + (t.done ? ' done' : ''), draggable: 'true', 'data-id': t.id },
      h('button', { type: 'button', class: 'check', 'aria-pressed': String(t.done), 'aria-label': t.done ? 'Mark not done' : 'Mark done' }),
      h('span', { class: 'text', tabindex: '0', title: 'Double-click to edit' }, t.text),
      h('button', { type: 'button', class: 'del', 'aria-label': 'Delete task' }, '×'));
  }

  function renderList(ref, placeholder = 'add a task…') {
    const ul = h('ul', { class: 'tasks', 'data-ref': ref });
    for (const t of getList(ref)) ul.append(renderTask(t));
    ul.append(h('li', { class: 'add-row' },
      h('span', { class: 'check ghost', 'aria-hidden': 'true' }),
      h('input', { class: 'add', type: 'text', placeholder, 'aria-label': placeholder, maxlength: '200' })));
    return ul;
  }

  function renderWeek() {
    const wrap = $('#week');
    wrap.replaceChildren();
    const todayKey = keyOf(new Date());
    let total = 0, done = 0;
    for (let i = 0; i < 7; i++) {
      const d = addDays(weekStart, i);
      const k = keyOf(d);
      const list = getList('day:' + k);
      total += list.length;
      done += list.filter((t) => t.done).length;
      const card = h('article', { class: 'day' + (k === todayKey ? ' today' : '') + (i > 4 ? ' weekend' : '') },
        h('header', { class: 'day-head' },
          h('span', { class: 'day-name' }, fmt(d, { weekday: 'long' })),
          h('span', { class: 'day-date' }, fmt(d, { month: 'short', day: 'numeric' }))));
      if (k === todayKey) card.append(icon('ladybug', 'lb'));
      card.append(renderList('day:' + k));
      wrap.append(card);
    }
    const end = addDays(weekStart, 6);
    $('#range').textContent = `${fmt(weekStart, { month: 'short', day: 'numeric' })} – ${fmt(end, { month: 'short', day: 'numeric', year: 'numeric' })}`;
    $('#progress').textContent = total ? `${done} of ${total} done this week` : 'nothing planned yet';
  }

  function renderMini() {
    const m = monthCursor;
    $('#mini-month').textContent = fmt(m, { month: 'long' });
    $('#mini-year').textContent = m.getFullYear();
    const grid = $('#mini-grid');
    grid.replaceChildren();
    for (const d of ['M', 'T', 'W', 'T', 'F', 'S', 'S']) grid.append(h('span', { class: 'dow', 'aria-hidden': 'true' }, d));
    const start = startOfWeek(m);
    const todayKey = keyOf(new Date());
    const ws = keyOf(weekStart), we = keyOf(addDays(weekStart, 6));
    for (let i = 0; i < 42; i++) {
      const d = addDays(start, i);
      if (i % 7 === 0 && i > 0 && d.getMonth() !== m.getMonth()) break;
      const k = keyOf(d);
      const pending = (state.days[k] || []).some((t) => !t.done);
      const cls = [
        d.getMonth() !== m.getMonth() && 'out',
        k >= ws && k <= we && 'in-week',
        k === todayKey && 'today',
        pending && 'has',
      ].filter(Boolean).join(' ');
      grid.append(h('button', {
        type: 'button', class: cls || null, 'data-date': k,
        'aria-label': fmt(d, { weekday: 'long', month: 'long', day: 'numeric' }) + (pending ? ', has tasks' : ''),
      }, String(d.getDate())));
    }
  }

  function renderClubs() {
    const wrap = $('#clubs');
    wrap.replaceChildren();
    if (!state.clubs.length) wrap.append(h('p', { class: 'hint' }, 'No clubs yet — add one below.'));
    for (const c of state.clubs) {
      wrap.append(h('section', { class: 'club', 'data-club': c.id },
        h('div', { class: 'club-head' },
          h('h3', { class: 'club-name', tabindex: '0', title: 'Double-click to rename' }, c.name),
          pendingClubDelete === c.id
            ? h('button', { type: 'button', class: 'club-del confirm', 'aria-label': `Confirm: remove ${c.name} and its ${c.tasks.length} tasks` }, 'remove?')
            : h('button', { type: 'button', class: 'club-del', 'aria-label': `Remove ${c.name}`, title: 'Remove club' }, '×')),
        renderList('club:' + c.id, `add to ${c.name}…`)));
    }
  }

  function render() {
    renderWeek();
    renderMini();
    renderClubs();
    $('#other').replaceChildren(renderList('other', 'add something…'));
  }

  function commit(focus) {
    save();
    render();
    if (focus) restoreFocus(focus);
  }

  function restoreFocus({ ref, id, sel }) {
    const ul = document.querySelector(`.tasks[data-ref="${CSS.escape(ref)}"]`);
    if (!ul) return;
    const scope = id ? ul.querySelector(`[data-id="${CSS.escape(id)}"]`) : ul;
    scope?.querySelector(sel)?.focus();
  }

  function locate(el) {
    const li = el.closest('.task');
    const ref = li.closest('.tasks').dataset.ref;
    const list = getList(ref);
    return { li, ref, list, task: list.find((t) => t.id === li.dataset.id) };
  }

  /* ---------- editing ---------- */
  function startEdit(span) {
    const li = span.closest('.task');
    if (li) li.draggable = false;
    span.contentEditable = 'true';
    span.focus();
    const r = document.createRange();
    r.selectNodeContents(span);
    r.collapse(false);
    const s = getSelection();
    s.removeAllRanges();
    s.addRange(r);
  }

  function addClub() {
    const inp = $('#new-club');
    const name = inp.value.trim();
    if (!name) return;
    state.clubs.push({ id: uid(), name, tasks: [] });
    inp.value = '';
    commit();
    inp.focus();
  }

  /* ---------- events ---------- */
  document.addEventListener('click', (e) => {
    const t = e.target;
    if (pendingClubDelete && !t.closest('.club-del')) { pendingClubDelete = null; renderClubs(); }

    const check = t.closest('.check:not(.ghost)');
    if (check) {
      const { ref, task } = locate(check);
      task.done = !task.done;
      return commit({ ref, id: task.id, sel: '.check' });
    }

    const del = t.closest('.del');
    if (del) {
      const { list, task } = locate(del);
      list.splice(list.indexOf(task), 1);
      return commit();
    }

    const clubDel = t.closest('.club-del');
    if (clubDel) {
      const id = clubDel.closest('.club').dataset.club;
      const c = state.clubs.find((c) => c.id === id);
      if (c.tasks.length && pendingClubDelete !== id) {
        pendingClubDelete = id;
        renderClubs();
        return document.querySelector(`.club[data-club="${CSS.escape(id)}"] .club-del`)?.focus();
      }
      pendingClubDelete = null;
      state.clubs = state.clubs.filter((x) => x.id !== id);
      return commit();
    }

    const miniDay = t.closest('#mini-grid button');
    if (miniDay) {
      const d = fromKey(miniDay.dataset.date);
      weekStart = startOfWeek(d);
      monthCursor = new Date(d.getFullYear(), d.getMonth(), 1);
      return commit();
    }

    const nav = t.closest('[data-nav]');
    if (nav) {
      const n = nav.dataset.nav;
      weekStart = n === 'prev' ? addDays(weekStart, -7) : n === 'next' ? addDays(weekStart, 7) : startOfWeek(new Date());
      const mid = addDays(weekStart, 3);
      monthCursor = new Date(mid.getFullYear(), mid.getMonth(), 1);
      return commit();
    }

    const month = t.closest('[data-month]');
    if (month) {
      monthCursor = new Date(monthCursor.getFullYear(), monthCursor.getMonth() + Number(month.dataset.month), 1);
      renderMini();
    }
  });

  $('#add-club').addEventListener('click', addClub);

  document.addEventListener('keydown', (e) => {
    const t = e.target;
    if (t.matches('input.add') && e.key === 'Enter') {
      const text = t.value.trim();
      if (!text) return;
      const ref = t.closest('.tasks').dataset.ref;
      getList(ref, true).push({ id: uid(), text, done: false });
      return commit({ ref, sel: 'input.add' });
    }
    if (t.id === 'new-club' && e.key === 'Enter') return addClub();
    if (t.matches('.text, .club-name')) {
      const editing = t.contentEditable === 'true';
      if (!editing && (e.key === 'Enter' || e.key === 'F2')) { e.preventDefault(); return startEdit(t); }
      if (editing && e.key === 'Enter') { e.preventDefault(); t.blur(); }
      if (editing && e.key === 'Escape') { t.dataset.cancel = '1'; t.blur(); }
    }
  });

  document.addEventListener('dblclick', (e) => {
    const span = e.target.closest('.text');
    if (span && span.contentEditable !== 'true') return startEdit(span);
    const clubName = e.target.closest('.club-name');
    if (clubName && clubName.contentEditable !== 'true') startEdit(clubName);
  });

  document.addEventListener('focusout', (e) => {
    const s = e.target;
    if (!(s instanceof HTMLElement) || !s.matches('.text, .club-name') || s.contentEditable !== 'true') return;
    if (s.dataset.cancel) return render();
    if (s.matches('.club-name')) {
      const c = state.clubs.find((c) => c.id === s.closest('.club').dataset.club);
      const name = s.textContent.trim();
      if (name) c.name = name.slice(0, 40);
      return commit();
    }
    const { list, task } = locate(s);
    const text = s.textContent.trim();
    if (!text) list.splice(list.indexOf(task), 1);
    else task.text = text;
    commit();
  });

  /* ---------- drag & drop (between days, clubs, other, or onto calendar dates) ---------- */
  let drag = null;
  let over = null;

  function dropTarget(e) {
    const el = e.target.closest?.('.tasks, #mini-grid button[data-date], .day');
    if (!el) return null;
    return el.matches('.day') ? el.querySelector('.tasks') : el;
  }
  function setOver(el) {
    if (over === el) return;
    over?.classList.remove('drag-over');
    over = el;
    over?.classList.add('drag-over');
  }

  document.addEventListener('dragstart', (e) => {
    const li = e.target.closest?.('.task');
    if (!li) return;
    drag = { ref: li.closest('.tasks').dataset.ref, id: li.dataset.id };
    li.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', li.querySelector('.text').textContent);
  });

  document.addEventListener('dragover', (e) => {
    if (!drag) return;
    const el = dropTarget(e);
    setOver(el);
    if (el) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }
  });

  document.addEventListener('drop', (e) => {
    if (!drag) return;
    const el = dropTarget(e);
    if (!el) return;
    e.preventDefault();
    const toRef = el.matches('.tasks') ? el.dataset.ref : 'day:' + el.dataset.date;
    const from = getList(drag.ref);
    const idx = from.findIndex((t) => t.id === drag.id);
    if (idx < 0) return;
    const [task] = from.splice(idx, 1);
    const to = getList(toRef, true);
    let at = to.length;
    const overLi = e.target.closest('.task');
    if (overLi && el.contains(overLi)) {
      const j = to.findIndex((t) => t.id === overLi.dataset.id);
      if (j >= 0) {
        const r = overLi.getBoundingClientRect();
        at = e.clientY > r.top + r.height / 2 ? j + 1 : j;
      }
    }
    to.splice(at, 0, task);
    commit();
  });

  document.addEventListener('dragend', () => {
    drag = null;
    setOver(null);
    document.querySelectorAll('.dragging').forEach((el) => el.classList.remove('dragging'));
  });

  // Keep multiple open tabs in sync
  window.addEventListener('storage', (e) => {
    if (e.key === STORE_KEY) { state = load(); render(); }
  });

  render();
})();
