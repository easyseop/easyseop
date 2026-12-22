/* Thread 프로젝트 화면 — 노선도.
   규칙은 core.js에만 있다. 여기서는 core.js가 돌려준 값을 읽어 그리기만 한다.
   sample.js의 값(예시 데이터)은 화면에서 점선 테두리로 구분한다. */
(function () {
  'use strict';

  var Core = window.ThreadCore;
  var Sample = window.ThreadSample || {};
  var store = Core.seed();
  var VIEWERS = ['u_me', 'u_dev', 'ai_claude'];
  var STAGES = Core.STAGES;
  var STATUS = Core.STATUS;

  var ui = { project: 'p1', viewer: 'u_me', filter: 'all', query: '', open: {}, laterOpen: false, drawn: false };

  function get(path) {
    return Core.handle(store, { method: 'GET', path: path, query: {}, userId: ui.viewer });
  }

  /* ---------- 작은 도구 ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function who(p) { return p ? p.name + (p.team ? '(' + p.team + ')' : '') : ''; }
  function stageLabel(key) { return (STAGES.filter(function (s) { return s.key === key; })[0] || {}).label || key; }
  function stageText(key, state) {
    if (state === 'na') return '해당 없음';
    if (state === 'part') return '일부만 통과';
    var def = STAGES.filter(function (s) { return s.key === key; })[0] || {};
    return def[state] || '미실시';
  }

  /* ---------- 요구사항 한 개를 화면용으로 읽는다 ---------- */
  function readRequirement(r, sample, mine, changedTasks) {
    var s = (sample && sample.reqs && sample.reqs[r.id]) || null;
    var stage = {};
    r.stages.forEach(function (x) { stage[x.key] = x.state; });
    var issues = [];

    var decisionTask = r.tasks.filter(function (t) { return t.decision_open; })[0];
    if (decisionTask) issues.push({ label: '결정 대기', text: '결정할 사람: ' + who(decisionTask.next_owner) });

    var failed = [];
    r.tasks.forEach(function (t) { (t.failing || []).forEach(function (f) { if (failed.indexOf(f) < 0) failed.push(f); }); });
    if (!failed.length) r.stages.forEach(function (x) { if (x.state === 'fail') failed.push(stageLabel(x.key) + ' 실패'); });
    failed.forEach(function (f) { issues.push({ label: f, text: '현행 기준으로 통과하지 못했다' }); });

    var redo = [];
    r.tasks.forEach(function (t) { (t.redo || []).forEach(function (f) { if (redo.indexOf(f) < 0) redo.push(f); }); });
    redo.forEach(function (f) { issues.push({ label: '재검증 필요', text: f }); });

    var blockedTask = r.tasks.filter(function (t) { return t.status === 'blocked' && t.blocked_reason; })[0];
    if (r.status === 'blocked') issues.push({ label: '막힘', text: blockedTask ? blockedTask.blocked_reason : '' });

    if (s && s.change) issues.push({ label: '요구사항 변경', text: '변경 전에 받은 검증은 효력 없음', sample: true });

    var unconfirmed = r.status !== 'done' && stage.impl === 'pass' && stage.func === 'none';
    if (unconfirmed) issues.push({ label: '구현자만 완료 보고', text: '구현자가 아닌 사람이 확인한 기록이 없다' });

    if (s && s.checks && stage.impl === 'pass' && !unconfirmed) {
      s.checks.forEach(function (c) {
        if (c.need > 0 && c.pass + c.fail === 0) issues.push({ label: c.type + ' 확인 0건', text: '필요한 ' + c.need + '건 중 확인한 것이 없다', sample: true });
      });
    }
    if (s && s.followup) issues.push({ label: '완료 후 후속 조치', text: s.followup.state, sample: true });

    var mineTasks = r.tasks.filter(function (t) { return mine[t.id]; });
    var holdTask = r.tasks.filter(function (t) { return t.status === 'hold'; })[0];
    var changed = r.tasks.some(function (t) { return changedTasks[t.id]; });

    /* 진행 중이고 문제가 없을 때만: 어디까지 확인됐는지 한마디 */
    var reached = '';
    if (r.status === 'doing' && !issues.length) {
      ['deploy', 'field', 'func', 'impl'].some(function (k) {
        if (stage[k] === 'pass') { reached = stageLabel(k) + (k === 'impl' ? ' 완료' : k === 'deploy' ? ' 완료' : '까지 통과'); return true; }
        return false;
      });
    }
    return {
      r: r, s: s, stage: stage, issues: issues, urgent: !!(decisionTask || failed.length || redo.length), mine: mineTasks, changed: changed, reached: reached,
      blockedReason: r.status === 'blocked' && blockedTask ? blockedTask.blocked_reason : '',
      holdReason: r.status === 'hold' ? ((holdTask && holdTask.blocked_reason) || r.note || '') : '',
      nextTask: r.tasks.filter(function (t) { return t.next_owner && t.next_action && t.status !== 'done'; })[0] || null
    };
  }

  function matches(v) {
    var q = ui.query.trim().toLowerCase();
    if (q) {
      var hay = v.r.title + ' ' + v.r.tasks.map(function (t) { return t.title; }).join(' ');
      if (hay.toLowerCase().indexOf(q) < 0) return false;
    }
    if (ui.filter === 'issue') return v.issues.length > 0;
    if (ui.filter === 'mine') return v.mine.length > 0;
    if (ui.filter === 'done') return v.r.status === 'done';
    if (ui.filter === 'changed') return v.changed;
    return true;
  }

  /* ---------- 그리기 ---------- */
  function renderFrame(home) {
    var nav = document.getElementById('projects');
    nav.innerHTML = home.projects.map(function (p) {
      var cur = p.id === ui.project;
      return '<a href="#' + p.id + '"' + (cur ? ' aria-current="page"' : '') + '>' +
        '<span class="p-name">' + esc(p.name) + '</span>' +
        '<span class="p-meta">' + p.progress.total + '개 중 ' + p.progress.done + '개 완료</span></a>';
    }).join('');
    var sel = document.getElementById('viewer');
    if (!sel.options.length) {
      sel.innerHTML = VIEWERS.map(function (id) {
        var m = Core.handle(store, { method: 'GET', path: 'home', query: {}, userId: id }).body.me;
        return '<option value="' + id + '">' + esc(m ? who(m) : id) + '</option>';
      }).join('');
      sel.addEventListener('change', function () { ui.viewer = sel.value; ui.open = {}; ui.filter = 'all'; ui.drawn = false; render(); });
    }
    sel.value = ui.viewer;
  }

  function tag(issue) {
    return '<span class="tag' + (issue.sample ? ' is-sample' : '') + '">' + esc(issue.label) + '</span>';
  }

  function stopRow(v, trav) {
    var r = v.r, open = !!ui.open[r.id];
    var right = '';
    if (v.issues.length) {
      right += tag(v.issues[0]);
      if (v.issues.length > 1) right += '<span class="more">외 ' + (v.issues.length - 1) + '건</span>';
    }
    if (r.status !== 'blocked' || !v.issues.length) {
      right += '<span class="state">' + esc(STATUS[r.status]) + (v.reached ? ' · ' + esc(v.reached) : '') + '</span>';
    }
    var lines = '';
    if (v.blockedReason) lines += '<span class="why"><b>막힘 사유</b>' + esc(v.blockedReason) + '</span>';
    else if (v.holdReason) lines += '<span class="why"><b>사유</b>' + esc(v.holdReason) + '</span>';
    else if (v.urgent && r.status !== 'done' && v.nextTask && !v.mine.length) {
      lines += '<span class="why"><b>다음 조치</b>' + esc(v.nextTask.next_owner.name) + ' — ' + esc(v.nextTask.next_action) + '</span>';
    }
    if (v.mine.length) {
      lines += '<span class="why is-mine"><b class="me">내 차례</b>' + esc(v.mine[0].next_action) +
        (v.mine.length > 1 ? ' 외 ' + (v.mine.length - 1) + '건' : '') + '</span>';
    }
    var cls = 'row stop' + (trav ? ' trav' : '') + (v.issues.length ? ' has-issue' : '') + (r.status === 'done' ? ' is-done' : '') + (open ? ' is-open' : '');
    return '<li class="' + cls + '" id="stop-' + r.id + '">' +
      '<span class="mark" aria-hidden="true"></span>' +
      '<button type="button" class="stop-head" aria-expanded="' + open + '" aria-controls="detail-' + r.id + '" data-open="' + r.id + '">' +
        '<span class="stop-top"><span class="stop-name">' + esc(r.title) + '</span>' +
        '<span class="stop-right">' + right + '<span class="chev" aria-hidden="true"></span></span></span>' +
        lines +
      '</button>' +
      (open ? detail(v) : '') +
    '</li>';
  }

  function detail(v) {
    var r = v.r, s = v.s, h = '';
    h += '<div class="detail" id="detail-' + r.id + '">';

    if (v.issues.length) {
      h += '<section class="d-sec d-issues"><h4>확인이 필요한 것 ' + v.issues.length + '건</h4><ul>' +
        v.issues.map(function (i) { return '<li>' + tag(i) + '<span>' + esc(i.text) + '</span></li>'; }).join('') + '</ul></section>';
    }
    if (s && (s.before || s.after)) {
      h += '<section class="d-sec is-sample"><h4>이전 → 이후</h4><p class="ba"><span>' + esc(s.before) + '</span><i class="arrow" aria-hidden="true"></i><strong>' + esc(s.after) + '</strong></p>';
      if (s.change) h += '<p class="chg"><b>요구사항 변경</b>' + esc(s.change.from) + ' → ' + esc(s.change.to) + '</p>';
      h += '</section>';
    }

    h += '<section class="d-sec"><h4>검증</h4><ol class="stages">' + r.stages.map(function (x) {
      return '<li class="st-' + x.state + '"><span>' + esc(stageLabel(x.key)) + '</span><b>' + esc(stageText(x.key, x.state)) + '</b></li>';
    }).join('') + '</ol>';
    if (s && s.checks && s.checks.length) {
      h += '<ul class="checks is-sample">' + s.checks.map(function (c) {
        var n = c.pass + c.fail;
        var res = n === 0 ? '<b class="zero">확인 0건</b>' : '통과 ' + c.pass + '건' + (c.fail ? ' · <b class="zero">실패 ' + c.fail + '건</b>' : '');
        return '<li><span>' + esc(c.type) + '</span><span>필요한 ' + c.need + '건 중 ' + res + '</span></li>';
      }).join('') + '</ul><p class="hint">구현자가 아닌 사람이 남긴 확인만 센다.</p>';
    }
    h += '</section>';

    h += '<section class="d-sec"><h4>업무 ' + r.tasks.length + '건</h4>';
    if (r.tasks.length) {
      h += '<ul class="tasks">' + r.tasks.map(function (t) {
        var mine = v.mine.indexOf(t) >= 0;
        var x = '<li' + (mine ? ' class="is-mine"' : '') + '><div class="t-top"><a href="#" data-task="' + t.id + '">' + esc(t.title) + '</a><span class="state">' + esc(STATUS[t.status]) + '</span></div>';
        if (t.blocked_reason && (t.status === 'blocked' || t.status === 'hold')) x += '<p><b>' + (t.status === 'blocked' ? '막힘 사유' : '사유') + '</b>' + esc(t.blocked_reason) + '</p>';
        if (t.next_action && t.next_owner) x += '<p><b>다음 조치</b>' + (mine ? '<span class="me">내 차례</span>' : esc(who(t.next_owner)) + ' — ') + esc(t.next_action) + '</p>';
        else x += '<p><b>업무 담당자</b>' + esc(who(t.assignee)) + '</p>';
        return x + '</li>';
      }).join('') + '</ul>';
    } else if (!r.hidden_tasks) {
      h += '<p class="hint">아직 등록된 업무가 없다.</p>';
    }
    if (r.hidden_tasks) h += '<p class="hint">열람 제한 업무 ' + r.hidden_tasks + '건</p>';
    h += '</section>';

    if (s && s.deliverables) {
      h += '<section class="d-sec is-sample"><h4>산출물 ' + s.deliverables.length + '건</h4>' +
        (s.deliverables.length ? '<ul class="files">' + s.deliverables.map(function (d) { return '<li>' + esc(d) + '</li>'; }).join('') + '</ul>' : '<p class="hint">아직 없다.</p>') + '</section>';
    }
    if (s && s.followup) {
      h += '<section class="d-sec is-sample"><h4>완료 후 후속 조치</h4><p class="fu">' + esc(s.followup.text) + '</p><p class="hint">담당 ' + esc(s.followup.owner) + ' · ' + esc(s.followup.state) + '</p></section>';
    }
    return h + '</div>';
  }

  function render() {
    var main = document.getElementById('main');
    var homeRes = get('home');
    var home = homeRes.body;
    renderFrame(home);
    var res = get('projects/' + ui.project);
    if (res.status !== 200) {
      main.innerHTML = '<div class="empty"><h1>이 프로젝트를 열람할 수 없습니다</h1><p>보는 사람을 바꾸거나 프로젝트 목록에서 다른 프로젝트를 고르십시오.</p></div>';
      return;
    }
    var p = res.body;
    var sample = Sample[p.id] || null;

    /* 내가 처리할 업무: 이 프로젝트 것만 */
    var mine = {}, todos = [];
    home.decisions.forEach(function (t) { if (t.project.id === p.id) { mine[t.id] = 'decision'; todos.push({ kind: '결정 대기', t: t }); } });
    home.handoffs.forEach(function (t) { if (t.project.id === p.id && !mine[t.id]) { mine[t.id] = 'handoff'; todos.push({ kind: '인계받은 업무', t: t }); } });
    var changedTasks = {};
    ((home.since && home.since.changes) || []).forEach(function (c) { if (c.project.id === p.id) changedTasks[c.task_id] = true; });

    var views = [], count = { all: 0, issue: 0, mine: 0, done: 0, changed: 0 };
    p.milestones.forEach(function (m) {
      m.requirements.forEach(function (r) {
        var v = readRequirement(r, sample, mine, changedTasks);
        v.m = m; views.push(v);
        count.all++; if (v.issues.length) count.issue++; if (v.mine.length) count.mine++;
        if (r.status === 'done') count.done++; if (v.changed) count.changed++;
      });
    });
    if (!count[ui.filter]) ui.filter = 'all';

    /* 지나온 구간: 처음부터 끊기지 않고 완료된 요구사항까지 */
    var travelled = 0;
    while (travelled < views.length && views[travelled].r.status === 'done') travelled++;
    var done = p.progress.done, total = p.progress.total, left = total - done;

    var h = '';
    h += '<header class="head"><div class="head-main"><h1>' + esc(p.name) + '</h1><p class="purpose">' + esc(p.goal) + '</p>';
    h += '<p class="sum">' + (left === 0 ? '목표 도달 · 요구사항 ' + total + '개 모두 완료'
      : '목표까지 요구사항 <b>' + left + '개</b> 남음 <span>' + total + '개 중 ' + done + '개 완료</span>') + '</p></div>';
    h += '<div class="todo"><h2>처리할 업무 ' + todos.length + '건</h2>';
    if (todos.length) {
      h += '<ul>' + todos.map(function (x) {
        return '<li><button type="button" class="jump" data-jump="' + x.t.requirement.id + '"><span class="me">' + x.kind + '</span><span class="jump-t">' + esc(x.t.requirement.title) + '</span><i class="arrow" aria-hidden="true"></i></button></li>';
      }).join('') + '</ul>';
    } else {
      h += '<p class="hint">이 프로젝트에서 지금 내가 처리할 업무는 없다.</p>';
    }
    h += '</div></header>';

    var chips = [['all', '전체'], ['issue', '확인 필요'], ['mine', '내 차례'], ['done', '완료'], ['changed', '마지막 확인 이후 변경']];
    h += '<div class="tools"><div class="chips" role="group" aria-label="요구사항 걸러 보기">' + chips.map(function (c) {
      var n = count[c[0]];
      return '<button type="button" class="chip" data-filter="' + c[0] + '" aria-pressed="' + (ui.filter === c[0]) + '"' + (n ? '' : ' disabled') + '>' + c[1] + ' <span>' + n + '</span></button>';
    }).join('') + '</div><label class="find"><span class="vh">요구사항 찾기</span><input type="search" id="q" placeholder="요구사항·업무 이름으로 찾기" value="' + esc(ui.query) + '" autocomplete="off"></label></div>';

    var shown = views.filter(matches);
    var filtered = ui.filter !== 'all' || ui.query.trim();
    if (filtered) {
      h += '<p class="shown" role="status">요구사항 ' + total + '개 중 ' + shown.length + '개 표시 <button type="button" class="link" data-reset>조건 지우기</button></p>';
    }

    /* 노선 */
    var idx = 0, hereDone = false, li = '';
    function here() {
      hereDone = true;
      return '<li class="row here"><span class="here-pill">현재 위치</span></li>';
    }
    li += '<li class="row term start' + (travelled > 0 || true ? ' trav' : '') + '"><span class="mark" aria-hidden="true"></span><span class="term-k">시작</span><span class="term-v">' + esc(p.start) + '</span></li>';
    p.milestones.forEach(function (m, mi) {
      var pm = p.progress.milestones[mi] || { done: 0, total: m.requirements.length };
      if (idx === travelled && !hereDone && travelled < views.length) li += here();
      var mTrav = idx < travelled;
      var visible = m.requirements.filter(function (r, k) { return matches(views[idx + k]); }).length;
      li += '<li class="row station' + (mTrav ? ' trav' : '') + (pm.total && pm.done === pm.total ? ' is-done' : '') + (filtered && !visible ? ' is-dim' : '') + '">' +
        '<span class="mark" aria-hidden="true"></span><h3>' + esc(m.title) + '</h3>' +
        '<span class="st-count">' + pm.total + '개 중 ' + pm.done + '개 완료</span></li>';
      m.requirements.forEach(function () {
        var v = views[idx];
        if (idx === travelled && !hereDone && idx > 0 && views[idx - 1].m === m) li += here();
        if (matches(v)) li += stopRow(v, idx < travelled);
        idx++;
      });
      if (sample && sample.cancelled && !filtered) {
        sample.cancelled.filter(function (c) { return c.milestone === m.id; }).forEach(function (c) {
          li += '<li class="row gone' + (idx <= travelled ? ' trav' : '') + '"><span class="gone-top"><span class="gone-t"><s>' + esc(c.title) + '</s><span class="why"><b>사유</b>' + esc(c.reason) + '</span></span><span class="tag is-sample is-quiet">취소 · 진척에서 제외</span></span></li>';
        });
      }
    });
    if (travelled === views.length && views.length) li += here();
    li += '<li class="row term goal' + (left === 0 ? ' trav is-done' : '') + '"><span class="mark" aria-hidden="true"></span><span class="term-k">목표</span><span class="term-v">' + esc(p.finish) + '</span></li>';

    h += '<ol class="route' + (ui.drawn ? '' : ' draw') + '" aria-label="시작부터 목표까지의 요구사항">' + li + '</ol>';
    if (filtered && !shown.length) h += '<p class="none">조건에 맞는 요구사항이 없다.</p>';

    if (p.later && p.later.length) {
      h += '<section class="later"><button type="button" class="later-head" aria-expanded="' + ui.laterOpen + '" data-later><span>후순위 요구사항 ' + p.later.length + '개</span><span class="hint">진척에 포함하지 않음</span><span class="chev" aria-hidden="true"></span></button>';
      if (ui.laterOpen) h += '<ul>' + p.later.map(function (r) { return '<li><span>' + esc(r.title) + '</span>' + (r.note ? '<span class="why"><b>사유</b>' + esc(r.note) + '</span>' : '') + '</li>'; }).join('') + '</ul>';
      h += '</section>';
    }
    if (sample) h += '<p class="sample-note"><span class="tag is-sample is-quiet">점선 테두리</span> 로 표시한 항목은 제품이 아직 저장하지 않는 정보를 미리 보이기 위한 <b>예시 데이터</b>다.</p>';

    var q = document.activeElement && document.activeElement.id === 'q';
    var pos = q ? document.activeElement.selectionStart : 0;
    main.innerHTML = h;
    if (q) { var el = document.getElementById('q'); el.focus(); el.setSelectionRange(pos, pos); }

    /* 지나온 선이 그려지는 움직임: 처음 한 번만 */
    if (!ui.drawn) {
      var rows = main.querySelectorAll('.route > .trav');
      var step = rows.length ? Math.min(70, 560 / rows.length) : 0;
      Array.prototype.forEach.call(rows, function (el, i) { el.style.setProperty('--d', Math.round(i * step) + 'ms'); });
      var hp = main.querySelector('.here');
      if (hp) hp.style.setProperty('--d', Math.round(rows.length * step) + 'ms');
      ui.drawn = true;
    }
    document.title = p.name + ' — Thread';
  }

  /* ---------- 동작 ---------- */
  function jumpTo(id) {
    ui.filter = 'all'; ui.query = ''; ui.open[id] = true;
    render();
    var el = document.getElementById('stop-' + id);
    if (!el) return;
    var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
    el.classList.add('flash');
    var btn = el.querySelector('.stop-head');
    if (btn) btn.focus({ preventScroll: true });
  }

  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-open],[data-jump],[data-filter],[data-reset],[data-later],[data-task]');
    if (!t) return;
    if (t.hasAttribute('data-task')) { e.preventDefault(); return; }
    if (t.hasAttribute('data-jump')) return jumpTo(t.getAttribute('data-jump'));
    if (t.hasAttribute('data-open')) {
      var id = t.getAttribute('data-open');
      ui.open[id] = !ui.open[id]; render();
      var b = document.querySelector('#stop-' + id + ' .stop-head'); if (b) b.focus({ preventScroll: true });
      return;
    }
    if (t.hasAttribute('data-filter')) { ui.filter = t.getAttribute('data-filter'); render(); var c = document.querySelector('[data-filter="' + ui.filter + '"]'); if (c) c.focus(); return; }
    if (t.hasAttribute('data-reset')) { ui.filter = 'all'; ui.query = ''; render(); return; }
    if (t.hasAttribute('data-later')) { ui.laterOpen = !ui.laterOpen; render(); var l = document.querySelector('[data-later]'); if (l) l.focus(); }
  });
  document.addEventListener('input', function (e) {
    if (e.target.id === 'q') { ui.query = e.target.value; render(); }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && e.target.id === 'q' && ui.query) { ui.query = ''; render(); }
  });

  function fromHash() {
    var parts = location.hash.replace('#', '').split(':');
    var pid = /^p\d+$/.test(parts[0]) ? parts[0] : 'p1';
    if (parts[1] && VIEWERS.indexOf(parts[1]) >= 0) ui.viewer = parts[1];
    if (pid !== ui.project) { ui.open = {}; ui.filter = 'all'; ui.query = ''; ui.laterOpen = false; }
    ui.project = pid; ui.drawn = false;
    render();
  }
  window.addEventListener('hashchange', fromHash);
  fromHash();
})();
