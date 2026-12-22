/* Thread 프로젝트 화면 — 기획자가 할 일에 따라 세 구역으로 나눈다.
   내 판단 필요 → 내 판단 없이 진행 → 확인 완료. 규칙은 core.js가 계산한 값만 읽는다. */
(function () {
  'use strict';
  var Core = window.ThreadCore;
  var Sample = window.ThreadSample || {};
  var store = Core.seed();
  var VIEWERS = ['u_me', 'u_dev', 'ai_claude'];
  var params = new URLSearchParams(location.search);
  var LONG = '배포 금지 시간과 서비스별 예외 시간, 공휴일과 사내 행사 기간, 그리고 야간 긴급 배포 승인 여부까지 한 화면에서 확인하고 배포하기 전에 담당자에게 미리 안내하여 배포 실패와 되돌리기 요청을 줄인다';

  var ui = {
    pid: (location.hash.match(/p\d+/) || ['p1'])[0],
    viewer: VIEWERS.indexOf(params.get('as')) >= 0 ? params.get('as') : 'u_me',
    q: '', ms: null, since: false,
    open: {}, out: false, focusTask: null
  };
  if (params.get('open')) ui.open[params.get('open')] = true;

  function api(path, userId) {
    return Core.handle(store, { method: 'GET', path: path, query: {}, userId: userId || ui.viewer });
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function day(iso) { var d = new Date(iso); return (d.getMonth() + 1) + '월 ' + d.getDate() + '일'; }
  function ago(iso) {
    var m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
    if (m < 60) return m + '분 전';
    if (m < 60 * 24) return Math.round(m / 60) + '시간 전';
    return Math.round(m / 1440) + '일 전';
  }
  var STAGE = {};
  Core.STAGES.forEach(function (s) { STAGE[s.key] = s; });
  function stageText(key, state) {
    if (state === 'na') return '해당 없음';
    if (state === 'part') return '일부 통과';
    return STAGE[key][state] || state;
  }

  /* ---------- 자료 읽기와 구역 나누기 ---------- */
  var D = null;
  function load() {
    var home = api('home').body;
    var visible = home.projects.map(function (p) { return p.id; });
    if (visible.indexOf(ui.pid) < 0) ui.pid = visible.indexOf('p1') >= 0 ? 'p1' : visible[0];
    var project = api('projects/' + ui.pid).body;
    var sample = Sample[ui.pid] || null;
    var mine = {};
    home.decisions.concat(home.handoffs).forEach(function (t) {
      if (t.project.id !== ui.pid) return;
      (mine[t.requirement.id] = mine[t.requirement.id] || []).push(t);
    });
    var todoBy = {};
    home.decisions.concat(home.handoffs).forEach(function (t) { todoBy[t.project.id] = (todoBy[t.project.id] || 0) + 1; });
    var changed = {};
    home.since.requirements.forEach(function (c) { if (c.project.id === ui.pid) changed[c.requirement.id] = c; });
    var dup = {};
    project.members.forEach(function (m) { dup[m.name] = (dup[m.name] || 0) + 1; });

    var reqs = [];
    project.milestones.forEach(function (m, mi) {
      m.requirements.forEach(function (r, ri) {
        var s = (sample && sample.reqs[r.id]) || null;
        var title = r.title;
        if (params.get('long') && ri === 1) title = LONG;
        var q = { r: r, id: r.id, title: title, ms: m, msNo: mi + 1, s: s, mine: mine[r.id] || [], changed: changed[r.id] || null };
        q.zone = r.status === 'done' ? 'done' : (q.mine.length ? 'judge' : 'moving');
        q.flags = flagsOf(q);
        reqs.push(q);
      });
    });
    D = { home: home, project: project, sample: sample, reqs: reqs, todoBy: todoBy, dup: dup,
      changedCount: Object.keys(changed).length };
  }
  function who(p) {
    if (!p) return '';
    return D.dup[p.name] > 1 ? p.name + '(' + p.team + ')' : p.name;
  }
  function st(r, key) {
    for (var i = 0; i < r.stages.length; i++) if (r.stages[i].key === key) return r.stages[i].state;
    return 'na';
  }
  /* 판단이 필요한 예외만 낱말로 만든다. 정상인 요구사항은 빈 목록이다. */
  function flagsOf(q) {
    var r = q.r, f = [];
    if (r.status === 'done') {
      if (q.s && q.s.followup && q.s.followup.state !== '조치 완료') f.push('완료 후 후속 조치: ' + q.s.followup.state);
      return f;
    }
    if (r.status === 'blocked') f.push('막힘');
    r.stages.forEach(function (s) { if (s.state === 'fail') f.push(STAGE[s.key].label + ' 실패'); });
    if (st(r, 'impl') === 'pass' && st(r, 'func') === 'none') f.push('구현 완료 보고 · 제3자 확인 없음');
    else if (st(r, 'impl') === 'pass' && q.s) {
      q.s.checks.forEach(function (c) {
        if (c.need > 0 && c.pass + c.fail === 0) f.push(c.type + ' 확인 0건(필요 ' + c.need + '건)');
      });
    }
    if (r.tasks.some(function (t) { return t.redo && t.redo.length; })) f.push('재검증 필요');
    if (q.s && q.s.change) f.push('요구사항 변경');
    return f;
  }
  /* 예외가 없을 때 '진행' 구역에서 쓰는 평범한 상태 낱말 */
  function plainState(q) {
    var r = q.r;
    if (r.status === 'hold') return Core.STATUS.hold;
    if (r.status === 'todo') return Core.STATUS.todo;
    var last = null;
    r.stages.forEach(function (s) { if (s.state === 'pass' || s.state === 'part') last = s; });
    if (last && last.key !== 'impl') return STAGE[last.key].label + ' ' + stageText(last.key, last.state);
    return Core.STATUS.doing;
  }
  function matches(q) {
    if (ui.ms && q.ms.id !== ui.ms) return false;
    if (ui.since && !q.changed) return false;
    if (!ui.q) return true;
    var hay = [q.title, q.ms.title].concat(q.flags);
    q.r.tasks.forEach(function (t) {
      hay.push(t.title, t.next_action, t.assignee && t.assignee.name, t.next_owner && t.next_owner.name);
    });
    return hay.join(' ').toLowerCase().indexOf(ui.q.toLowerCase()) >= 0;
  }
  function filtering() { return !!(ui.q || ui.ms || ui.since); }

  /* ---------- 틀: 제품 이름, 프로젝트, 보는 사람 ---------- */
  function renderFrame() {
    var tabs = D.home.projects.map(function (p) {
      var n = D.todoBy[p.id] || 0;
      return '<a class="tab' + (p.id === ui.pid ? ' is-on' : '') + '" href="#' + p.id + '"' +
        (p.id === ui.pid ? ' aria-current="page"' : '') + '><span class="tab__name">' + esc(p.name) + '</span>' +
        (n ? '<span class="tab__todo">처리할 업무 ' + n + '건</span>' : '') + '</a>';
    }).join('');
    var opts = VIEWERS.map(function (v) {
      var me = api('home', v).body.me;
      return '<option value="' + v + '"' + (v === ui.viewer ? ' selected' : '') + '>' + esc(me.name) + ' · ' + esc(me.team) + '</option>';
    }).join('');
    document.getElementById('frame').innerHTML =
      '<a class="brand" href="#' + ui.pid + '">Thread</a>' +
      '<nav class="tabs" aria-label="프로젝트">' + tabs + '</nav>' +
      (D.sample ? '<p class="sample-note"><b>예시 데이터</b>검증 종류별 건수, 산출물, 이전 → 이후, 완료 후 후속 조치, 요구사항 변경, 취소. 이 여섯 가지는 지어 넣은 값입니다.</p>' : '') +
      '<label class="viewer"><span>보는 사람</span><select id="viewer">' + opts + '</select></label>';
    document.getElementById('viewer').onchange = function (e) {
      ui.viewer = e.target.value; ui.open = {}; ui.ms = null; ui.since = false; ui.q = '';
      all(true);
    };
  }

  /* ---------- 머리: 목표, 진척 띠, 중간 목표 ---------- */
  function renderHead(animate) {
    var p = D.project, pg = p.progress, pace = p.pace;
    var n = { judge: 0, moving: 0, done: 0 };
    D.reqs.forEach(function (q) { n[q.zone]++; });
    var paceText = pace.eta_days != null
      ? '최근 ' + pace.window_days + '일 동안 ' + pace.done_recent + '개 완료 · 이 속도면 남은 ' + pace.remaining + '개는 약 ' + pace.eta_days + '일 뒤 완료'
      : '최근 ' + pace.window_days + '일 동안 완료 ' + pace.done_recent + '개 · 완료 예상은 계산하지 않음';
    function seg(key, label, count) {
      return '<a class="seg seg--' + key + (count ? '' : ' is-empty') + '" href="#zone-' + key + '" data-jump="zone-' + key +
        '" style="--n:' + count + '"><span class="seg__label">' + label + '</span><span class="seg__n">' + count + '개</span></a>';
    }
    var strip = p.milestones.map(function (m, i) {
      var pm = pg.milestones[i] || {};
      var word = pm.state === 'done' ? '<span class="ms__word ms__word--done">완료</span>'
        : pm.state === 'current' ? '<span class="ms__word ms__word--now">현재</span>' : '';
      return '<li><button type="button" class="ms' + (ui.ms === m.id ? ' is-on' : '') + (pm.state === 'current' ? ' ms--now' : '') +
        '" data-ms="' + m.id + '" aria-pressed="' + (ui.ms === m.id) + '">' +
        '<span class="ms__no">중간 목표 ' + (i + 1) + word + '</span>' +
        '<span class="ms__title">' + esc(m.title) + '</span></button></li>';
    }).join('');
    document.getElementById('head').innerHTML =
      '<div class="head__top"><div class="head__name"><h1>' + esc(p.name) + '</h1><p class="goal">' + esc(p.goal) + '</p></div>' +
      '<div class="tools"><label class="find"><span class="sr">요구사항·업무 찾기</span>' +
      '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14"/></svg>' +
      '<input id="find" type="search" placeholder="요구사항·업무·담당자 찾기" value="' + esc(ui.q) + '" autocomplete="off"></label>' +
      (D.changedCount ? '<button type="button" class="btn btn--quiet' + (ui.since ? ' is-on' : '') + '" id="since" aria-pressed="' + ui.since + '">마지막 확인 이후 달라진 요구사항 ' + D.changedCount + '개</button>' : '') +
      '</div></div>' +
      '<p class="caption"><b>요구사항 ' + pg.total + '개</b><span>' + paceText + '</span></p>' +
      '<div class="band' + (animate ? ' band--draw' : '') + '" role="group" aria-label="요구사항 ' + pg.total + '개의 구역별 개수">' +
      seg('judge', '내 판단 필요', n.judge) + seg('moving', '내 판단 없이 진행', n.moving) + seg('done', '확인 완료', n.done) + '</div>' +
      '<ol class="strip" aria-label="중간 목표로 걸러 보기">' + strip + '</ol>';

    document.getElementById('find').oninput = function (e) { ui.q = e.target.value.trim(); renderZones(); };
    var since = document.getElementById('since');
    if (since) since.onclick = function () { ui.since = !ui.since; renderHead(false); renderZones(); document.getElementById('since').focus(); };
    Array.prototype.forEach.call(document.querySelectorAll('.ms'), function (b) {
      b.onclick = function () {
        ui.ms = ui.ms === b.dataset.ms ? null : b.dataset.ms;
        renderHead(false); renderZones();
        document.querySelector('.ms[data-ms="' + b.dataset.ms + '"]').focus();
      };
      b.onmouseenter = b.onfocus = function () { document.getElementById('zones').setAttribute('data-peek', b.dataset.ms); peek(b.dataset.ms); };
      b.onmouseleave = b.onblur = function () { peek(null); };
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-jump]'), function (a) {
      a.onclick = function (e) {
        e.preventDefault();
        var z = document.getElementById(a.dataset.jump);
        if (z) { z.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' }); z.querySelector('h2').focus(); }
      };
    });
  }
  function peek(ms) {
    Array.prototype.forEach.call(document.querySelectorAll('#zones [data-msid]'), function (el) {
      el.classList.toggle('is-dim', !!ms && el.dataset.msid !== ms);
    });
  }
  function calm() { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; }

  /* ---------- 세 구역 ---------- */
  function msTag(q) { return '<span class="row__ms" title="' + esc(q.ms.title) + '">중간 목표 ' + q.msNo + '</span>'; }
  function flagHtml(list) {
    return list.map(function (f) { return '<span class="flag">' + esc(f) + '</span>'; }).join('<span class="sep"> · </span>');
  }
  function sinceHtml(q) { return ui.since && q.changed ? '<span class="row__since">마지막 확인 이후: ' + esc(q.changed.headline) + '</span>' : ''; }
  function rowOpen(q) { return 'aria-expanded="' + !!ui.open[q.id] + '" aria-controls="d-' + q.id + '" data-toggle="' + q.id + '"'; }

  function judgeRow(q) {
    var acts = q.mine.map(function (t) {
      var kind = t.decision_open ? '결정 대기' : (t.handoff_from ? '인계받은 업무' : '처리할 업무');
      var text = t.decision_open ? (t.question || t.next_action) : t.next_action;
      var meta = t.decision_open
        ? '선택지 ' + t.option_count + '개 · ' + who(t.requested_by) + ' 요청 ' + ago(t.requested_at)
        : (t.handoff_from ? who(t.handoff_from) + ' 인계 ' + ago(t.handed_at) : '');
      return '<div class="act"><span class="act__kind">' + kind + '</span>' +
        '<span class="act__text">' + esc(text) + '</span><span class="act__meta">' + esc(meta) + '</span>' +
        '<button type="button" class="btn" data-task="' + t.id + '" data-req="' + q.id + '">' + (t.decision_open ? '결정하기' : '업무 열기') + '</button></div>';
    }).join('');
    return '<li class="jrow" data-msid="' + q.ms.id + '" id="req-' + q.id + '">' +
      '<button type="button" class="jrow__head" ' + rowOpen(q) + '><span class="jrow__main"><span class="jrow__title">' + esc(q.title) + '</span>' +
      (q.flags.length ? ' <span class="jrow__flags">' + flagHtml(q.flags) + '</span>'
        : (q.r.status === 'hold' ? ' <span class="jrow__flags jrow__state">' + Core.STATUS.hold + '</span>' : '')) + sinceHtml(q) + '</span>' + msTag(q) + '</button>' +
      acts + detail(q) + '</li>';
  }
  function owners(q) {
    var open = q.r.tasks.filter(function (t) { return t.status !== 'done' && t.next_owner; });
    if (!open.length) return q.r.hidden_tasks ? '열람 제한 업무 ' + q.r.hidden_tasks + '건' : (q.r.tasks.length ? '' : '업무 없음');
    var names = [];
    open.forEach(function (t) { var w = who(t.next_owner); if (names.indexOf(w) < 0) names.push(w); });
    return names[0] + (names.length > 1 ? ' 외 ' + (names.length - 1) + '명' : '');
  }
  function reason(q) {
    var t = q.r.tasks.filter(function (x) { return x.blocked_reason; })[0];
    return (q.r.status === 'hold' || q.r.status === 'blocked') && t ? t.blocked_reason : '';
  }
  function movingRow(q) {
    var why = reason(q);
    return '<li class="row" data-msid="' + q.ms.id + '" id="req-' + q.id + '">' +
      '<button type="button" class="row__head" ' + rowOpen(q) + '>' +
      '<span class="row__title">' + esc(q.title) + (why ? '<span class="row__why">' + esc(why) + '</span>' : '') + sinceHtml(q) + '</span>' +
      '<span class="row__who">' + esc(owners(q)) + '</span>' + msTag(q) + '</button>' + detail(q) + '</li>';
  }
  function doneRow(q) {
    var fu = q.s && q.s.followup;
    return '<li class="row row--done" data-msid="' + q.ms.id + '" id="req-' + q.id + '">' +
      '<button type="button" class="row__head" ' + rowOpen(q) + '>' +
      '<span class="row__title">' + esc(q.title) +
      (fu ? '<span class="row__why"><span class="flag">' + esc(q.flags[0] || '완료 후 후속 조치') + '</span> ' + esc(fu.text) + '</span>' : '') + sinceHtml(q) + '</span>' +
      '<span class="row__who">' + (q.r.done_at ? day(q.r.done_at) + ' 완료' : '') + '</span>' + msTag(q) + '</button>' + detail(q) + '</li>';
  }

  /* 요구사항 상세: 업무와 다음 조치 담당자, 검증, 산출물, 이전 → 이후 */
  function detail(q) {
    if (!ui.open[q.id]) return '<div class="detail" id="d-' + q.id + '" hidden></div>';
    var r = q.r, s = q.s, h = '';
    if (s && s.before) {
      h += '<div class="ba"><div><span class="lab">이전</span><p>' + esc(s.before) + '</p></div>' +
        '<svg viewBox="0 0 24 12" aria-hidden="true"><path d="M0 6h21M17 2l4 4-4 4"/></svg>' +
        '<div><span class="lab">이후</span><p>' + esc(s.after) + '</p></div></div>';
    }
    if (s && s.change) {
      h += '<div class="change"><span class="flag">요구사항 변경</span><p><s>' + esc(s.change.from) + '</s> → ' + esc(s.change.to) +
        '</p><p class="quiet">변경 전의 검증 결과는 효력 없음. 현행 기준으로 다시 확인한 결과만 셉니다.</p></div>';
    }
    if (s && s.followup) {
      h += '<div class="change"><span class="flag">완료 후 후속 조치: ' + esc(s.followup.state) + '</span><p>' + esc(s.followup.text) +
        '</p><p class="quiet">담당 ' + esc(s.followup.owner) + '</p></div>';
    }
    var tasks = r.tasks.map(function (t) {
      var lines = '';
      if (t.status !== 'done' && t.next_action) {
        lines += '<div><dt>다음 조치</dt><dd><b>' + esc(who(t.next_owner)) + '</b> ' + esc(t.next_action) + '</dd></div>';
      }
      if (t.blocked_reason) lines += '<div><dt>' + (t.status === 'hold' ? '보류 사유' : '막힘 사유') + '</dt><dd>' + esc(t.blocked_reason) + '</dd></div>';
      if (t.current_state) lines += '<div><dt>현재 상태</dt><dd>' + esc(t.current_state) + '</dd></div>';
      return '<li class="task" id="task-' + t.id + '"><p class="task__top"><a href="#" class="task__title">' + esc(t.title) + '</a>' +
        '<span class="task__st' + (t.status === 'blocked' ? ' flag' : '') + '">' + Core.STATUS[t.status] + '</span>' +
        '<span class="quiet">업무 담당자 ' + esc(who(t.assignee)) + '</span></p><dl>' + lines + '</dl></li>';
    }).join('');
    if (r.hidden_tasks) tasks += '<li class="task quiet">열람 제한 업무 ' + r.hidden_tasks + '건</li>';
    if (!tasks) tasks = '<li class="task quiet">등록된 업무가 없습니다.</li>';

    var stages = r.stages.map(function (sg) {
      var cls = sg.state === 'fail' ? ' flag' : (sg.state === 'pass' ? ' is-pass' : ' is-none');
      return '<div class="stage' + (sg.key === 'impl' ? ' stage--self' : '') + '"><span class="lab">' + STAGE[sg.key].label + '</span>' +
        '<span class="stage__v' + cls + '">' + stageText(sg.key, sg.state) + '</span></div>';
    }).join('');
    var checks = '';
    if (s && s.checks.length) {
      checks = '<table class="checks"><caption>검증 종류별 확인 건수</caption><thead><tr><th scope="col">종류</th><th scope="col">필요</th><th scope="col">통과</th><th scope="col">실패</th><th scope="col">남음</th></tr></thead><tbody>' +
        s.checks.map(function (c) {
          var left = c.need - c.pass - c.fail;
          var zero = c.pass + c.fail === 0 && st(r, 'impl') === 'pass';
          return '<tr><th scope="row">' + esc(c.type) + (zero ? ' <span class="flag">확인 0건</span>' : '') + '</th><td>' + c.need + '건</td><td>' + c.pass + '건</td><td' +
            (c.fail ? ' class="flag"' : '') + '>' + c.fail + '건</td><td>' + left + '건</td></tr>';
        }).join('') + '</tbody></table>';
    } else if (s) {
      checks = '<p class="quiet">검증 종류별 확인이 필요하지 않은 요구사항입니다.</p>';
    }
    var deliv = s ? ('<h4>산출물</h4>' + (s.deliverables.length
      ? '<ul class="deliv">' + s.deliverables.map(function (d) { return '<li>' + esc(d) + '</li>'; }).join('') + '</ul>'
      : '<p class="quiet">아직 산출물이 없습니다.</p>')) : '';
    var manage = r.status === 'done'
      ? '<p class="manage"><a class="btn btn--quiet" href="#">후속 조치 등록</a><a class="btn btn--quiet" href="#">재검증 요청</a></p>' : '';

    return '<div class="detail" id="d-' + q.id + '"><div class="detail__in">' + h +
      '<div class="detail__cols"><div><h4>업무와 다음 조치</h4><ul class="tasks">' + tasks + '</ul></div>' +
      '<div><h4>검증</h4><div class="stages"><span class="stages__g stages__g--self">구현자 보고</span><span class="stages__g">구현자가 아닌 사람의 확인</span>' + stages + '</div>' +
      checks + deliv + manage + '</div></div></div></div>';
  }

  function renderZones() {
    var keepFocus = document.activeElement && document.activeElement.dataset && document.activeElement.dataset.toggle;
    var shown = D.reqs.filter(matches);
    var by = { judge: [], moving: [], done: [] };
    shown.forEach(function (q) { by[q.zone].push(q); });
    var total = { judge: 0, moving: 0, done: 0 };
    D.reqs.forEach(function (q) { total[q.zone]++; });
    function count(z) { return filtering() ? '<span class="zone__n">' + total[z] + '개 중 ' + by[z].length + '개 표시</span>' : ''; }
    function none(z, text) {
      return '<p class="empty">' + (filtering() && total[z] ? '조건에 맞는 요구사항이 없습니다.' : text) + '</p>';
    }

    /* 진행 구역: 같은 상태끼리 묶어 상태 낱말은 묶음마다 한 번만 쓴다. 예외 묶음이 먼저 온다. */
    var groups = [], idx = {};
    by.moving.forEach(function (q) {
      var alert = q.flags.length > 0;
      var label = alert ? q.flags.join(' · ') : plainState(q);
      var rank = alert ? 0 : ({ doing: 1, todo: 2, hold: 3 }[q.r.status] || 1);
      var key = rank + label;
      if (!idx[key]) { idx[key] = { label: label, alert: alert, rank: rank, items: [] }; groups.push(idx[key]); }
      idx[key].items.push(q);
    });
    groups.sort(function (a, b) { return a.rank - b.rank; });
    var moving = groups.map(function (g) {
      return '<div class="group"><p class="group__label"><span class="' + (g.alert ? 'flag' : 'state') + '">' + esc(g.label) + '</span>' +
        '<span class="group__n">' + g.items.length + '개</span></p><ul class="rows">' + g.items.map(movingRow).join('') + '</ul></div>';
    }).join('');

    var later = (D.project.later || []).filter(function (r) { return !ui.q || r.title.toLowerCase().indexOf(ui.q.toLowerCase()) >= 0; });
    var cancelled = ((D.sample && D.sample.cancelled) || []).filter(function (r) { return !ui.q || r.title.toLowerCase().indexOf(ui.q.toLowerCase()) >= 0; });
    var outOpen = ui.out || (!!ui.q && later.length + cancelled.length > 0);
    var outParts = [];
    if (later.length) outParts.push('후순위 ' + later.length + '개');
    if (cancelled.length) outParts.push('취소 ' + cancelled.length + '개');
    var outRows = later.map(function (r) {
      return '<li class="orow"><span class="orow__kind">후순위</span><span class="orow__title">' + esc(r.title) + '</span><span class="orow__why">' + esc(r.note) + '</span></li>';
    }).concat(cancelled.map(function (r) {
      return '<li class="orow"><span class="orow__kind">취소</span><span class="orow__title"><s>' + esc(r.title) + '</s></span><span class="orow__why">' + esc(r.reason) + '</span></li>';
    })).join('');

    document.getElementById('zones').innerHTML =
      '<section class="zone zone--judge' + (by.judge.length ? '' : ' zone--clear') + '" id="zone-judge" aria-labelledby="h-judge">' +
      '<header class="zone__head"><h2 id="h-judge" tabindex="-1">내 판단 필요</h2>' + count('judge') + '</header>' +
      (by.judge.length ? '<ul class="jrows">' + by.judge.map(judgeRow).join('') + '</ul>' : none('judge', '지금 판단하거나 처리할 요구사항이 없습니다.')) + '</section>' +

      '<section class="zone zone--moving" id="zone-moving" aria-labelledby="h-moving">' +
      '<header class="zone__head"><h2 id="h-moving" tabindex="-1">내 판단 없이 진행</h2>' + count('moving') +
      '<span class="zone__cols" aria-hidden="true"><span>다음 조치 담당자</span></span></header>' +
      (by.moving.length ? moving : none('moving', '다른 담당자가 진행 중인 요구사항이 없습니다.')) + '</section>' +

      '<section class="zone zone--done" id="zone-done" aria-labelledby="h-done">' +
      '<header class="zone__head"><h2 id="h-done" tabindex="-1">확인 완료</h2>' + count('done') + '</header>' +
      (by.done.length ? '<ul class="rows">' + by.done.map(doneRow).join('') + '</ul>'
        : none('done', '아직 확인을 마친 요구사항이 없습니다. 완료한 요구사항은 지워지지 않고 이곳에 남습니다.')) + '</section>' +

      (outParts.length ? '<section class="out"><button type="button" class="out__head" id="out" aria-expanded="' + outOpen + '">' +
        '<span class="out__title">진척에서 제외</span><span class="out__n">' + outParts.join(' · ') + '</span>' +
        '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4 4-4"/></svg></button>' +
        (outOpen ? '<ul class="orows">' + outRows + '</ul>' : '') + '</section>' : '');

    Array.prototype.forEach.call(document.querySelectorAll('[data-toggle]'), function (b) {
      b.onclick = function () { ui.open[b.dataset.toggle] = !ui.open[b.dataset.toggle]; ui.focusTask = null; renderZones(); };
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-task]'), function (b) {
      b.onclick = function () { ui.open[b.dataset.req] = true; ui.focusTask = b.dataset.task; renderZones(); };
    });
    var out = document.getElementById('out');
    if (out) out.onclick = function () { ui.out = !outOpen; renderZones(); document.getElementById('out').focus(); };

    if (ui.focusTask) {
      var t = document.getElementById('task-' + ui.focusTask);
      if (t) {
        t.classList.add('is-target');
        t.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'center' });
        var link = t.querySelector('a'); if (link) link.focus({ preventScroll: true });
      }
      ui.focusTask = null;
    } else if (keepFocus) {
      var again = document.querySelector('[data-toggle="' + keepFocus + '"]');
      if (again) again.focus({ preventScroll: true });
    }
  }

  function all(animate) {
    load();
    document.title = 'Thread · ' + D.project.name;
    renderFrame(); renderHead(animate); renderZones();
  }
  window.addEventListener('hashchange', function () {
    var m = location.hash.match(/p\d+/);
    if (!m || m[0] === ui.pid) return;
    ui.pid = m[0]; ui.open = {}; ui.ms = null; ui.since = false; ui.q = ''; ui.out = false;
    all(true); window.scrollTo(0, 0);
  });
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href="#"]');
    if (a) e.preventDefault();
  });
  all(true);
})();
