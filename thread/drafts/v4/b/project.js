/* 요구사항 지도 — 프로젝트 화면.
   규칙은 core.js에만 있다. 여기서는 읽어서 배치만 한다. */
(function () {
  'use strict';

  var Core = window.ThreadCore;
  var Sample = window.ThreadSample || {};
  var store = Core.seed();
  var VIEWERS = ['u_me', 'u_dev', 'ai_claude'];
  var STAGES = Core.STAGES;
  var STATUS = Core.STATUS;

  var MAX_FLAGS = 3;
  var UNCONFIRMED = '구현자만 완료 보고';
  var TILE_MIN = 164, TILE_MAX = 232, GAP = 8, PAD = 12, ZONE_GAP = 12;

  var FILTERS = [
    { key: 'all', label: '전체' },
    { key: 'done', label: '완료' },
    { key: 'left', label: '남은 요구사항' },
    { key: 'check', label: '확인 필요' },
    { key: 'mine', label: '내가 처리할 업무' },
    { key: 'since', label: '마지막 확인 이후 변경' }
  ];

  var state = { pid: 'p1', viewer: 'u_me', open: null, filter: 'all', q: '', target: null };
  var model = null;
  var tiles = new Map();
  var mapEl = null, countEl = null, detailEl = null, toolbarEl = null;
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  function api(path, userId) {
    return Core.handle(store, { method: 'GET', path: path, query: {}, userId: userId });
  }

  function h(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) add(node, arguments[i]);
    return node;
  }
  function add(node, kid) {
    if (kid === null || kid === undefined || kid === false) return;
    if (Array.isArray(kid)) kid.forEach(function (k) { add(node, k); });
    else node.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid);
  }

  function day(iso) {
    var d = new Date(iso);
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일';
  }
  function who(p) { return p ? p.name + '(' + p.team + ')' : ''; }

  /* ---------- 주소 ---------- */
  function readHash() {
    var parts = location.hash.replace(/^#/, '').split('&');
    var kv = {};
    parts.slice(1).forEach(function (s) {
      var i = s.indexOf('=');
      if (i > 0) kv[s.slice(0, i)] = decodeURIComponent(s.slice(i + 1));
    });
    state.pid = /^p\d+$/.test(parts[0]) ? parts[0] : 'p1';
    state.viewer = VIEWERS.indexOf(kv.viewer) >= 0 ? kv.viewer : 'u_me';
    state.open = kv.open || null;
    state.filter = FILTERS.some(function (f) { return f.key === kv.filter; }) ? kv.filter : 'all';
  }
  function hashFor(pid, extra) {
    var s = '#' + pid;
    if (state.viewer !== 'u_me') s += '&viewer=' + state.viewer;
    if (extra && state.open) s += '&open=' + state.open;
    if (extra && state.filter !== 'all') s += '&filter=' + state.filter;
    return s;
  }
  function syncHash() {
    var next = hashFor(state.pid, true);
    if (location.hash !== next) history.replaceState(null, '', next);
  }

  /* ---------- 자료를 지도용으로 읽기 ---------- */
  function build() {
    var home = api('home', state.viewer).body;
    var res = api('projects/' + state.pid, state.viewer);
    if (res.status !== 200) return { error: res.body.error, home: home };
    var p = res.body;
    var sample = Sample[state.pid] || { reqs: {}, cancelled: [] };

    var mine = new Map(), seen = {};
    function take(kind) {
      return function (item) {
        if (item.project.id !== state.pid || seen[item.id] || !item.requirement) return;
        seen[item.id] = true;
        if (!mine.has(item.requirement.id)) mine.set(item.requirement.id, []);
        mine.get(item.requirement.id).push({ kind: kind, item: item });
      };
    }
    home.decisions.forEach(take('decision'));
    home.handoffs.forEach(take('handoff'));

    var since = new Map();
    ((home.since && home.since.requirements) || []).forEach(function (s) {
      if (s.project.id === state.pid) since.set(s.requirement.id, s);
    });

    function req(r, zone) {
      var st = {};
      r.stages.forEach(function (s) { st[s.key] = s.state; });
      var sm = sample.reqs[r.id] || null;
      var my = mine.get(r.id) || [];
      var myTasks = {};
      var flags = [];
      my.forEach(function (m) {
        myTasks[m.item.id] = m;
        flags.push({ tone: 'mine', text: m.kind === 'decision' ? '내 결정 대기' : '내가 인계받은 업무' });
      });
      r.stages.forEach(function (s, i) {
        if (s.state === 'fail') flags.push({ tone: 'bad', text: STAGES[i].label + ' ' + '실패' });
      });
      r.tasks.forEach(function (t) {
        if (t.decision_open && !myTasks[t.id] && t.next_owner) flags.push({ tone: 'note', text: '결정 대기 · ' + t.next_owner.name });
      });
      if (sm && sm.change) flags.push({ tone: 'note', text: '요구사항 변경' });
      var implSaid = st.impl === 'pass' && r.status !== 'done';
      var othersLooked = ['func', 'field'].some(function (k) { return st[k] === 'pass' || st[k] === 'fail' || st[k] === 'part'; });
      var unconfirmed = implSaid && !othersLooked;
      if (unconfirmed) flags.push({ tone: 'note', text: UNCONFIRMED });
      else if (implSaid && sm && sm.checks) {
        var zero = sm.checks.filter(function (c) { return c.need > 0 && c.pass + c.fail === 0; });
        if (zero.length) flags.push({ tone: 'note', text: zero.map(function (c) { return c.type; }).join(', ') + ' 검증 0건' });
      }
      if (sm && sm.followup) flags.push({ tone: 'note', text: '완료 후 후속 조치' });

      var words = [r.title, STATUS[r.status], zone ? zone.title : '후순위', r.note || ''];
      flags.forEach(function (f) { words.push(f.text); });
      r.tasks.forEach(function (t) {
        words.push(t.title, t.assignee ? t.assignee.name : '', t.next_owner ? t.next_owner.name : '', t.next_action || '');
      });
      return {
        id: r.id, kind: zone ? 'req' : 'later', raw: r, zone: zone, sample: sm,
        title: r.title, status: r.status, flags: flags, unconfirmed: unconfirmed,
        mine: my, myTasks: myTasks, since: since.get(r.id) || null,
        hay: words.join(' ').toLowerCase()
      };
    }

    var zones = p.milestones.map(function (m, i) {
      var z = { id: m.id, index: i + 1, title: m.title, state: p.progress.milestones[i].state, kind: 'zone' };
      z.reqs = m.requirements.map(function (r) { return req(r, z); });
      /* 한 중간 목표의 칸이 전부 같은 예외면 칸마다 되풀이하지 않고 구역에 한 번만 적는다 */
      z.allUnconfirmed = z.reqs.length > 1 && z.reqs.every(function (r) { return r.unconfirmed; });
      if (z.allUnconfirmed) z.reqs.forEach(function (r) {
        r.tileFlags = r.flags.filter(function (f) { return f.text !== UNCONFIRMED; });
      });
      return z;
    });
    var outs = [];
    var outReqs = p.later.map(function (r) { return req(r, null); }).concat(
      sample.cancelled.map(function (x) {
        var z = zones.filter(function (zz) { return zz.id === x.milestone; })[0];
        return {
          id: x.id, kind: 'cancelled', title: x.title, status: null, flags: [], mine: [], myTasks: {},
          since: null, reason: x.reason, zone: z || null, sample: null,
          hay: (x.title + ' 취소 ' + x.reason).toLowerCase()
        };
      }));
    if (outReqs.length) {
      var parts = [];
      if (p.later.length) parts.push('후순위 ' + p.later.length + '개');
      if (sample.cancelled.length) parts.push('취소 ' + sample.cancelled.length + '개');
      outs.push({ id: 'out', kind: 'out', title: '진척에 넣지 않는 요구사항 — ' + parts.join(', '), reqs: outReqs });
    }

    var all = [];
    zones.concat(outs).forEach(function (z) { z.reqs.forEach(function (r) { all.push(r); }); });
    var todos = [];
    all.forEach(function (r) { r.mine.forEach(function (m) { todos.push({ req: r, kind: m.kind, item: m.item }); }); });

    return { project: p, home: home, zones: zones, outs: outs, all: all, todos: todos, hasSample: !!Sample[state.pid] };
  }

  function byId(id) {
    return model.all.filter(function (r) { return r.id === id; })[0] || null;
  }

  function matches(r) {
    var f = state.filter, ok = true;
    if (f === 'done') ok = r.status === 'done';
    else if (f === 'left') ok = r.kind === 'req' && r.status !== 'done';
    else if (f === 'check') ok = r.kind === 'req' && (r.flags.length > 0 || r.status === 'blocked');
    else if (f === 'mine') ok = r.mine.length > 0;
    else if (f === 'since') ok = !!r.since;
    if (ok && state.q) ok = r.hay.indexOf(state.q.toLowerCase()) >= 0;
    return ok;
  }

  /* ---------- 틀: 프로젝트 목록과 보는 사람 ---------- */
  function renderFrame() {
    var nav = document.getElementById('projects');
    nav.textContent = '';
    model.home.projects.forEach(function (p) {
      nav.appendChild(h('a', {
        class: 'bar__project', href: hashFor(p.id, false),
        'aria-current': p.id === state.pid ? 'page' : null, text: p.name
      }));
    });
    var sel = document.getElementById('viewer');
    if (!sel.options.length) {
      VIEWERS.forEach(function (id) {
        var me = api('home', id).body.me;
        sel.appendChild(h('option', { value: id, text: me.name + ' · ' + me.team }));
      });
      sel.addEventListener('change', function () {
        state.viewer = sel.value; state.open = null; state.filter = 'all'; state.q = '';
        syncHash(); render(true);
      });
    }
    sel.value = state.viewer;
  }

  /* ---------- 화면 ---------- */
  function render(entering) {
    model = build();
    renderFrame();
    var app = document.getElementById('app');
    app.textContent = '';
    tiles = new Map();
    detailEl = null;

    if (model.error) {
      app.appendChild(h('section', { class: 'empty' },
        h('h1', { text: '이 프로젝트를 열 수 없습니다' }),
        h('p', { text: model.error + ' 위 목록에서 다른 프로젝트를 고르십시오.' })));
      document.title = 'Thread';
      return;
    }
    var p = model.project;
    document.title = p.name + ' — Thread';
    if (state.open && !byId(state.open)) state.open = null;

    app.appendChild(head(p));
    toolbarEl = toolbar();

    mapEl = h('section', { class: 'map' + (entering && !reduced.matches ? ' is-entering' : ''), 'aria-label': '요구사항 지도' });
    app.appendChild(mapEl);
    var order = 0;
    model.all.forEach(function (r) {
      var t = tile(r);
      if (r.status === 'done') t.style.setProperty('--i', order++);
      tiles.set(r.id, t);
    });
    layout();
    applyFilter();

    if (model.hasSample) {
      app.appendChild(h('p', { class: 'samplenote' },
        h('strong', { text: '예시 데이터' }),
        ' 검증 종류별 건수, 산출물, 이전 → 이후, 요구사항 변경, 완료 후 후속 조치, 취소한 요구사항은 아직 저장하지 않는 항목이라 화면 확인용 값을 넣었습니다.'));
    }
    if (entering) setTimeout(function () { if (mapEl) mapEl.classList.remove('is-entering'); }, 1600);
  }

  function head(p) {
    var done = p.progress.done, total = p.progress.total, left = total - done;
    var line = h('p', { class: 'head__progress' });
    if (left === 0) add(line, ['요구사항 ' + total + '개 ', h('strong', { text: '모두 완료' })]);
    else add(line, ['요구사항 ' + total + '개 중 ', h('strong', { text: done + '개 완료' }), ', ' + left + '개 남음']);
    var pace = p.pace;
    var eta = pace && pace.eta_days != null
      ? h('p', { class: 'head__pace', text: '최근 ' + pace.window_days + '일간 ' + pace.done_recent + '개 완료 · 이 속도면 약 ' + pace.eta_days + '일 뒤 완료 예상' })
      : null;

    var left_ = h('div', { class: 'head__main' },
      h('h1', { text: p.name }),
      h('p', { class: 'head__goal', text: p.goal }),
      h('div', { class: 'head__state' }, line, eta));

    var n = model.todos.length;
    var mine = h('section', { class: 'mine', 'aria-labelledby': 'mine-h' },
      h('h2', { id: 'mine-h', text: n ? '내가 처리할 업무 ' + n + '건' : '내가 처리할 업무 없음' }));
    if (n) {
      var list = h('ul', { class: 'mine__list' });
      model.todos.forEach(function (td) {
        var b = h('button', {
          type: 'button', class: 'mine__item',
          'aria-label': (td.kind === 'decision' ? '결정 대기' : '인계받은 업무') + ': ' + td.item.next_action + ' — 요구사항 ‘' + td.req.title + '’ 위치로 이동',
          onclick: function () { jump(td.req.id, td.item.id); },
          onmouseenter: function () { point(td.req.id, true); },
          onmouseleave: function () { point(td.req.id, false); },
          onfocus: function () { point(td.req.id, true); },
          onblur: function () { point(td.req.id, false); }
        },
          h('span', { class: 'flag flag--mine', text: td.kind === 'decision' ? '결정 대기' : '인계받은 업무' }),
          h('span', { class: 'mine__text', text: td.item.next_action }),
          h('span', { class: 'mine__go', text: '위치 보기' }));
        list.appendChild(h('li', null, b));
      });
      mine.appendChild(list);
    }
    return h('header', { class: 'head' }, left_, mine);
  }

  function toolbar() {
    var input = h('input', {
      type: 'search', class: 'field', id: 'find', placeholder: '요구사항·업무·담당자 찾기', 'aria-label': '요구사항 찾기',
      oninput: function () { state.q = input.value.trim(); applyFilter(); }
    });
    input.value = state.q;
    var chips = h('div', { class: 'chips', role: 'group', 'aria-label': '걸러 보기' });
    FILTERS.forEach(function (f) {
      chips.appendChild(h('button', {
        type: 'button', class: 'btn btn--toggle', 'data-filter': f.key,
        'aria-pressed': state.filter === f.key ? 'true' : 'false', text: f.label,
        onclick: function () { state.filter = f.key; syncHash(); applyFilter(); }
      }));
    });
    countEl = h('p', { class: 'toolbar__count', 'aria-live': 'polite' });
    return h('div', { class: 'toolbar' }, countEl, input, chips);
  }

  function applyFilter() {
    var shown = 0, total = 0;
    model.all.forEach(function (r) {
      var ok = matches(r);
      total++; if (ok) shown++;
      tiles.get(r.id).classList.toggle('is-dim', !ok);
    });
    document.querySelectorAll('.btn--toggle').forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-filter') === state.filter ? 'true' : 'false');
    });
    var filtering = state.filter !== 'all' || state.q;
    countEl.textContent = !filtering ? '' : shown ? total + '개 중 ' + shown + '개 해당' : '해당하는 요구사항이 없습니다';
    mapEl.classList.toggle('is-filtering', !!filtering);
  }

  /* ---------- 칸 하나 = 요구사항 하나 ---------- */
  function tile(r) {
    var cls = 'tile';
    var statusText, statusCls = 'tile__status';
    if (r.kind === 'cancelled') { cls += ' tile--out tile--cancelled'; statusText = '취소'; }
    else {
      statusText = STATUS[r.status];
      if (r.kind === 'later') { cls += ' tile--out'; statusText = '후순위 · ' + statusText; }
      else if (r.status === 'done') { cls += ' tile--done'; statusText = '완료 · ' + day(r.raw.done_at); }
      else if (r.status === 'todo') cls += ' tile--todo';
      if (r.status === 'blocked') statusCls += ' is-bad';
      if (r.status === 'hold' && r.kind === 'req') statusCls += ' is-strong';
      if (r.unconfirmed) cls += ' tile--hatch';
      if (r.mine.length) cls += ' tile--mine';
    }
    var flags = null, shownFlags = r.tileFlags || r.flags;
    if (shownFlags.length) {
      flags = h('span', { class: 'tile__flags' });
      shownFlags.slice(0, MAX_FLAGS).forEach(function (f) {
        flags.appendChild(h('span', { class: 'flag flag--' + f.tone, text: f.text }));
      });
      if (shownFlags.length > MAX_FLAGS) flags.appendChild(h('span', { class: 'tile__more', text: '외 ' + (shownFlags.length - MAX_FLAGS) + '건' }));
    }
    return h('button', {
      type: 'button', class: cls, 'data-id': r.id, title: r.title,
      'aria-expanded': 'false',
      onclick: function () { toggle(r.id); },
      onkeydown: function (e) { roam(e, r.id); }
    },
      h('span', { class: statusCls, text: statusText }),
      h('span', { class: 'tile__title', text: r.title }),
      flags);
  }

  /* ---------- 지도 배치: 중간 목표를 순서대로 줄에 채운다 ---------- */
  function pack(groups, width, cap) {
    var rows = [], cur = [], curW = 0;
    groups.forEach(function (z) {
      if (!z.reqs.length) return;
      var cols = Math.min(z.reqs.length, cap);
      var w = cols * TILE_MIN + (cols - 1) * GAP + 2 * PAD;
      if (cur.length && curW + ZONE_GAP + w > width) { rows.push(cur); cur = []; curW = 0; }
      curW += (cur.length ? ZONE_GAP : 0) + w;
      cur.push({ zone: z, cols: cols });
    });
    if (cur.length) rows.push(cur);
    return rows;
  }

  function layout() {
    if (!mapEl || !model || model.error) return;
    var focusId = document.activeElement && document.activeElement.classList.contains('tile')
      ? document.activeElement.getAttribute('data-id') : null;
    var hadFind = document.activeElement && document.activeElement.id === 'find';
    var width = mapEl.clientWidth;
    var cap = Math.max(1, Math.floor((width - 2 * PAD + GAP) / (TILE_MIN + GAP)));
    var main = pack(model.zones, width, cap);
    var out = pack(model.outs, width, cap);
    var tw = TILE_MAX;
    main.concat(out).forEach(function (row) {
      var n = 0, fixed = (row.length - 1) * ZONE_GAP;
      row.forEach(function (c) { n += c.cols; fixed += 2 * PAD + (c.cols - 1) * GAP; });
      tw = Math.min(tw, (width - fixed) / n);
    });
    mapEl.style.setProperty('--tw', Math.floor(tw) + 'px');
    mapEl.textContent = '';

    var p = model.project;
    mapEl.appendChild(h('div', { class: 'map__head' },
      h('p', { class: 'map__end' }, h('span', { text: '시작' }), p.start), toolbarEl));
    var openRow = null;
    function draw(rows, extraCls) {
      rows.forEach(function (row) {
        var rowEl = h('div', { class: 'maprow' + (extraCls ? ' ' + extraCls : '') + (row.length === 1 ? ' maprow--solo' : '') });
        row.forEach(function (c) {
          var z = c.zone;
          var grid = h('div', { class: 'zone__tiles' });
          z.reqs.forEach(function (r) {
            grid.appendChild(tiles.get(r.id));
            if (r.id === state.open) openRow = rowEl;
          });
          var title = z.kind === 'zone'
            ? h('h2', { class: 'zone__title', title: z.title }, z.index + '. ' + z.title)
            : h('h2', { class: 'zone__title', text: z.title });
          rowEl.appendChild(h('section', {
            class: 'zone' + (z.kind === 'out' ? ' zone--out' : '') + (z.state === 'current' ? ' zone--current' : ''),
            style: '--cols:' + c.cols
          },
            h('div', { class: 'zone__head' }, title,
              z.state === 'current' ? h('span', { class: 'zone__now', text: '현재 단계' }) : null),
            grid,
            h('p', { class: 'zone__all' }, z.allUnconfirmed
              ? h('span', { class: 'flag flag--note', text: z.reqs.length + '개 모두 ' + UNCONFIRMED }) : null)));
        });
        mapEl.appendChild(rowEl);
      });
    }
    draw(main);
    mapEl.appendChild(h('p', { class: 'map__end map__end--finish' }, h('span', { text: '성공 조건' }), p.finish));
    draw(out, 'maprow--out');

    tiles.forEach(function (t, id) { t.setAttribute('aria-expanded', id === state.open ? 'true' : 'false'); });
    if (state.open && openRow) {
      var fresh = !detailEl || detailEl.getAttribute('data-id') !== state.open;
      if (fresh) detailEl = detail(byId(state.open));
      detailEl.classList.toggle('is-unfolding', fresh);
      openRow.after(detailEl);
      var t = tiles.get(state.open);
      var x = t.getBoundingClientRect().left - mapEl.getBoundingClientRect().left + t.offsetWidth / 2;
      detailEl.style.setProperty('--notch', Math.round(x) + 'px');
    } else detailEl = null;
    if (focusId && tiles.get(focusId)) tiles.get(focusId).focus({ preventScroll: true });
    else if (hadFind) document.getElementById('find').focus({ preventScroll: true });
  }

  function point(id, on) {
    var t = tiles.get(id);
    if (t) t.classList.toggle('is-pointed', on);
  }

  function toggle(id) {
    state.target = null;
    state.open = state.open === id ? null : id;
    syncHash();
    layout();
    var t = tiles.get(id);
    if (t) t.focus({ preventScroll: true });
    if (state.open && detailEl) reveal(detailEl);
  }

  function jump(reqId, taskId) {
    if (!matches(byId(reqId))) {
      state.filter = 'all'; state.q = '';
      var f = document.getElementById('find'); if (f) f.value = '';
      applyFilter();
    }
    state.open = reqId; state.target = taskId; detailEl = null;
    syncHash();
    layout();
    var t = tiles.get(reqId);
    t.classList.remove('is-arrived'); void t.offsetWidth; t.classList.add('is-arrived');
    t.addEventListener('animationend', function () { t.classList.remove('is-arrived'); }, { once: true });
    var target = detailEl && detailEl.querySelector('.task.is-target a');
    if (target) target.focus({ preventScroll: true }); else t.focus({ preventScroll: true });
    reveal(t);
  }

  function reveal(node) {
    var r = node.getBoundingClientRect();
    if (r.top < 64 || r.bottom > window.innerHeight - 16) {
      node.scrollIntoView({ block: r.height > window.innerHeight - 120 ? 'start' : 'nearest', behavior: reduced.matches ? 'auto' : 'smooth' });
    }
  }

  function roam(e, id) {
    var keys = { ArrowLeft: 1, ArrowRight: 1, ArrowUp: 1, ArrowDown: 1 };
    if (e.key === 'Escape' && state.open) { e.preventDefault(); toggle(state.open); return; }
    if (!keys[e.key]) return;
    var here = tiles.get(id).getBoundingClientRect();
    var cx = here.left + here.width / 2, cy = here.top + here.height / 2;
    var best = null, bestD = Infinity;
    tiles.forEach(function (t, tid) {
      if (tid === id) return;
      var r = t.getBoundingClientRect();
      var dx = r.left + r.width / 2 - cx, dy = r.top + r.height / 2 - cy, d;
      if (e.key === 'ArrowRight' && dx > 8 && Math.abs(dy) < here.height / 2) d = dx;
      else if (e.key === 'ArrowLeft' && dx < -8 && Math.abs(dy) < here.height / 2) d = -dx;
      else if (e.key === 'ArrowDown' && dy > 8) d = dy * 4 + Math.abs(dx);
      else if (e.key === 'ArrowUp' && dy < -8) d = -dy * 4 + Math.abs(dx);
      else return;
      if (d < bestD) { bestD = d; best = t; }
    });
    if (best) { e.preventDefault(); best.focus(); }
  }

  /* ---------- 상세: 칸을 열면 그 줄 아래에 펼친다 ---------- */
  function detail(r) {
    var closeBtn = h('button', { type: 'button', class: 'btn', text: '닫기', onclick: function () { toggle(r.id); } });
    var meta = h('p', { class: 'detail__meta' });
    if (r.kind === 'cancelled') add(meta, h('span', { class: 'flag flag--note', text: '취소' }));
    else {
      add(meta, h('span', { class: 'detail__status' + (r.status === 'blocked' ? ' is-bad' : ''), text: STATUS[r.status] + (r.status === 'done' ? ' · ' + day(r.raw.done_at) : '') }));
      r.flags.forEach(function (f) { add(meta, h('span', { class: 'flag flag--' + f.tone, text: f.text })); });
    }
    var where = r.zone ? '중간 목표 ' + r.zone.index + '. ' + r.zone.title : '후순위 · 진척에 넣지 않음';
    var box = h('section', { class: 'detail', 'data-id': r.id, 'aria-label': '요구사항 상세', onkeydown: function (e) {
      if (e.key === 'Escape') { e.preventDefault(); toggle(r.id); }
    } },
      h('div', { class: 'detail__head' },
        h('div', null,
          h('h2', { class: 'detail__title' + (r.kind === 'cancelled' ? ' is-struck' : ''), text: r.title }),
          meta,
          h('p', { class: 'detail__where', text: where })),
        closeBtn));

    var grid = h('div', { class: 'detail__grid' });
    box.appendChild(grid);

    if (r.kind === 'cancelled') {
      grid.appendChild(h('div', { class: 'detail__col' }, h('h3', { text: '취소 사유' }), h('p', { class: 'prose', text: r.reason }),
        h('p', { class: 'quiet', text: '취소한 요구사항은 진척 계산에서 뺍니다.' })));
      return box;
    }

    /* 다음 조치 */
    var colA = h('div', { class: 'detail__col detail__col--wide' }, h('h3', { text: r.status === 'done' ? '업무' : '다음 조치' }));
    if (r.kind === 'later' && r.raw.note) colA.appendChild(h('p', { class: 'prose', text: r.raw.note }));
    if (r.raw.tasks.length) {
      var ul = h('ul', { class: 'tasks' });
      r.raw.tasks.forEach(function (t) { ul.appendChild(task(t, r)); });
      colA.appendChild(ul);
    } else if (r.kind !== 'later' && !r.raw.hidden_tasks) colA.appendChild(h('p', { class: 'quiet', text: '등록된 업무가 없습니다.' }));
    if (r.raw.hidden_tasks) colA.appendChild(h('p', { class: 'quiet', text: '열람 제한 업무 ' + r.raw.hidden_tasks + '건' }));
    if (r.since) colA.appendChild(h('p', { class: 'quiet', text: '마지막 확인 이후 변경 ' + r.since.count + '건 · ' + r.since.headline }));
    grid.appendChild(colA);

    /* 검증 */
    var live = r.raw.stages.some(function (s) { return s.state !== 'na'; });
    if (live || (r.sample && r.sample.checks.length)) {
      var colB = h('div', { class: 'detail__col' }, h('h3', { text: '검증' }));
      if (live) {
        var prev = {};
        r.raw.tasks.forEach(function (t) {
          t.stages.forEach(function (s) { if (s.previous) prev[s.key] = s.previous; });
        });
        var rowFor = function (s, i) {
          var txt = s.state === 'na' ? '해당 없음' : s.state === 'part' ? '일부 통과' : STAGES[i][s.state];
          var row = h('div', { class: 'stage stage--' + s.state },
            h('dt', { text: STAGES[i].label }), h('dd', { text: txt }));
          if (prev[s.key]) row.appendChild(h('dd', { class: 'stage__prev', text: '종전 기준 ' + prev[s.key].version + '차 결과(' + prev[s.key].text + ') · 효력 없음' }));
          return row;
        };
        colB.appendChild(h('p', { class: 'grouplabel', text: '구현자 보고' }));
        colB.appendChild(h('dl', { class: 'stages' }, rowFor(r.raw.stages[0], 0)));
        colB.appendChild(h('p', { class: 'grouplabel', text: '구현자가 아닌 사람의 확인' }));
        colB.appendChild(h('dl', { class: 'stages' }, r.raw.stages.slice(1).map(function (s, i) { return rowFor(s, i + 1); })));
      }
      if (r.sample && r.sample.checks.length) {
        colB.appendChild(h('p', { class: 'grouplabel', text: '검증 종류별 확인 건수' }));
        var cl = h('ul', { class: 'checks' });
        r.sample.checks.forEach(function (c) {
          var open = c.need - c.pass - c.fail, none = c.pass + c.fail === 0;
          var cells = h('span', { class: 'cells', 'aria-hidden': 'true' });
          for (var i = 0; i < c.need; i++) cells.appendChild(h('i', { class: i < c.pass ? 'is-pass' : i < c.pass + c.fail ? 'is-fail' : '' }));
          var words = none ? '필요 ' + c.need + '건 중 확인 0건'
            : '필요 ' + c.need + '건 중 통과 ' + c.pass + '건' + (c.fail ? ', 실패 ' + c.fail + '건' : '') + (open > 0 ? ', 미확인 ' + open + '건' : '');
          cl.appendChild(h('li', { class: 'check' + (none && r.raw.stages[0].state === 'pass' ? ' is-zero' : '') },
            h('span', { class: 'check__type', text: c.type }), cells,
            h('span', { class: 'check__words' + (c.fail ? ' has-fail' : ''), text: words })));
        });
        colB.appendChild(cl);
      }
      grid.appendChild(colB);
    }

    /* 결과: 이전 → 이후, 변경, 산출물, 후속 조치 */
    var sm = r.sample;
    if (sm) {
      var colC = h('div', { class: 'detail__col' });
      if (sm.followup) {
        colC.appendChild(h('h3', { text: '완료 후 후속 조치' }));
        colC.appendChild(h('p', { class: 'prose', text: sm.followup.text }));
        colC.appendChild(h('p', { class: 'quiet', text: '담당 ' + sm.followup.owner + ' · ' + sm.followup.state }));
      }
      if (sm.change) {
        colC.appendChild(h('h3', { text: '요구사항 변경' }));
        colC.appendChild(h('p', { class: 'prose' }, h('s', { text: sm.change.from }), h('br'), sm.change.to));
        colC.appendChild(h('p', { class: 'quiet', text: '변경 전에 받은 검증 결과는 효력 없음 · 재검증 필요' }));
      }
      if (sm.before || sm.after) {
        colC.appendChild(h('h3', { text: '이전 → 이후' }));
        colC.appendChild(h('dl', { class: 'ba' },
          h('div', null, h('dt', { text: '이전' }), h('dd', { text: sm.before })),
          h('div', null, h('dt', { text: '이후' }), h('dd', { text: sm.after }))));
      }
      colC.appendChild(h('h3', { text: '산출물' }));
      if (sm.deliverables && sm.deliverables.length) {
        colC.appendChild(h('ul', { class: 'deliverables' }, sm.deliverables.map(function (d) { return h('li', { text: d }); })));
      } else colC.appendChild(h('p', { class: 'quiet', text: '아직 없음' }));
      grid.appendChild(colC);
    }
    return box;
  }

  function task(t, r) {
    var my = r.myTasks[t.id] || null;
    var meNext = t.next_owner && t.next_owner.id === state.viewer;
    var li = h('li', { class: 'task' + (state.target === t.id ? ' is-target' : '') });
    if (t.next_owner) {
      li.appendChild(h('p', { class: 'task__who' },
        '다음 조치 담당자 ', h('strong', { class: meNext ? 'is-me' : null, text: meNext ? '나 · ' + t.next_owner.name : who(t.next_owner) })));
      li.appendChild(h('p', { class: 'task__next', text: t.next_action }));
    } else {
      li.appendChild(h('p', { class: 'task__who', text: '현재 상태' }));
      li.appendChild(h('p', { class: 'task__next', text: t.current_state }));
    }
    if (t.blocked_reason) li.appendChild(h('p', { class: 'task__block' }, h('strong', { text: '막힘 사유' }), ' ' + t.blocked_reason));
    if (my && my.kind === 'decision' && my.item.question) {
      li.appendChild(h('p', { class: 'task__ask' }, h('strong', { text: '결정 대기' }), ' ' + my.item.question + ' (선택지 ' + my.item.option_count + '개)'));
    }
    li.appendChild(h('p', { class: 'task__meta' },
      h('a', { href: '#', text: t.title, onclick: function (e) { e.preventDefault(); } }),
      ' · ' + STATUS[t.status] + ' · 업무 담당자 ' + (t.assignee ? t.assignee.name : '없음')));
    if (my) li.appendChild(h('a', { class: 'btn btn--primary', href: '#', text: my.kind === 'decision' ? '결정하기' : '업무 열기', onclick: function (e) { e.preventDefault(); } }));
    return li;
  }

  /* ---------- 시작 ---------- */
  var lastW = 0;
  window.addEventListener('resize', function () {
    if (!mapEl || mapEl.clientWidth === lastW) return;
    lastW = mapEl.clientWidth;
    layout();
  });
  window.addEventListener('hashchange', function () {
    var before = state.pid + state.viewer;
    readHash();
    if (before !== state.pid + state.viewer) { state.q = ''; }
    render(before !== state.pid + state.viewer);
    window.scrollTo(0, 0);
  });
  readHash();
  render(true);
})();
