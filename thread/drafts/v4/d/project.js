/* 프로젝트 화면 — 검증 표.
   화면에 나오는 값은 core.js 응답에서 계산한다. sample.js 값은 "예시 데이터"로만 쓴다. 규칙은 여기에 두지 않는다. */
(function () {
  'use strict';
  var Core = window.ThreadCore;
  var Sample = window.ThreadSample || {};
  var store = Core.seed();
  var STAGE = {};
  Core.STAGES.forEach(function (s) { STAGE[s.key] = s; });
  var TYPE_ORDER = ['기능', '화면', '데이터 적재', '권한·보안'];
  var VIEWERS = ['u_me', 'u_dev', 'ai_claude'];

  var ui = { pid: 'p1', viewer: 'u_me', filter: 'all', q: '', open: {}, excluded: false, fresh: true, flash: null, flashTask: null };

  function get(path) {
    var r = Core.handle(store, { method: 'GET', path: path, query: {}, userId: ui.viewer });
    return r.status === 200 ? r.body : null;
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function who(u) { return u ? esc(u.name) + '<span class="team">(' + esc(u.team) + ')</span>' : ''; }
  function whoText(u) { return u ? u.name + '(' + u.team + ')' : ''; }

  /* ---------- 읽기 전용 계산 ---------- */
  function build() {
    var project = get('projects/' + ui.pid);
    var home = get('home');
    var sample = Sample[ui.pid] || { reqs: {}, cancelled: [] };
    var mine = [];
    (home.decisions || []).forEach(function (t) { if (t.project.id === ui.pid) mine.push({ kind: '결정 대기', task: t, line: t.question || t.next_action }); });
    (home.handoffs || []).forEach(function (t) { if (t.project.id === ui.pid) mine.push({ kind: '인계받은 업무', task: t, line: t.next_action }); });

    var types = [];
    Object.keys(sample.reqs).forEach(function (rid) {
      (sample.reqs[rid].checks || []).forEach(function (c) { if (types.indexOf(c.type) < 0) types.push(c.type); });
    });
    types.sort(function (a, b) { return TYPE_ORDER.indexOf(a) - TYPE_ORDER.indexOf(b); });

    var since = (home.since && home.since.changes || []).filter(function (c) { return c.project.id === ui.pid; });
    var rows = [];
    project.milestones.forEach(function (m) {
      m.requirements.forEach(function (r) { rows.push(rowModel(r, m, sample.reqs[r.id], mine, types, since)); });
    });
    return { project: project, home: home, sample: sample, mine: mine, types: types, rows: rows };
  }

  function rowModel(r, m, s, mine, types, since) {
    var st = {};
    r.stages.forEach(function (x) { st[x.key] = x.state; });
    var claimed = st.impl === 'pass';
    var checks = s && s.checks && s.checks.length ? s.checks : null;
    var row = { req: r, ms: m, sample: s || null, st: st, claimed: claimed, typed: !!checks, cells: {}, fail: false, hole: false };
    if (checks) {
      types.forEach(function (t) {
        var c = checks.filter(function (x) { return x.type === t; })[0];
        if (!c) { row.cells[t] = null; return; }
        var kind = c.fail > 0 ? 'fail' : c.pass >= c.need ? 'full' : (c.pass === 0 ? (claimed ? 'hole' : 'wait') : 'part');
        if (kind === 'fail') row.fail = true;
        if (kind === 'hole') row.hole = true;
        row.cells[t] = { kind: kind, need: c.need, pass: c.pass, fail: c.fail };
      });
    }
    ['func', 'field', 'deploy'].forEach(function (k) { if (st[k] === 'fail' || st[k] === 'redo') row.fail = true; });
    if (!checks && claimed && st.func === 'none') row.hole = true;
    row.mine = mine.filter(function (x) { return x.task.requirement && x.task.requirement.id === r.id; });
    row.followup = s && s.followup ? s.followup : null;
    row.change = s && s.change ? s.change : null;
    var ids = r.tasks.map(function (t) { return t.id; });
    row.since = since.filter(function (c) { return ids.indexOf(c.task_id) >= 0; });
    row.text = [r.title, m.title, r.note].concat(r.tasks.map(function (t) {
      return [t.title, t.next_action, t.blocked_reason, t.assignee && t.assignee.name, t.next_owner && t.next_owner.name].join(' ');
    })).concat(s ? [s.before, s.after].concat(s.deliverables || []) : []).join(' ').toLowerCase();
    return row;
  }

  var FILTERS = [
    { key: 'all', label: '전체', test: function () { return true; } },
    { key: 'mine', label: '내가 처리할 업무', test: function (r) { return r.mine.length > 0; } },
    { key: 'gap', label: '검증 실패·확인 없음', test: function (r) { return r.fail || r.hole; } },
    { key: 'stuck', label: '막힘·보류', test: function (r) { return r.req.status === 'blocked' || r.req.status === 'hold'; } },
    { key: 'done', label: '완료', test: function (r) { return r.req.status === 'done'; } }
  ];

  /* ---------- 틀 ---------- */
  function renderRail(d) {
    var links = (d.home.projects || []).map(function (p) {
      var cur = p.id === ui.pid;
      return '<a class="rail-link' + (cur ? ' is-current' : '') + '" href="#' + p.id + '"' + (cur ? ' aria-current="page"' : '') + '>' +
        '<span class="rail-name">' + esc(p.name) + '</span>' +
        '<span class="rail-count" aria-label="요구사항 ' + p.progress.total + '개 중 ' + p.progress.done + '개 완료">' + p.progress.done + '/' + p.progress.total + '</span></a>';
    }).join('');
    var opts = VIEWERS.map(function (v) {
      var u = Core.handle(store, { method: 'GET', path: 'home', query: {}, userId: v }).body.me;
      return '<option value="' + v + '"' + (v === ui.viewer ? ' selected' : '') + '>' + esc(u.name) + ' · ' + esc(u.team) + '</option>';
    }).join('');
    document.getElementById('rail').innerHTML =
      '<div class="brand">Thread</div>' +
      '<nav class="rail-nav" aria-label="프로젝트"><div class="rail-head"><span>프로젝트</span><span>완료/전체 요구사항</span></div>' + links + '</nav>' +
      '<label class="viewer"><span>보는 사람</span><select id="viewer">' + opts + '</select></label>';
    document.getElementById('viewer').addEventListener('change', function (e) {
      ui.viewer = e.target.value; ui.open = {}; ui.fresh = true; location.hash = '#' + ui.pid + (ui.viewer === 'u_me' ? '' : '/' + ui.viewer); renderAll();
    });
  }

  function renderHead(d) {
    var p = d.project, g = p.progress, pace = p.pace || {};
    var left = g.total - g.done;
    var paceText = pace.eta_days != null
      ? '최근 ' + pace.window_days + '일 동안 ' + pace.done_recent + '개 완료. 이 속도면 남은 ' + left + '개에 약 ' + pace.eta_days + '일'
      : (left ? '최근 ' + pace.window_days + '일 동안 완료 0개. 완료 예상 시점 없음' : '');
    var pct = g.total ? Math.round(g.done / g.total * 100) : 0;
    return '<header class="head">' +
      '<div class="head-main"><h1>' + esc(p.name) + '</h1><p class="goal">' + esc(p.goal) + '</p></div>' +
      '<div class="reach" role="group" aria-label="목표까지">' +
        '<p class="reach-line"><strong>요구사항 ' + g.total + '개 중 ' + g.done + '개 완료</strong><span>' + esc(paceText) + '</span></p>' +
        '<div class="reach-bar" aria-hidden="true"><i style="--p:' + pct + '%"></i></div>' +
        '<p class="reach-ends"><span>' + esc(p.start) + '</span><span>' + esc(p.finish) + '</span></p>' +
      '</div></header>';
  }

  function renderMine(d) {
    if (!d.mine.length) return '<section class="mine is-empty" aria-label="내가 처리할 업무"><h2>내가 처리할 업무</h2><p>이 프로젝트에는 없습니다.</p></section>';
    var items = d.mine.map(function (x) {
      return '<li><button type="button" class="mine-item" data-jump="' + esc(x.task.requirement.id) + '" data-task="' + esc(x.task.id) + '">' +
        '<span class="tag tag-mine">' + x.kind + '</span>' +
        '<span class="mine-text"><span class="mine-line">' + esc(x.line) + '</span><span class="mine-req">' + esc(x.task.requirement.title) + '</span></span>' +
        '<span class="go">표에서 열기</span></button></li>';
    }).join('');
    return '<section class="mine" aria-label="내가 처리할 업무"><h2>내가 처리할 업무 <span class="n">' + d.mine.length + '건</span></h2><ul>' + items + '</ul></section>';
  }

  function renderTools(d) {
    var chips = FILTERS.map(function (f) {
      var n = d.rows.filter(f.test).length;
      return '<button type="button" class="chip' + (ui.filter === f.key ? ' is-on' : '') + '" data-filter="' + f.key + '" aria-pressed="' + (ui.filter === f.key) + '"' + (n === 0 && f.key !== 'all' ? ' disabled' : '') + '>' +
        f.label + ' <span class="chip-n">' + n + '</span></button>';
    }).join('');
    return '<div class="tools"><div class="chips" role="group" aria-label="요구사항 걸러 보기">' + chips + '</div>' +
      '<label class="find"><span class="sr">요구사항·업무 찾기</span><input id="find" type="search" placeholder="요구사항·업무 찾기" value="' + esc(ui.q) + '" autocomplete="off"></label></div>';
  }

  /* ---------- 칸 ---------- */
  function countCell(c, type) {
    if (!c) return '<td class="c c-na"><span class="sr">' + type + ' 확인 필요 없음</span></td>';
    var pp = Math.round(c.pass / c.need * 100), fp = Math.round(c.fail / c.need * 100);
    var word = c.kind === 'fail' ? '실패 ' + c.fail + '건' : c.kind === 'hole' ? '확인 없음' : '';
    var aria = type + ': 필요 ' + c.need + '건 중 통과 ' + c.pass + '건' + (c.fail ? ', 실패 ' + c.fail + '건' : '') + (c.kind === 'hole' ? ', 구현 완료 보고 뒤 확인 없음' : '');
    return '<td class="c c-' + c.kind + '" aria-label="' + aria + '"><span class="slot"><i class="fill" style="--p:' + pp + '%"></i><i class="fill fill-bad" style="--p:' + fp + '%;--o:' + pp + '%"></i>' +
      '<b>' + c.pass + '/' + c.need + '건</b></span>' + (word ? '<small>' + word + '</small>' : '') + '</td>';
  }
  function stageWord(key, state) {
    if (state === 'redo') return '재검증 필요';
    if (state === 'part') return '일부만 ' + STAGE[key].pass;
    return STAGE[key][state] || '';
  }
  function stageCell(key, state, row, span) {
    var label = STAGE[key].label, attr = span > 1 ? ' colspan="' + span + '"' : '';
    if (state === 'na') return '<td class="c c-na"' + attr + '><span class="sr">' + label + ' 해당 없음</span></td>';
    var kind = state === 'pass' ? 'full' : state === 'fail' || state === 'redo' ? 'fail' : state === 'part' ? 'part' : 'wait';
    var word = stageWord(key, state);
    if (key === 'func' && state === 'none' && row.claimed) { kind = 'hole'; word = '확인 없음'; }
    return '<td class="c c-word c-' + kind + (span > 1 ? ' c-span' : '') + '"' + attr + ' aria-label="' + label + ': ' + word + '"><span class="slot"><b>' + word + '</b></span></td>';
  }

  var STATUS_CLASS = { todo: 's-todo', doing: 's-doing', blocked: 's-blocked', hold: 's-hold', done: 's-done' };

  function notes(row) {
    var out = [];
    row.mine.forEach(function (x) { if (out.indexOf('<span class="note note-mine"><b>' + x.kind + '</b></span>') < 0) out.push('<span class="note note-mine"><b>' + x.kind + '</b></span>'); });
    if (row.change) out.push('<span class="note note-warn"><b>요구사항 변경</b>변경 전 검증은 효력 없음</span>');
    if (row.followup) out.push('<span class="note note-warn"><b>완료 후 후속 조치 1건</b>' + esc(row.followup.state) + '</span>');
    if (row.req.hidden_tasks) out.push('<span class="note">열람 제한 업무 ' + row.req.hidden_tasks + '건</span>');
    return out.length ? '<span class="notes">' + out.join('') + '</span>' : '';
  }

  function renderRow(row, d, ncol) {
    var r = row.req, open = !!ui.open[r.id];
    var cells = stageCell('impl', row.st.impl, row, 1);
    if (d.types.length) {
      cells += row.typed
        ? d.types.map(function (t) { return countCell(row.cells[t], t); }).join('')
        : stageCell('func', row.st.func, row, d.types.length);
    } else cells += stageCell('func', row.st.func, row, 1);
    cells += stageCell('field', row.st.field, row, 1) + stageCell('deploy', row.st.deploy, row, 1);
    var cls = 'req' + (r.status === 'done' && !row.followup ? ' is-quiet' : '') + (open ? ' is-open' : '') + (ui.flash === r.id ? ' is-flash' : '');
    var html = '<tr class="' + cls + '" id="row-' + esc(r.id) + '" data-req="' + esc(r.id) + '">' +
      '<th scope="row" class="t"><button type="button" class="t-btn" aria-expanded="' + open + '" aria-controls="detail-' + esc(r.id) + '"><span class="caret" aria-hidden="true"></span><span class="t-title">' + esc(r.title) + '</span></button>' + notes(row) + '</th>' +
      cells +
      '<td class="s ' + STATUS_CLASS[r.status] + '">' + Core.STATUS[r.status] + '</td></tr>';
    if (open) html += '<tr class="detail" id="detail-' + esc(r.id) + '"><td colspan="' + ncol + '">' + renderDetail(row, d) + '</td></tr>';
    return html;
  }

  /* ---------- 상세 ---------- */
  function renderTask(t) {
    var meCls = t.next_owner && t.next_owner.id === ui.viewer ? ' is-mine' : '';
    var lines = '';
    if (t.blocked_reason) lines += '<div class="kv kv-block"><dt>막힘 사유</dt><dd>' + esc(t.blocked_reason) + '</dd></div>';
    if (t.next_action) lines += '<div class="kv' + meCls + '"><dt>다음 조치</dt><dd>' + esc(t.next_action) + '</dd></div>';
    if (t.next_owner) lines += '<div class="kv' + meCls + '"><dt>다음 조치 담당자</dt><dd>' + who(t.next_owner) + '</dd></div>';
    lines += '<div class="kv"><dt>업무 담당자</dt><dd>' + who(t.assignee) + '</dd></div>';
    var stages = t.stages.map(function (s) {
      var bad = s.state === 'fail' || s.state === 'redo';
      var prev = s.previous && s.previous.text !== s.text ? '<span class="prev">종전 기준 ' + s.previous.version + '차 ' + esc(s.previous.text) + ' · 효력 없음</span>' : '';
      return '<li class="' + (bad ? 'is-bad' : s.state === 'pass' ? 'is-ok' : '') + '"><span>' + esc(s.label) + '</span><b>' + esc(s.text) + '</b>' + prev + '</li>';
    }).join('');
    return '<li class="task' + (ui.flashTask === t.id ? ' is-flash' : '') + '" id="task-' + esc(t.id) + '">' +
      '<div class="task-top"><a href="#" class="task-title" data-noop>' + esc(t.title) + '</a><span class="s ' + STATUS_CLASS[t.status] + '">' + Core.STATUS[t.status] + (t.decision_open ? ' · 결정 대기' : '') + '</span></div>' +
      '<dl class="kvs">' + lines + '</dl><ul class="stages">' + stages + '</ul></li>';
  }

  function renderDetail(row, d) {
    var r = row.req, s = row.sample, top = '', left = '', right = '';
    if (s && (s.before || s.after)) {
      top += '<div class="ba"><div><span class="lab">이전</span><p>' + esc(s.before) + '</p></div><span class="ba-arrow" aria-hidden="true"></span><div><span class="lab">이후</span><p>' + esc(s.after) + '</p></div></div>';
    }
    if (row.change) {
      top += '<div class="alert"><b>요구사항 변경</b><p><span class="was">' + esc(row.change.from) + '</span> <span class="arrow-t">→</span> ' + esc(row.change.to) + '</p><p class="alert-sub">변경 전 기준으로 받은 검증은 효력 없음. 현행 기준으로 다시 확인한 것만 표에 셉니다.</p></div>';
    }
    if (row.followup) {
      top += '<div class="alert"><b>완료 후 후속 조치 · ' + esc(row.followup.state) + '</b><p>' + esc(row.followup.text) + '</p><p class="alert-sub">담당자 ' + esc(row.followup.owner) + '</p></div>';
    }
    left += '<h3>업무 <span class="n">' + r.tasks.length + '건</span></h3>';
    left += r.tasks.length ? '<ul class="tasks">' + r.tasks.map(renderTask).join('') + '</ul>' : '<p class="none">' + (r.hidden_tasks ? '볼 수 있는 업무가 없습니다.' : '등록된 업무가 없습니다.') + '</p>';
    if (r.hidden_tasks) left += '<p class="none">열람 제한 업무 ' + r.hidden_tasks + '건</p>';

    if (row.typed) {
      right += '<h3>제3자 기능 검증 <span class="n">종류별</span></h3><ul class="proofs">' + s.checks.map(function (c) {
        var rest = Math.max(0, c.need - c.pass - c.fail);
        var bad = c.fail > 0 || (c.pass + c.fail === 0 && row.claimed);
        return '<li class="' + (bad ? 'is-bad' : c.pass >= c.need ? 'is-ok' : '') + '"><span>' + esc(c.type) + '</span><b>필요 ' + c.need + '건 중 통과 ' + c.pass + '건' +
          (c.fail ? ' · 실패 ' + c.fail + '건' : '') + (rest ? ' · 남은 ' + rest + '건' : '') + '</b></li>';
      }).join('') + '</ul>';
    }
    if (s && s.deliverables) {
      right += '<h3>산출물 <span class="n">' + s.deliverables.length + '건</span></h3>' +
        (s.deliverables.length ? '<ul class="files">' + s.deliverables.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '<p class="none">아직 없습니다.</p>');
    }
    if (row.since.length) {
      right += '<h3>마지막 확인 이후 <span class="n">' + row.since.length + '건</span></h3><ul class="log">' + row.since.map(function (c) {
        return '<li><span>' + esc(c.actor.name) + '</span>' + esc(c.text) + '</li>';
      }).join('') + '</ul>';
    }
    return '<div class="detail-in">' + top + '<div class="detail-grid"><div>' + left + '</div>' + (right ? '<div>' + right + '</div>' : '') + '</div></div>';
  }

  /* ---------- 표 ---------- */
  function headLabel(t) { return esc(t).replace(' ', '<br>'); }

  function renderTable(d) {
    var nt = d.types.length, ncol = 1 + 1 + (nt || 1) + 2 + 1;
    var f = FILTERS.filter(function (x) { return x.key === ui.filter; })[0];
    var q = ui.q.trim().toLowerCase();
    var shown = d.rows.filter(function (r) { return f.test(r) && (!q || r.text.indexOf(q) >= 0); });

    var cols = '<colgroup><col class="col-t"><col class="col-c col-impl">' + (nt ? d.types.map(function () { return '<col class="col-c">'; }).join('') : '<col class="col-c col-wide">') + '<col class="col-c"><col class="col-c"><col class="col-s"></colgroup>';
    var head = '<thead><tr class="h-group"><th rowspan="2" scope="col" class="h-t">요구사항</th>' +
      '<th scope="col" rowspan="2" class="h-c h-claim"><span class="h-over">구현자 보고</span>구현</th>' +
      (nt ? '<th scope="colgroup" colspan="' + nt + '" class="h-band"><span>제3자 기능 검증</span><em>통과 / 필요 건수</em></th>'
          : '<th scope="col" rowspan="2" class="h-c">제3자<br>기능 검증</th>') +
      '<th scope="col" rowspan="2" class="h-c">실사용자<br>검증</th><th scope="col" rowspan="2" class="h-c">운영<br>배포</th><th scope="col" rowspan="2" class="h-s">상태</th></tr>' +
      '<tr class="h-types">' + d.types.map(function (t) { return '<th scope="col" class="h-c">' + headLabel(t) + '</th>'; }).join('') + '</tr></thead>';

    var body = '';
    d.project.milestones.forEach(function (m) {
      var rs = shown.filter(function (r) { return r.ms.id === m.id; });
      if (!rs.length) return;
      var pm = d.project.progress.milestones.filter(function (x) { return x.id === m.id; })[0] || { done: 0, total: m.requirements.length };
      body += '<tbody class="grp' + (pm.done === pm.total && pm.total ? ' is-quiet' : '') + '"><tr class="ms"><th colspan="' + ncol + '" scope="rowgroup"><span class="ms-title">' + esc(m.title) + '</span>' +
        '<span class="ms-count">요구사항 ' + pm.total + '개 중 ' + pm.done + '개 완료</span></th></tr>' +
        rs.map(function (r) { return renderRow(r, d, ncol); }).join('') + '</tbody>';
    });
    if (!shown.length) body = '<tbody><tr class="empty"><td colspan="' + ncol + '">맞는 요구사항이 없습니다. <button type="button" class="link" data-reset>전체 보기</button></td></tr></tbody>';

    var foot = '';
    if (nt && ui.filter === 'all' && !q) {
      foot = '<tfoot><tr class="sum"><th scope="row">종류별 합계</th><td></td>' + d.types.map(function (t) {
        var need = 0, pass = 0;
        d.rows.forEach(function (r) { var c = r.cells[t]; if (c) { need += c.need; pass += c.pass; } });
        return '<td aria-label="' + t + ' 합계: 필요 ' + need + '건 중 통과 ' + pass + '건">' + pass + '/' + need + '건</td>';
      }).join('') + '<td></td><td></td><td></td></tr></tfoot>';
    }

    var later = d.project.later || [], cancelled = d.sample.cancelled || [];
    var ex = '';
    if (later.length + cancelled.length) {
      var parts = [];
      if (later.length) parts.push('후순위 ' + later.length + '개');
      if (cancelled.length) parts.push('취소 ' + cancelled.length + '개');
      ex = '<div class="ex"><button type="button" class="ex-btn" aria-expanded="' + ui.excluded + '" data-excluded><span class="caret" aria-hidden="true"></span>진척에 세지 않는 요구사항 · ' + parts.join(' · ') + '</button>';
      if (ui.excluded) {
        ex += '<ul class="ex-list">' + cancelled.map(function (c) {
          return '<li><span class="ex-kind">취소</span><span class="ex-title was">' + esc(c.title) + '</span><span class="ex-why">' + esc(c.reason) + '</span></li>';
        }).join('') + later.map(function (r) {
          return '<li><span class="ex-kind">후순위</span><span class="ex-title">' + esc(r.title) + '</span><span class="ex-why">' + esc(r.note) + '</span></li>';
        }).join('') + '</ul>';
      }
      ex += '</div>';
    }
    var hasSample = nt || cancelled.length || Object.keys(d.sample.reqs).length;
    var note = hasSample ? '<p class="sample-note"><b>예시 데이터</b> 검증 종류별 건수, 산출물, 이전·이후, 완료 후 후속 조치, 요구사항 변경, 취소한 요구사항은 아직 저장하지 않는 항목이라 보기용 값입니다.</p>' : '';

    document.getElementById('matrix').innerHTML =
      '<div class="table-wrap"><table class="mx' + (ui.fresh ? ' is-fresh' : '') + (nt ? ' has-types' : '') + '">' + cols + head + body + foot + '</table></div>' + ex + note;
    ui.fresh = false;
  }

  /* ---------- 전체 그리기와 동작 ---------- */
  var data;
  function renderAll() {
    data = build();
    renderRail(data);
    document.title = 'Thread — ' + data.project.name;
    document.getElementById('main').innerHTML = renderHead(data) + renderMine(data) +
      '<section class="board" aria-label="검증 표">' + renderTools(data) + '<div id="matrix"></div></section>';
    renderTable(data);
  }
  function redrawTable(keepFocus) {
    var id = keepFocus && document.activeElement && document.activeElement.closest ? (document.activeElement.closest('tr[data-req]') || {}).id : null;
    renderTable(data);
    if (id) { var b = document.querySelector('#' + CSS.escape(id) + ' .t-btn'); if (b) b.focus(); }
  }
  function setFilter(key) {
    ui.filter = key;
    document.querySelectorAll('.chip').forEach(function (c) { var on = c.dataset.filter === key; c.classList.toggle('is-on', on); c.setAttribute('aria-pressed', on); });
    redrawTable(false);
  }
  function jump(rid, tid) {
    ui.q = ''; var find = document.getElementById('find'); if (find) find.value = '';
    ui.open[rid] = true; ui.flash = rid; ui.flashTask = tid;
    setFilter('all');
    var row = document.getElementById('row-' + rid);
    if (row) {
      var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      row.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
      var b = row.querySelector('.t-btn'); if (b) b.focus({ preventScroll: true });
    }
    ui.flash = null; ui.flashTask = null;
  }

  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-noop]'); if (el) { e.preventDefault(); return; }
    el = e.target.closest('[data-jump]'); if (el) { jump(el.dataset.jump, el.dataset.task); return; }
    el = e.target.closest('[data-filter]'); if (el) { setFilter(el.dataset.filter); return; }
    el = e.target.closest('[data-reset]'); if (el) { ui.q = ''; document.getElementById('find').value = ''; setFilter('all'); return; }
    el = e.target.closest('[data-excluded]'); if (el) { ui.excluded = !ui.excluded; renderTable(data); var b = document.querySelector('[data-excluded]'); if (b) b.focus(); return; }
    el = e.target.closest('tr.req');
    if (el && !window.getSelection().toString()) { var id = el.dataset.req; if (ui.open[id]) delete ui.open[id]; else ui.open[id] = true; renderTable(data); var t = document.querySelector('#row-' + CSS.escape(id) + ' .t-btn'); if (t) t.focus({ preventScroll: true }); }
  });
  document.addEventListener('input', function (e) { if (e.target.id === 'find') { ui.q = e.target.value; renderTable(data); } });
  document.addEventListener('keydown', function (e) {
    if (e.key === '/' && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) { var f = document.getElementById('find'); if (f) { e.preventDefault(); f.focus(); } }
    if (e.key === 'Escape' && e.target.id === 'find' && ui.q) { ui.q = ''; e.target.value = ''; renderTable(data); }
  });

  function readHash() {
    var parts = location.hash.replace('#', '').split('/');
    var pid = /^p[0-3]$/.test(parts[0]) ? parts[0] : 'p1';
    var v = VIEWERS.indexOf(parts[1]) >= 0 ? parts[1] : ui.viewer;
    var changed = pid !== ui.pid || v !== ui.viewer;
    ui.pid = pid; ui.viewer = v;
    if (changed) { ui.open = {}; ui.filter = 'all'; ui.q = ''; ui.excluded = false; ui.fresh = true; }
    return changed;
  }
  window.addEventListener('hashchange', function () { if (readHash()) { renderAll(); window.scrollTo(0, 0); } });
  readHash();
  renderAll();
})();
