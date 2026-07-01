(function () {
  'use strict';

  var COLORS = ['#FF6B5E', '#F59E2C', '#7CB342', '#20B2A6', '#4C8DFF', '#6C5CE7', '#FF6FA5', '#64748B'];
  var SIZES = {
    sm: { col: 1, row: 1, label: 'Small', num: 34 },
    wide: { col: 2, row: 1, label: 'Wide', num: 40 },
    tall: { col: 1, row: 2, label: 'Tall', num: 46 },
    big: { col: 2, row: 2, label: 'Large', num: 58 },
  };
  var STORAGE_KEY = 'counterTracker.v1';
  var NUM_FONT = "'Space Grotesk', system-ui";
  var HISTORY_RANGE = 14;
  var DAY = 86400000;

  var root = document.getElementById('app');
  var resetTimer = null;
  var focusLabelPending = false;

  // ── persistence ──
  function load() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw === null) return null;
      var arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : null;
    } catch (e) { return null; }
  }
  function persist() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state.counters)); } catch (e) {}
  }

  // ── seed demo data ──
  function seed() {
    var defs = [
      { label: 'Push-ups', color: '#FF6B5E', step: 10, size: 'big' },
      { label: 'CS2 maps', color: '#6C5CE7', step: 1, size: 'wide' },
      { label: 'Water', color: '#4C8DFF', step: 1, size: 'sm' },
      { label: 'Squats', color: '#7CB342', step: 15, size: 'tall' },
      { label: 'Coffee', color: '#F59E2C', step: 1, size: 'sm' },
      { label: 'Pages read', color: '#20B2A6', step: 20, size: 'sm' },
    ];
    return defs.map(function (d, i) {
      var events = seedEvents(d.step, i);
      var value = events.reduce(function (a, e) { return a + e.d; }, 0);
      return Object.assign({ id: 'c' + i + '_' + Date.now(), value: value, events: events }, d);
    });
  }
  function seedEvents(step, si) {
    var evs = [];
    var now = Date.now();
    for (var i = 13; i >= 0; i--) {
      var dayBase = now - i * DAY;
      var taps = Math.floor(Math.random() * 4);
      if (i === 0 && si < 3) taps = Math.max(taps, 1);
      for (var k = 0; k < taps; k++) {
        var t = dayBase - Math.floor(Math.random() * 8) * 3600000;
        evs.push({ t: t, d: step });
      }
      if (Math.random() > 0.86) evs.push({ t: dayBase - 3600000, d: -step });
    }
    return evs;
  }

  var state = {
    counters: load() || seed(),
    view: 'grid',
    activeId: null,
    arranging: false,
    sheet: null,
    resetArm: null,
    confirmDelete: false,
  };

  // ── helpers ──
  function tint(c) { return 'color-mix(in srgb, ' + c + ' 13%, #ffffff)'; }
  function brdr(c) { return 'color-mix(in srgb, ' + c + ' 26%, #ffffff)'; }
  function softc(c) { return 'color-mix(in srgb, ' + c + ' 32%, #ffffff)'; }
  function dayKey(t) { var d = new Date(t); return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); }
  function relDay(d) {
    var now = new Date();
    var a = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    var b = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var diff = Math.round((b - a) / DAY);
    if (diff === 0) return 'Today';
    if (diff === 1) return 'Yesterday';
    var N = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return N[d.getDay()] + ' ' + d.getDate();
  }

  function h(tag, opts, children) {
    var e = document.createElement(tag);
    opts = opts || {};
    if (opts.className) e.className = opts.className;
    if (opts.style) Object.assign(e.style, opts.style);
    if (opts.text != null) e.textContent = opts.text;
    if (opts.attrs) for (var k in opts.attrs) e.setAttribute(k, opts.attrs[k]);
    if (opts.on) for (var ev in opts.on) e.addEventListener(ev, opts.on[ev]);
    (children || []).forEach(function (c) { if (c) e.appendChild(c); });
    return e;
  }

  function setState(patch) { Object.assign(state, patch); render(); }

  // ── mutations ──
  function mutate(id, delta) {
    state.counters = state.counters.map(function (c) {
      return c.id === id
        ? Object.assign({}, c, { value: c.value + delta, events: c.events.concat([{ t: Date.now(), d: delta }]) })
        : c;
    });
    render();
  }
  function commitReorder(idsInOrder) {
    var byId = {};
    state.counters.forEach(function (c) { byId[c.id] = c; });
    state.counters = idsInOrder.map(function (id) { return byId[id]; });
    render();
  }
  function openDetail(id) { setState({ view: 'detail', activeId: id, resetArm: null }); }
  function back() { clearTimeout(resetTimer); setState({ view: 'grid', activeId: null, resetArm: null }); }
  function toggleArrange() { setState({ arranging: !state.arranging }); }

  function armReset(id) {
    if (state.resetArm === id) {
      clearTimeout(resetTimer);
      state.counters = state.counters.map(function (c) {
        if (c.id !== id) return c;
        if (c.value === 0) return c;
        return Object.assign({}, c, { value: 0, events: c.events.concat([{ t: Date.now(), d: -c.value }]) });
      });
      setState({ resetArm: null });
    } else {
      setState({ resetArm: id });
      clearTimeout(resetTimer);
      resetTimer = setTimeout(function () { setState({ resetArm: null }); }, 2600);
    }
  }

  // ── sheet ──
  function openAdd() {
    focusLabelPending = true;
    var n = state.counters.length;
    setState({ sheet: { mode: 'add', label: '', color: COLORS[n % 8], step: 1, size: 'sm' }, confirmDelete: false });
  }
  function openEdit(id) {
    var c = state.counters.find(function (x) { return x.id === id; });
    if (!c) return;
    focusLabelPending = true;
    setState({ sheet: { mode: 'edit', id: id, label: c.label, color: c.color, step: c.step, size: c.size }, confirmDelete: false });
  }
  function setDraft(patch) { state.sheet = Object.assign({}, state.sheet, patch); render(); }
  function closeSheet() { setState({ sheet: null, confirmDelete: false }); }
  function saveSheet() {
    var d = state.sheet;
    if (!d) return;
    var label = (d.label || '').trim() || 'Counter';
    if (d.mode === 'add') {
      var nc = { id: 'c_' + Date.now(), label: label, color: d.color, step: d.step, size: d.size, value: 0, events: [] };
      state.counters = state.counters.concat([nc]);
    } else {
      state.counters = state.counters.map(function (c) {
        return c.id === d.id ? Object.assign({}, c, { label: label, color: d.color, step: d.step, size: d.size }) : c;
      });
    }
    setState({ sheet: null });
  }
  function deleteFromSheet() {
    var d = state.sheet;
    if (!d || d.mode !== 'edit') return;
    if (!state.confirmDelete) { setState({ confirmDelete: true }); return; }
    var id = d.id;
    var detailGone = state.activeId === id;
    state.counters = state.counters.filter(function (c) { return c.id !== id; });
    setState({ sheet: null, confirmDelete: false, view: detailGone ? 'grid' : state.view, activeId: detailGone ? null : state.activeId });
  }
  function stepDelta(dir) {
    var v = state.sheet.step + dir;
    if (v < 1) v = 1;
    setDraft({ step: v });
  }

  // ── detail derivation ──
  function buildDetail(c) {
    var range = HISTORY_RANGE;
    var now = new Date();
    var days = [];
    for (var i = range - 1; i >= 0; i--) days.push(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i));
    var netByKey = {};
    c.events.forEach(function (ev) { var k = dayKey(ev.t); netByKey[k] = (netByKey[k] || 0) + ev.d; });
    var nets = days.map(function (d) { return netByKey[dayKey(d.getTime())] || 0; });
    var maxAbs = Math.max(1, Math.max.apply(null, nets.map(function (n) { return Math.abs(n); })));
    var WD = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
    var showLetter = range <= 16;
    var bars = days.map(function (d, idx) {
      var net = nets[idx];
      var isToday = idx === days.length - 1;
      var upH = net > 0 ? Math.max(3, Math.round(net / maxAbs * 56)) : 0;
      var downH = net < 0 ? Math.max(3, Math.round(-net / maxAbs * 30)) : 0;
      return { letter: showLetter ? WD[d.getDay()] : (isToday ? '•' : ''), upH: upH, downH: downH, isToday: isToday };
    });

    var nowMs = Date.now();
    var todayNet = netByKey[dayKey(nowMs)] || 0;
    var weekNet = 0;
    c.events.forEach(function (ev) { if (ev.t >= nowMs - 7 * DAY) weekNet += ev.d; });
    function sign(n) { return n > 0 ? '+' + n : String(n); }

    var stats = [
      { label: 'Today', value: sign(todayNet), color: todayNet > 0 ? c.color : (todayNet < 0 ? '#D9694F' : '#211E1A') },
      { label: '7 days', value: sign(weekNet), color: weekNet > 0 ? c.color : (weekNet < 0 ? '#D9694F' : '#211E1A') },
      { label: 'Total', value: String(c.value), color: '#211E1A' },
    ];

    var groups = {};
    c.events.forEach(function (ev) {
      var k = dayKey(ev.t);
      if (!groups[k]) groups[k] = { ts: ev.t, ups: 0, downs: 0, net: 0 };
      var g = groups[k];
      g.net += ev.d;
      if (ev.d > 0) g.ups += ev.d; else g.downs += -ev.d;
      if (ev.t > g.ts) g.ts = ev.t;
    });
    var recent = Object.keys(groups).map(function (k) { return groups[k]; })
      .sort(function (a, b) { return b.ts - a.ts; })
      .slice(0, 7)
      .map(function (g) {
        var parts = [];
        if (g.ups > 0) parts.push('+' + g.ups);
        if (g.downs > 0) parts.push('−' + g.downs);
        return {
          dayLabel: relDay(new Date(g.ts)),
          subText: parts.join('  ·  ') || 'no change',
          netText: sign(g.net),
          netColor: g.net >= 0 ? c.color : '#D9694F',
        };
      });

    return {
      range: range,
      bars: bars,
      stats: stats,
      recent: recent,
      hasEvents: c.events.length > 0,
      subLine: c.step === 1 ? 'current total' : ('current total  ·  step ' + c.step),
    };
  }

  // ── drag-to-reorder (pointer events; works for touch, mouse, pen) ──
  function startDrag(e, tileEl) {
    if (!e.isPrimary || !state.arranging) return;
    e.preventDefault();
    var grid = tileEl.parentElement;
    var rect = tileEl.getBoundingClientRect();
    var ghost = tileEl.cloneNode(true);
    ghost.classList.add('dragging');
    Object.assign(ghost.style, {
      position: 'fixed', left: rect.left + 'px', top: rect.top + 'px',
      width: rect.width + 'px', height: rect.height + 'px', margin: '0',
      zIndex: '999', pointerEvents: 'none', transform: 'scale(1.04)',
      boxShadow: '0 14px 30px rgba(0,0,0,0.24)', animation: 'none',
    });
    document.body.appendChild(ghost);
    tileEl.style.opacity = '0';
    tileEl.style.pointerEvents = 'none';

    var offX = e.clientX - rect.left;
    var offY = e.clientY - rect.top;

    function onMove(ev) {
      ghost.style.left = (ev.clientX - offX) + 'px';
      ghost.style.top = (ev.clientY - offY) + 'px';
      var target = document.elementFromPoint(ev.clientX, ev.clientY);
      var overTile = target && target.closest && target.closest('.tile');
      if (overTile && overTile !== tileEl && overTile.parentElement === grid) {
        var children = Array.prototype.slice.call(grid.children);
        var from = children.indexOf(tileEl);
        var to = children.indexOf(overTile);
        if (from !== to) grid.insertBefore(tileEl, to < from ? overTile : overTile.nextSibling);
      }
    }
    function onUp() {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      ghost.remove();
      var idsInOrder = Array.prototype.slice.call(grid.children).map(function (c) { return c.dataset.id; });
      commitReorder(idsInOrder);
    }
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  // ── render: grid ──
  function renderTile(c, idx) {
    var sz = SIZES[c.size] || SIZES.sm;
    var isBig = sz.num >= 44;
    var tile = h('div', {
      className: 'tile' + (state.arranging ? ' arranging' : ''),
      attrs: { 'data-id': c.id },
      style: {
        gridColumn: 'span ' + sz.col, gridRow: 'span ' + sz.row,
        background: tint(c.color), border: '1px solid ' + brdr(c.color),
        animationDelay: (idx % 4) * 0.04 + 's',
      },
    });

    var top = h('div', { className: 'tile-top' });
    top.appendChild(h('div', { className: 'tile-label', style: { fontSize: isBig ? '15.5px' : '14px' }, text: c.label }));
    if (c.step !== 1) top.appendChild(h('div', { className: 'tile-step-chip', style: { color: c.color }, text: '+' + c.step }));
    tile.appendChild(top);

    tile.appendChild(h('div', { className: 'tile-num', style: { fontFamily: NUM_FONT, fontSize: sz.num + 'px', color: c.color }, text: String(c.value) }));

    if (state.arranging) {
      tile.appendChild(h('div', { className: 'tile-handle', text: '⠿  drag to reorder' }));
      tile.addEventListener('pointerdown', function (e) { startDrag(e, tile); });
    } else {
      var actions = h('div', { className: 'tile-actions' });
      actions.appendChild(h('div', {
        className: 'round-btn', style: { background: '#fff', color: c.color, border: '1px solid ' + softc(c.color) }, text: '−',
        on: { click: function (e) { e.stopPropagation(); mutate(c.id, -c.step); } },
      }));
      actions.appendChild(h('div', {
        className: 'round-btn', style: { background: c.color, color: '#fff' }, text: '+',
        on: { click: function (e) { e.stopPropagation(); mutate(c.id, c.step); } },
      }));
      tile.appendChild(actions);
      tile.addEventListener('click', function () { openDetail(c.id); });
    }
    return tile;
  }

  function renderGrid() {
    var wrap = h('div', { style: { height: '100%', position: 'relative' } });
    var screen = h('div', { className: 'screen' });

    var n = state.counters.length;
    var header = h('div', { className: 'grid-header' });
    var titleWrap = h('div');
    titleWrap.appendChild(h('div', { className: 'grid-title', text: 'Counters' }));
    titleWrap.appendChild(h('div', {
      className: 'grid-sub',
      text: state.arranging ? 'Drag tiles to reorder' : (n + (n === 1 ? ' counter' : ' counters')),
    }));
    header.appendChild(titleWrap);
    header.appendChild(h('div', {
      className: 'arrange-btn' + (state.arranging ? ' active' : ''),
      text: state.arranging ? 'Done' : 'Arrange',
      on: { click: toggleArrange },
    }));
    screen.appendChild(header);

    var scroll = h('div', { className: 'scroll' });
    if (n > 0) {
      var grid = h('div', { className: 'tile-grid' });
      state.counters.forEach(function (c, idx) { grid.appendChild(renderTile(c, idx)); });
      scroll.appendChild(grid);
    } else {
      scroll.appendChild(h('div', { className: 'empty-state' }, [
        h('div', { className: 'empty-title', text: 'No counters yet' }),
        h('div', { className: 'empty-body', text: 'Tap the + button to create your first counter.' }),
      ]));
    }
    screen.appendChild(scroll);
    wrap.appendChild(screen);
    wrap.appendChild(h('button', { className: 'fab', attrs: { 'aria-label': 'Add counter' }, text: '+', on: { click: openAdd } }));
    return wrap;
  }

  // ── render: detail ──
  function renderDetail(c) {
    var det = buildDetail(c);
    var wrap = h('div', { style: { height: '100%', position: 'relative' } });
    var screen = h('div', { className: 'screen detail-screen' });

    var header = h('div', { className: 'detail-header' }, [
      h('div', { className: 'back-btn', text: '‹', on: { click: back } }),
      h('div', { className: 'detail-dot', style: { background: c.color } }),
      h('div', { className: 'detail-title', text: c.label }),
      h('div', { className: 'edit-btn', text: 'Edit', on: { click: function () { openEdit(c.id); } } }),
    ]);
    screen.appendChild(header);

    var scroll = h('div', { className: 'scroll detail-body' });

    var bigActions = h('div', { className: 'big-actions' }, [
      h('div', {
        className: 'big-btn big-minus', style: { color: c.color, border: '1px solid ' + softc(c.color) }, text: '−',
        on: { click: function () { mutate(c.id, -c.step); } },
      }),
      h('div', {
        className: 'big-btn big-plus', style: { background: c.color, boxShadow: '0 4px 12px ' + tint(c.color) }, text: '+',
        on: { click: function () { mutate(c.id, c.step); } },
      }),
    ]);
    scroll.appendChild(h('div', { className: 'big-num-wrap' }, [
      h('div', { className: 'big-num', style: { color: c.color }, text: String(c.value) }),
      h('div', { className: 'sub-line', text: det.subLine }),
      bigActions,
    ]));

    var statsGrid = h('div', { className: 'stats-grid' });
    det.stats.forEach(function (s) {
      statsGrid.appendChild(h('div', { className: 'stat-card' }, [
        h('div', { className: 'stat-value', style: { color: s.color }, text: s.value }),
        h('div', { className: 'stat-label', text: s.label }),
      ]));
    });
    scroll.appendChild(statsGrid);

    var chartCard = h('div', { className: 'chart-card' });
    chartCard.appendChild(h('div', { className: 'chart-title', text: 'Last ' + det.range + ' days  ·  net change per day' }));
    if (det.hasEvents) {
      var barsRow = h('div', { className: 'bars-row' });
      var lettersRow = h('div', { className: 'bars-letters' });
      det.bars.forEach(function (bar) {
        barsRow.appendChild(h('div', { className: 'bar-col' }, [
          h('div', { className: 'bar-up-wrap' }, [
            h('div', { className: 'bar-up', style: { height: bar.upH + 'px', background: c.color, opacity: bar.isToday ? '1' : '0.82' } }),
          ]),
          h('div', { className: 'bar-mid' }),
          h('div', { className: 'bar-down-wrap' }, [
            h('div', { className: 'bar-down', style: { height: bar.downH + 'px' } }),
          ]),
        ]));
        lettersRow.appendChild(h('div', {
          className: 'bar-letter',
          style: { fontSize: det.range > 20 ? '8px' : '10px', color: bar.isToday ? c.color : '#BEB7A8', fontWeight: bar.isToday ? '700' : '500' },
          text: bar.letter,
        }));
      });
      chartCard.appendChild(barsRow);
      chartCard.appendChild(lettersRow);
    } else {
      chartCard.appendChild(h('div', { className: 'no-events', text: 'No activity yet — tap + to log some.' }));
    }
    scroll.appendChild(chartCard);

    if (det.recent.length > 0) {
      var card = h('div', { className: 'recent-card' });
      det.recent.forEach(function (row) {
        card.appendChild(h('div', { className: 'recent-row' }, [
          h('div', {}, [
            h('div', { className: 'recent-day', text: row.dayLabel }),
            h('div', { className: 'recent-sub', text: row.subText }),
          ]),
          h('div', { className: 'recent-net', style: { color: row.netColor }, text: row.netText }),
        ]));
      });
      scroll.appendChild(h('div', { style: { marginTop: '18px' } }, [
        h('div', { className: 'recent-title', text: 'Recent activity' }),
        card,
      ]));
    }

    var resetArmed = state.resetArm === c.id;
    scroll.appendChild(h('div', { style: { marginTop: '20px' } }, [
      h('div', {
        className: 'reset-btn',
        style: { background: resetArmed ? '#D9694F' : '#fff', color: resetArmed ? '#fff' : '#D9694F' },
        text: resetArmed ? 'Tap again to reset to 0' : 'Reset to 0',
        on: { click: function () { armReset(c.id); } },
      }),
    ]));

    screen.appendChild(scroll);
    wrap.appendChild(screen);
    return wrap;
  }

  // ── render: add/edit sheet ──
  function renderSheet() {
    var d = state.sheet;
    var backdrop = h('div', { className: 'sheet-backdrop' });
    backdrop.appendChild(h('div', { className: 'sheet-overlay', on: { click: closeSheet } }));

    var sheet = h('div', { className: 'sheet' });
    sheet.appendChild(h('div', { className: 'sheet-grabber' }));
    sheet.appendChild(h('div', { className: 'sheet-header' }, [
      h('div', { className: 'sheet-cancel', text: 'Cancel', on: { click: closeSheet } }),
      h('div', { className: 'sheet-title', text: d.mode === 'add' ? 'New counter' : 'Edit counter' }),
      h('div', { className: 'sheet-save', style: { color: d.color }, text: 'Save', on: { click: saveSheet } }),
    ]));

    sheet.appendChild(h('div', { className: 'field-label', style: { marginTop: '0' }, text: 'Label' }));
    var input = h('input', {
      className: 'text-input',
      attrs: { type: 'text', placeholder: 'e.g. Push-ups', maxlength: '40' },
      on: {
        input: function (e) { state.sheet.label = e.target.value; },
        keydown: function (e) { if (e.key === 'Enter') { e.preventDefault(); saveSheet(); } },
      },
    });
    input.value = d.label;
    sheet.appendChild(input);
    if (focusLabelPending) {
      focusLabelPending = false;
      requestAnimationFrame(function () { input.focus(); });
    }

    sheet.appendChild(h('div', { className: 'field-label', text: 'Color' }));
    var swatches = h('div', { className: 'swatches' });
    COLORS.forEach(function (col) {
      var sel = d.color === col;
      swatches.appendChild(h('button', {
        className: 'swatch',
        attrs: { type: 'button', 'aria-label': col },
        style: { background: col, boxShadow: sel ? ('0 0 0 3px #F4F1EA, 0 0 0 5px ' + col) : 'none', transform: sel ? 'scale(1.06)' : 'none' },
        on: { click: function () { setDraft({ color: col }); } },
      }));
    });
    sheet.appendChild(swatches);

    sheet.appendChild(h('div', { className: 'field-label', text: 'Tile size' }));
    var sizeRow = h('div', { className: 'size-row' });
    Object.keys(SIZES).forEach(function (k) {
      var sel = d.size === k;
      sizeRow.appendChild(h('div', {
        className: 'size-opt',
        style: { background: sel ? d.color : '#fff', color: sel ? '#fff' : '#6A655C', borderColor: sel ? d.color : '#E7E1D5' },
        text: SIZES[k].label,
        on: { click: function () { setDraft({ size: k }); } },
      }));
    });
    sheet.appendChild(sizeRow);

    sheet.appendChild(h('div', { className: 'field-label', text: 'Step size' }));
    sheet.appendChild(h('div', { className: 'step-row' }, [
      h('div', { className: 'step-btn', text: '−', on: { click: function () { stepDelta(-1); } } }),
      h('div', { className: 'step-value', text: String(d.step) }),
      h('div', { className: 'step-btn', text: '+', on: { click: function () { stepDelta(1); } } }),
      h('div', { className: 'step-hint', text: 'added / removed per tap' }),
    ]));

    if (d.mode === 'edit') {
      var confirmDelete = state.confirmDelete;
      sheet.appendChild(h('div', {
        className: 'delete-btn',
        style: { background: confirmDelete ? '#D9694F' : '#fff', color: confirmDelete ? '#fff' : '#D9694F' },
        text: confirmDelete ? 'Tap again to delete' : 'Delete counter',
        on: { click: deleteFromSheet },
      }));
    }

    backdrop.appendChild(sheet);
    return backdrop;
  }

  // ── render root ──
  function render() {
    persist();
    root.innerHTML = '';
    if (state.view === 'detail') {
      var c = state.counters.find(function (x) { return x.id === state.activeId; });
      if (!c) { state.view = 'grid'; state.activeId = null; }
    }
    root.appendChild(state.view === 'detail' ? renderDetail(state.counters.find(function (x) { return x.id === state.activeId; })) : renderGrid());
    if (state.sheet) root.appendChild(renderSheet());
  }

  render();
})();
