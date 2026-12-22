/* Thread — 프로젝트 화면 시안. 규칙과 계산은 core.js(ThreadCore)에만 있고, 여기서는 읽어서 그리기만 한다. */
(function () {
  'use strict';
  var Core = window.ThreadCore;
  var STATUS = Core.STATUS;
  var ORDER = ['done', 'doing', 'blocked', 'hold', 'todo'];
  var STAGE = {};
  Core.STAGES.forEach(function (s) { STAGE[s.key] = s; });
  var VIEWERS = ['u_me', 'u_dev', 'ai_claude'];

  var ui = { pid: 'p1', viewer: 'u_me', filter: 'all', open: {}, drawn: '' };

  function get(path, viewer) {
    return Core.handle(Core.seed(), { method: 'GET', path: path, query: {}, userId: viewer }).body;
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function who(p) { return p ? p.name + '(' + p.team + ')' : ''; }

  /* ---------- 표식 ---------- */
  /* 표식은 두 가지뿐이다: 다른 사람이 확인함(초록 확인표), 문제 있음(빨강). 나머지는 글로 쓴다. */
  function sign(kind) {
    return kind === 'ok'
      ? '<svg class="sign sign--ok" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" class="d-ok"/><path d="M4.8 8.3l2.2 2.2 4.2-4.6" class="d-cut"/></svg>'
      : '<svg class="sign sign--bad" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" class="d-bad"/><path d="M5.4 5.4l5.2 5.2M10.6 5.4l-5.2 5.2" class="d-cut"/></svg>';
  }
  /* 예시 데이터(sample.js): core.js에 아직 없는 항목 */
  function smp(id) {
    var s = (window.ThreadSample || {})[ui.pid];
    return (s && s.reqs[id]) || null;
  }
  function implReported(r) { return r.stages.some(function (s) { return s.key === 'impl' && s.state === 'pass'; }); }
  /* 구현은 보고됐는데, 필요한 종류의 확인이 한 건도 없는 것 */
  function zeroChecks(r) {
    var s = smp(r.id);
    if (!s || r.status === 'done' || !implReported(r)) return [];
    return s.checks.filter(function (c) { return c.need > 0 && c.pass + c.fail === 0; });
  }
  function checkText(c) {
    if (c.pass + c.fail === 0) return c.need + '건 중 0건 확인';
    return c.need + '건 중 ' + c.pass + '건 통과' + (c.fail ? ', ' + c.fail + '건 실패' : '') + (c.need - c.pass - c.fail > 0 ? ', ' + (c.need - c.pass - c.fail) + '건 미확인' : '');
  }
  /* 요구사항 한 줄의 오른쪽: 판단이 필요할 때만 한 구절 */
  function confirmState(r) {
    var s = smp(r.id);
    if (r.status === 'done') return s && s.followup ? '<span class="confirm confirm--bad">' + sign('bad') + '완료 후 후속 조치 1건</span>' : '';
    var st = r.stages.filter(function (s) { return s.state !== 'na'; });
    var fail = st.filter(function (s) { return s.state === 'fail'; })[0];
    if (fail) return '<span class="confirm confirm--bad">' + sign('bad') + STAGE[fail.key].label + ' ' + STAGE[fail.key].fail + '</span>';
    var zero = zeroChecks(r);
    if (zero.length) return '<span class="confirm confirm--bad">' + sign('bad') + esc(zero.map(function (c) { return c.type; }).join(', ')) + ' 검증 0건</span>';
    var impl = st.filter(function (s) { return s.key === 'impl'; })[0];
    if (!impl || impl.state !== 'pass') return '';
    var next = st.filter(function (s) { return s.key !== 'impl' && s.state !== 'pass'; })[0];
    if (!next) return '';
    return '<span class="confirm">' + STAGE.impl.pass + ' · ' + STAGE[next.key].label + ' ' + stageText(next.key, next.state) + '</span>';
  }
  function stageText(key, state) {
    if (state === 'part') return '일부만 ' + STAGE[key].pass;
    return STAGE[key][state] || '';
  }

  /* ---------- 틀: 프로젝트 목록, 보는 사람 ---------- */
  function renderFrame(home) {
    var mine = {};
    home.decisions.concat(home.handoffs).forEach(function (t) {
      mine[t.project.id] = (mine[t.project.id] || 0) + 1;
    });
    var list = home.projects.slice().sort(function (a, b) { return a.id < b.id ? -1 : 1; });
    document.getElementById('projects').innerHTML = list.map(function (p) {
      var n = mine[p.id] || 0;
      return '<li><a href="#' + p.id + '"' + (p.id === ui.pid ? ' aria-current="page"' : '') + '>' +
        '<span class="pname">' + esc(p.name) + '</span>' +
        (n ? '<span class="badge">처리할 업무 ' + n + '건</span>' : '') + '</a></li>';
    }).join('');
    var names = {};
    get('projects/p1', 'u_me').members.forEach(function (m) { names[m.id] = m.name; });
    document.getElementById('viewer').innerHTML = '<span class="viewer-label">보는 사람</span>' +
      VIEWERS.map(function (id) {
        return '<button type="button" class="vbtn" data-viewer="' + id + '" aria-pressed="' + (id === ui.viewer) + '">' + esc(names[id] || id) + '</button>';
      }).join('');
  }

  /* ---------- 본문 ---------- */
  function render() {
    var home = get('home', ui.viewer);
    var p = get('projects/' + ui.pid, ui.viewer);
    renderFrame(home);
    document.title = p.name + ' · Thread';

    var mineKind = {};
    home.decisions.forEach(function (t) { if (t.project.id === p.id) mineKind[t.id] = '결정 대기'; });
    home.handoffs.forEach(function (t) { if (t.project.id === p.id && !mineKind[t.id]) mineKind[t.id] = '인계받은 업무'; });
    var changed = {};
    (home.since.requirements || []).forEach(function (c) { if (c.project.id === p.id) changed[c.requirement.id] = c; });

    var reqs = [];
    p.milestones.forEach(function (m) { m.requirements.forEach(function (r) { reqs.push(r); }); });
    var count = {};
    reqs.forEach(function (r) { count[r.status] = (count[r.status] || 0) + 1; });
    var changedN = reqs.filter(function (r) { return changed[r.id]; }).length;
    if (ui.filter !== 'all' && ui.filter !== 'changed' && !count[ui.filter]) ui.filter = 'all';
    if (ui.filter === 'changed' && !changedN) ui.filter = 'all';
    function shown(r) {
      return ui.filter === 'all' || (ui.filter === 'changed' ? !!changed[r.id] : r.status === ui.filter);
    }

    /* 판단이 필요한 요구사항: 내 처리할 업무가 있거나, 막혔거나, 검증에 실패한 것 */
    function failed(r) { return r.stages.filter(function (s) { return s.state === 'fail'; })[0]; }
    function hasMine(r) { return r.tasks.some(function (t) { return mineKind[t.id]; }); }
    var judge = reqs.filter(function (r) {
      var s = smp(r.id);
      return hasMine(r) || r.status === 'blocked' || failed(r) || zeroChecks(r).length || (s && (s.change || (s.followup && r.status === 'done')));
    });
    judge.sort(function (a, b) { return (hasMine(b) ? 1 : 0) - (hasMine(a) ? 1 : 0); });
    var judgeHtml = judge.map(function (r) {
      var lines = '';
      var s = smp(r.id);
      var f = failed(r);
      var why = [];
      if (f) why.push(STAGE[f.key].label + ' ' + STAGE[f.key].fail);
      if (s && s.change) why.push('요구사항 변경으로 재검증 필요');
      zeroChecks(r).forEach(function (c) { why.push(c.type + ' 검증 ' + c.need + '건 중 0건 확인'); });
      if (why.length) lines += '<p class="note note--block"><span class="note-label">' + esc(why.join(' · ')) + '</span></p>';
      r.tasks.filter(function (t) { return t.status === 'blocked' && t.blocked_reason; }).forEach(function (t) {
        lines += '<p class="note note--block"><span class="note-label">막힘 사유</span><span class="note-text">' + esc(t.blocked_reason) + '</span></p>';
      });
      if (s && s.followup && r.status === 'done') lines += '<p class="note note--block"><span class="note-label">완료 후 후속 조치</span><span class="note-text">' + esc(s.followup.text) + '</span></p>';
      r.tasks.filter(function (t) { return mineKind[t.id]; }).forEach(function (t) {
        lines += '<p class="note note--mine"><span class="tag-mine">' + mineKind[t.id] + '</span><a class="note-text" href="#' + p.id + '" data-jump="' + t.id + '">' + esc(t.next_action) + '</a></p>';
      });
      return '<li class="jitem"><button type="button" class="jhead" data-req="' + r.id + '"><span class="jtitle">' + esc(r.title) + '</span>' +
        '<svg class="chev" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 2v7.5M2.5 6.2L6 9.7l3.5-3.5"/></svg></button>' + lines + '</li>';
    }).join('');
    var judgeBox = judge.length
      ? '<section class="judge" aria-labelledby="judge-h"><h2 id="judge-h">판단이 필요한 요구사항 ' + judge.length + '개</h2><ul>' + judgeHtml + '</ul></section>'
      : '<p class="judge-none">판단이 필요한 요구사항 없음</p>';

    /* 진척 막대: 완료한 요구사항의 몫만 채운다 */
    var pct = p.progress.total ? Math.round(p.progress.done / p.progress.total * 1000) / 10 : 0;
    var bar = '<span class="bar-fill" style="width:' + pct + '%"></span>';
    var pace = p.pace;
    var left = '요구사항 ' + p.progress.total + '개 중 ' + p.progress.done + '개 완료';
    var msList = p.progress.milestones;
    var cur = msList.map(function (x) { return x.state; }).indexOf('current');
    var where = cur >= 0 ? '중간 목표 ' + msList.length + '개 중 ' + (cur + 1) + '번째 진행 중' : '';
    if (where) left += ' <span class="eta">' + where + '</span>';
    if (pace.eta_days != null && pace.remaining > 0) left += ' <span class="eta">최근 ' + pace.window_days + '일 속도로는 약 ' + pace.eta_days + '일 뒤 모두 완료</span>';

    /* 걸러 보기 */
    var chips = '<button type="button" class="chip" data-filter="all" aria-pressed="' + (ui.filter === 'all') + '">전체</button>' +
      ORDER.filter(function (s) { return count[s]; }).map(function (s) {
        return '<button type="button" class="chip chip--' + s + '" data-filter="' + s + '" aria-pressed="' + (ui.filter === s) + '">' + STATUS[s] + ' <span class="n">' + count[s] + '개</span></button>';
      }).join('') +
      (changedN ? '<button type="button" class="chip chip--changed" data-filter="changed" aria-pressed="' + (ui.filter === 'changed') + '">마지막 확인 이후 변경 <span class="n">' + changedN + '개</span></button>' : '');

    /* 노선 */
    var line = p.milestones.map(function (m) {
      var pm = p.progress.milestones.filter(function (x) { return x.id === m.id; })[0] || {};
      var rows = m.requirements.filter(shown);
      var tag = pm.state === 'done' ? '<span class="ms-tag ms-tag--done">완료</span>' : pm.state === 'current' ? '<span class="ms-tag ms-tag--now">현재 중간 목표</span>' : '';
      var inner = '<span class="node" aria-hidden="true"></span><span class="ms-text">' + esc(m.title) + tag + '</span>';
      return '<li class="ms ms--' + pm.state + (rows.length ? '' : ' ms--empty') + '"><h2 class="ms-title">' + inner + '</h2>' +
        (rows.length ? '<ol class="reqs">' + rows.map(function (r) { return reqRow(r, mineKind, changed); }).join('') + cancelledRows(m.id) + '</ol>' : '') +
        '</li>';
    }).join('');

    var later = p.later && p.later.length ? '<section class="later"><button type="button" class="btn btn--quiet" data-later aria-expanded="' + !!ui.open.__later + '" aria-controls="later-list">' +
      chev() + '후순위 요구사항 ' + p.later.length + '개</button>' +
      '<ul id="later-list"' + (ui.open.__later ? '' : ' hidden') + '>' + p.later.map(function (r) {
        return '<li><span class="later-title">' + esc(r.title) + '</span>' + (r.note ? '<span class="later-note">' + esc(r.note) + '</span>' : '') + '</li>';
      }).join('') + '</ul></section>' : '';

    var animate = ui.drawn !== p.id + ui.viewer;
    ui.drawn = p.id + ui.viewer;
    var main = document.getElementById('main');
    main.className = animate ? 'is-drawing' : '';
    main.innerHTML =
      '<header class="head">' +
        '<h1>' + esc(p.name) + '</h1>' +
        '<p class="goal">' + esc(p.goal) + '</p>' +
        '<div class="span">' +
          '<div class="span-ends"><span>' + esc(p.start) + '</span><strong>' + esc(p.finish) + '</strong></div>' +
          '<div class="bar" role="img" aria-label="요구사항 ' + p.progress.total + '개 중 ' + p.progress.done + '개 완료">' + bar + '</div>' +
          '<p class="left">' + left + '</p>' +
        '</div>' +
      '</header>' + judgeBox +
      ((window.ThreadSample || {})[p.id] ? '<p class="sample-note">예시 데이터: 검증 종류별 건수, 산출물, 이전 → 이후, 완료 후 후속 조치, 요구사항 변경, 취소한 요구사항. 나머지는 실제 기록에서 계산한 값이다.</p>' : '') +
      '<section class="route" aria-label="중간 목표와 요구사항">' +
        '<div class="filters" role="group" aria-label="상태로 걸러 보기">' + chips + '</div>' +
        '<ol class="line">' + line + '</ol>' +
        later +
      '</section>';
  }

  function chev() { return '<svg class="chev" viewBox="0 0 12 12" aria-hidden="true"><path d="M4 2.5L7.5 6 4 9.5"/></svg>'; }

  function cancelledRows(mid) {
    var s = (window.ThreadSample || {})[ui.pid];
    if (!s || ui.filter !== 'all') return '';
    return s.cancelled.filter(function (x) { return x.milestone === mid; }).map(function (x) {
      var open = !!ui.open[x.id];
      return '<li class="req req--cancelled' + (open ? ' is-open' : '') + '" id="req-' + x.id + '">' +
        '<button type="button" class="req-row" aria-expanded="' + open + '" aria-controls="body-' + x.id + '" data-toggle="' + x.id + '">' +
        '<span class="st">취소</span><span class="req-title">' + esc(x.title) + '</span><span class="confirm">진척 계산에서 제외</span>' + chev() + '</button>' +
        '<div class="req-body" id="body-' + x.id + '"' + (open ? '' : ' inert') + '><div class="tasks"><dl class="detail"><div class="fact"><dt>취소 사유</dt><dd>' + esc(x.reason) + '</dd></div></dl></div></div></li>';
    }).join('');
  }

  function detailBlock(r) {
    var s = smp(r.id);
    if (!s) return '';
    var h = '';
    if (s.change) h += '<div class="fact fact--block"><dt>요구사항 변경</dt><dd><span class="was">' + esc(s.change.from) + '</span> → <b>' + esc(s.change.to) + '</b><br>변경 전 기준의 검증 결과는 효력 없음. 재검증 필요</dd></div>';
    if (s.followup && r.status === 'done') h += '<div class="fact fact--block"><dt>완료 후 후속 조치</dt><dd>' + esc(s.followup.text) + '<br><b class="owner">' + esc(s.followup.owner) + '</b>' + esc(s.followup.state) + '</dd></div>';
    h += '<div class="fact"><dt>이전 → 이후</dt><dd>' + esc(s.before) + ' → <b>' + esc(s.after) + '</b></dd></div>';
    if (s.checks.length) {
      var zero = zeroChecks(r);
      h += '<div class="fact"><dt>종류별 검증</dt><dd><ul class="checks">' + s.checks.map(function (c) {
        var bad = c.fail > 0 || zero.indexOf(c) >= 0;
        var ok = c.pass === c.need;
        return '<li class="' + (bad ? 'is-bad' : ok ? 'is-ok' : '') + '">' + (bad ? sign('bad') : ok ? sign('ok') : '') + '<span class="check-type">' + esc(c.type) + '</span><span>' + checkText(c) + '</span></li>';
      }).join('') + '</ul><span class="hint">구현자가 아닌 사람이 기록한 확인만 센다</span></dd></div>';
    }
    h += '<div class="fact"><dt>산출물 ' + s.deliverables.length + '건</dt><dd>' + (s.deliverables.length ? esc(s.deliverables.join(' · ')) : '아직 없음') + '</dd></div>';
    return '<dl class="detail">' + h + '</dl>';
  }

  function reqRow(r, mineKind, changed) {
    var open = !!ui.open[r.id];
    var notes = '';
    if (ui.filter === 'changed' && changed[r.id]) {
      notes += '<p class="note"><span class="note-label">변경</span><span class="note-text">' + esc(changed[r.id].headline) + '</span></p>';
    }

    var body = r.tasks.map(function (t) { return taskBlock(t, mineKind); }).join('');
    if (r.hidden_tasks) body += '<li class="task task--hidden">열람 제한 업무 ' + r.hidden_tasks + '건</li>';
    if (!r.tasks.length && !r.hidden_tasks) body = '<li class="task task--hidden">등록된 업무 없음</li>';

    return '<li class="req req--' + r.status + (open ? ' is-open' : '') + '" id="req-' + r.id + '">' +
      '<button type="button" class="req-row" aria-expanded="' + open + '" aria-controls="body-' + r.id + '" data-toggle="' + r.id + '">' +
        '<span class="st">' + (r.status === 'done' ? sign('ok') : r.status === 'blocked' ? sign('bad') : '') + STATUS[r.status] + '</span>' +
        '<span class="req-title">' + esc(r.title) + '</span>' +
        confirmState(r) + chev() +
      '</button>' +
      (notes ? '<div class="notes">' + notes + '</div>' : '') +
      '<div class="req-body" id="body-' + r.id + '"' + (open ? '' : ' inert') + '><div class="tasks">' + detailBlock(r) + '<ul>' + body + '</ul></div></div>' +
      '</li>';
  }

  function taskBlock(t, mineKind) {
    var facts = '';
    if (t.blocked_reason) facts += '<div class="fact' + (t.status === 'blocked' ? ' fact--block' : '') + '"><dt>' + (t.status === 'blocked' ? '막힘 사유' : '사유') + '</dt><dd>' + esc(t.blocked_reason) + '</dd></div>';
    if (t.next_action) {
      var mineTag = mineKind[t.id] ? '<span class="tag-mine">' + mineKind[t.id] + '</span>' : '<b class="owner">' + esc(who(t.next_owner)) + '</b>';
      facts += '<div class="fact"><dt>다음 조치</dt><dd>' + mineTag + '<span>' + esc(t.next_action) + '</span></dd></div>';
    }
    var stages = t.stages.map(function (s) {
      var by = s.key === 'impl' && s.state === 'pass' && t.assignee ? '<span class="by">' + esc(t.assignee.name) + ' 보고</span>' : '';
      var ic = s.state === 'fail' ? sign('bad') : (s.state === 'pass' && s.key !== 'impl') ? sign('ok') : '';
      return '<li class="stage stage--' + s.state + '">' + ic + (s.text.indexOf(s.label) === 0 ? '' : '<span class="stage-name">' + esc(s.label) + '</span>') + '<span class="stage-text">' + esc(s.text) + '</span>' + by + '</li>';
    }).join('');
    return '<li class="task task--' + t.status + (mineKind[t.id] ? ' task--mine' : '') + '" id="task-' + t.id + '">' +
      '<div class="task-head"><span class="st">' + STATUS[t.status] + '</span><a class="task-title" href="#' + ui.pid + '">' + esc(t.title) + '</a></div>' +
      (facts ? '<dl class="facts">' + facts + '</dl>' : '') +
      '<ul class="stages">' + stages + '</ul>' +
      '</li>';
  }

  /* ---------- 동작 ---------- */
  var calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  function scrollToEl(el) {
    el.scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth', block: 'center' });
  }
  function flash(el) {
    el.classList.remove('is-flash');
    void el.offsetWidth;
    el.classList.add('is-flash');
  }
  function jumpTasks(ids) {
    var p = get('projects/' + ui.pid, ui.viewer);
    ui.filter = 'all';
    p.milestones.forEach(function (m) {
      m.requirements.forEach(function (r) {
        if (r.tasks.some(function (t) { return ids.indexOf(t.id) >= 0; })) { ui.open[r.id] = true; }
      });
    });
    render();
    var first = null;
    ids.forEach(function (id) {
      var el = document.getElementById('task-' + id);
      if (!el) return;
      first = first || el;
      flash(el);
    });
    if (first) {
      scrollToEl(first);
      var link = first.querySelector('.task-title');
      if (link) link.focus({ preventScroll: true });
    }
  }
  function jumpReq(id) {
    ui.filter = 'all';
    ui.open[id] = true;
    render();
    var el = document.getElementById('req-' + id);
    if (!el) return;
    scrollToEl(el);
    flash(el);
    el.querySelector('.req-row').focus({ preventScroll: true });
  }

  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-toggle],[data-filter],[data-jump],[data-req],[data-viewer],[data-later],.task-title');
    if (!t) return;
    if (t.dataset.toggle) {
      var id = t.dataset.toggle;
      ui.open[id] = !ui.open[id];
      var li = document.getElementById('req-' + id);
      li.classList.toggle('is-open', ui.open[id]);
      t.setAttribute('aria-expanded', String(!!ui.open[id]));
      var body = document.getElementById('body-' + id);
      if (ui.open[id]) body.removeAttribute('inert'); else body.setAttribute('inert', '');
    } else if (t.dataset.filter) {
      ui.filter = t.dataset.filter;
      render();
      var again = document.querySelector('[data-filter="' + ui.filter + '"]');
      if (again) again.focus();
    } else if (t.dataset.jump) {
      e.preventDefault();
      jumpTasks(t.dataset.jump.split(','));
    } else if (t.dataset.req) {
      e.preventDefault();
      jumpReq(t.dataset.req);
    } else if (t.dataset.viewer) {
      ui.viewer = t.dataset.viewer;
      ui.open = {};
      ui.filter = 'all';
      render();
      var vb = document.querySelector('[data-viewer="' + ui.viewer + '"]');
      if (vb) vb.focus();
    } else if (t.hasAttribute('data-later')) {
      ui.open.__later = !ui.open.__later;
      t.setAttribute('aria-expanded', String(!!ui.open.__later));
      document.getElementById('later-list').hidden = !ui.open.__later;
    } else if (t.classList.contains('task-title')) {
      e.preventDefault(); /* 이 시안에는 업무 상세 화면이 없다 */
    }
  });

  function route() {
    var m = /^#(p\d+)(?:@([a-z_]+))?/.exec(location.hash || '');
    var pid = m ? m[1] : 'p1';
    var ids = get('home', ui.viewer).projects.map(function (x) { return x.id; });
    if (ids.indexOf(pid) < 0) pid = 'p1';
    if (m && m[2] && VIEWERS.indexOf(m[2]) >= 0) ui.viewer = m[2];
    if (pid !== ui.pid) { ui.open = {}; ui.filter = 'all'; }
    ui.pid = pid;
    render();
  }
  window.addEventListener('hashchange', function () { route(); window.scrollTo(0, 0); });
  route();
})();
