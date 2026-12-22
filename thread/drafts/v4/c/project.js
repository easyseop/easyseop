/* 프로젝트 현황 보고(한 장). 모든 문장은 core.js 자료에서 조립한다. 예시 데이터(sample.js)는 †로 표시한다. */
(function () {
  'use strict';

  var C = window.ThreadCore;
  var SAMPLE = window.ThreadSample || {};
  var st = C.seed();
  var VIEWERS = ['u_me', 'u_dev', 'ai_claude'];
  var STAGE = {};
  C.STAGES.forEach(function (s) { STAGE[s.key] = s; });

  var ui = { pid: 'p1', uid: 'u_me', q: '', status: 'all', listing: false, animate: true };

  function get(path, uid) {
    return C.handle(st, { method: 'GET', path: path, query: {}, userId: uid || ui.uid });
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function dayStart(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }
  function dateOnly(d) { return (d.getMonth() + 1) + '월 ' + d.getDate() + '일'; }
  function when(iso) {
    var d = new Date(iso), n = new Date();
    var diff = Math.round((dayStart(n) - dayStart(d)) / 864e5);
    var hm = pad(d.getHours()) + ':' + pad(d.getMinutes());
    if (diff === 0) return '오늘 ' + hm;
    if (diff === 1) return '어제 ' + hm;
    return dateOnly(d) + ' ' + hm;
  }
  var DAGGER = '<sup class="dg" title="예시 데이터">†</sup>';

  /* ---------- 자료 → 보고서 모델 ---------- */

  function build() {
    var home = get('home').body;
    var pr = get('projects/' + ui.pid);
    if (pr.status !== 200) {
      ui.pid = (home.projects.filter(function (x) { return x.id === 'p1'; })[0] || home.projects[0]).id;
      pr = get('projects/' + ui.pid);
    }
    var p = pr.body;
    var smp = SAMPLE[p.id] || { reqs: {}, cancelled: [] };
    var nameCount = {};
    p.members.forEach(function (m) { nameCount[m.name] = (nameCount[m.name] || 0) + 1; });
    function nm(person) {
      if (!person) return '';
      return nameCount[person.name] > 1 ? person.name + '(' + person.team + ')' : person.name;
    }

    var myDec = home.decisions.filter(function (t) { return t.project.id === p.id; });
    var myNext = home.handoffs.filter(function (t) {
      return t.project.id === p.id && !myDec.some(function (d) { return d.id === t.id; });
    });

    var reqs = [];
    var taskReq = {};
    p.milestones.forEach(function (m, mi) {
      m.requirements.forEach(function (r) {
        var x = { r: r, m: m, mi: mi, s: smp.reqs[r.id] || null, id: r.id };
        r.tasks.forEach(function (t) { taskReq[t.id] = x; });
        reqs.push(x);
      });
    });

    reqs.forEach(function (x) {
      var r = x.r, s = x.s, sig = [];
      var stage = {};
      r.stages.forEach(function (g) { stage[g.key] = g.state; });
      var owners = [];
      r.tasks.forEach(function (t) {
        if (t.status !== 'done' && t.next_owner) {
          var n = nm(t.next_owner);
          if (owners.indexOf(n) < 0) owners.push(n);
        }
      });
      x.owners = owners;
      x.stage = stage;

      myDec.forEach(function (t) {
        if (t.requirement.id !== r.id) return;
        sig.push({
          k: 'decision', tone: 'mine', label: '결정 대기',
          text: esc(t.question || t.next_action) + (t.option_count ? ' 선택지 ' + t.option_count + '개.' : ''),
          meta: (t.requested_by ? nm(t.requested_by) + ' 요청 · ' : '') + when(t.requested_at || t.updated_at),
          action: '결정하기'
        });
        if (t.blocked_reason) sig.push({ k: 'reason', tone: 'plain', label: '막힘 사유', text: esc(t.blocked_reason) });
      });
      myNext.forEach(function (t) {
        if (t.requirement.id !== r.id) return;
        var from = t.handoff_from && t.handoff_from.id !== ui.uid;
        sig.push({
          k: from ? 'handoff' : 'next', tone: 'mine', label: from ? '인계받은 업무' : '다음 조치',
          text: esc(t.next_action),
          meta: from ? nm(t.handoff_from) + ' 인계 · ' + when(t.handed_at || t.updated_at) : '',
          action: '업무 열기'
        });
        if (t.blocked_reason) {
          sig.push({ k: 'reason', tone: 'plain', label: t.status === 'hold' ? '보류 사유' : '막힘 사유', text: esc(t.blocked_reason) });
        }
      });
      var mineIds = myDec.concat(myNext).map(function (t) { return t.id; });

      r.stages.forEach(function (g) {
        if (g.state !== 'fail') return;
        var who = [];
        r.tasks.forEach(function (t) {
          t.stages.forEach(function (ts) {
            if (ts.key === g.key && ts.state === 'fail' && t.next_owner && who.indexOf(nm(t.next_owner)) < 0) who.push(nm(t.next_owner));
          });
        });
        sig.push({
          k: 'fail', tone: 'alert', label: g.key === 'deploy' ? '배포 실패' : '검증 실패',
          text: esc(STAGE[g.key].label + ' ' + STAGE[g.key].fail) + (who.length ? '. 다음 조치 담당자 ' + esc(who.join(', ')) : '')
        });
      });
      r.tasks.forEach(function (t) {
        if (t.redo && t.redo.length) sig.push({ k: 'redo', tone: 'alert', label: '재검증 필요', text: esc(t.redo.join(', ')) });
        if (mineIds.indexOf(t.id) >= 0) return;
        if (t.decision_open) {
          sig.push({ k: 'decision-other', tone: 'alert', label: '결정 대기', text: esc(nm(t.next_owner)) + ' 님의 결정을 기다리는 중: ' + esc(t.next_action) });
          if (t.blocked_reason) sig.push({ k: 'reason', tone: 'plain', label: '막힘 사유', text: esc(t.blocked_reason) });
        } else if (t.status === 'blocked') {
          sig.push({ k: 'blocked', tone: 'alert', label: '막힘 사유', text: esc(t.blocked_reason) });
          if (t.next_action) sig.push({ k: 'reason', tone: 'plain', label: '다음 조치', text: esc(nm(t.next_owner)) + ': ' + esc(t.next_action) });
        }
      });

      var confirmed = ['func', 'field', 'deploy'].some(function (k) { return stage[k] === 'pass' || stage[k] === 'fail' || stage[k] === 'part'; });
      if (stage.impl === 'pass' && !confirmed && r.status !== 'done') {
        var need = s && s.checks ? s.checks.reduce(function (a, c) { return a + c.need; }, 0) : 0;
        sig.push({
          k: 'zero', tone: 'alert', label: '확인 0건', general: true,
          text: '구현 완료 보고만 있고 구현자가 아닌 사람의 확인은 0건' + (need ? '(필요 ' + need + '건' + DAGGER + ')' : '') +
            (owners.length ? '. 다음 조치 담당자 ' + esc(owners.join(', ')) : '')
        });
      } else if (stage.impl === 'pass' && s && s.checks) {
        s.checks.forEach(function (c) {
          if (c.need > 0 && c.pass + c.fail === 0) {
            sig.push({ k: 'zero', tone: 'alert', label: '확인 0건', text: esc(c.type) + ' 확인이 ' + c.need + '건 필요한데 0건' + DAGGER });
          }
        });
      }
      if (s && s.change) {
        sig.push({ k: 'change', tone: 'alert', label: '요구사항 변경', text: '변경 전에 받은 검증은 효력 없음' + DAGGER });
      }
      if (s && s.followup) {
        sig.push({ k: 'followup', tone: 'alert', label: '후속 조치', text: esc(s.followup.text) + DAGGER, meta: s.followup.owner + ' · ' + s.followup.state });
      }
      x.signals = sig;
      x.mine = sig.some(function (g) { return g.tone === 'mine'; });
      x.flag = sig.filter(function (g) { return g.tone !== 'plain'; })[0] || null;
    });

    var rank = { decision: 0, handoff: 1, next: 2, fail: 3, redo: 3, 'decision-other': 4, blocked: 4, zero: 5, change: 6, followup: 7 };
    var entries = reqs.filter(function (x) { return x.flag; }).sort(function (a, b) {
      return (rank[a.flag.k] - rank[b.flag.k]) || (reqs.indexOf(a) - reqs.indexOf(b));
    });
    /* 같은 사유 하나뿐인 요구사항이 4개 이상이면 한 항목으로 묶는다 */
    var buckets = {}, groups = [], group = [];
    entries.forEach(function (x) {
      var f = x.signals.filter(function (g) { return g.tone !== 'plain'; });
      if (f.length !== 1) return;
      var key = f[0].k + '|' + (f[0].general ? '' : f[0].text);
      (buckets[key] = buckets[key] || []).push(x);
    });
    Object.keys(buckets).forEach(function (k) {
      if (buckets[k].length >= 4) { groups.push(buckets[k]); group = group.concat(buckets[k]); }
    });

    var changes = home.since.changes.filter(function (c) { return c.project.id === p.id; });
    var changedReqs = [];
    changes.forEach(function (c) {
      c.req = taskReq[c.task_id] || null;
      if (c.req && changedReqs.indexOf(c.req) < 0) changedReqs.push(c.req);
    });

    return {
      home: home, p: p, smp: smp, reqs: reqs, nm: nm, entries: entries, group: group, groups: groups,
      myDec: myDec, myNext: myNext, changes: changes, changedReqs: changedReqs,
      done: reqs.filter(function (x) { return x.r.status === 'done'; }),
      later: p.later || [], cancelled: smp.cancelled || []
    };
  }

  /* ---------- 조각 ---------- */

  function reqBtn(x, html) {
    return '<button type="button" class="req" data-req="' + esc(x.id) + '" aria-expanded="false">' + (html || esc(x.r.title)) + '</button>';
  }
  function row(g) {
    return '<div class="row row--' + g.tone + '"><dt>' + esc(g.label) + '</dt><dd>' + g.text +
      (g.meta ? ' <span class="meta">' + esc(g.meta) + '</span>' : '') + '</dd></div>';
  }
  function entry(x) {
    var act = x.signals.filter(function (g) { return g.action; })[0];
    return '<article class="entry item' + (x.mine ? ' entry--mine' : '') + '" id="e-' + esc(x.id) + '">' +
      '<div class="entry__head"><h3 class="entry__title">' + reqBtn(x) + '</h3>' +
      (act ? '<a class="btn btn--primary" href="#" data-noop>' + act.action + '</a>' : '') + '</div>' +
      '<dl class="rows">' + x.signals.map(row).join('') + '</dl><div class="slot"></div></article>';
  }
  function stateText(x) {
    var r = x.r;
    if (r.status === 'done') {
      var all = r.stages.every(function (g) { return g.state === 'pass'; });
      return (all ? '네 단계 모두 통과' : '완료') + (r.done_at ? ' · ' + dateOnly(new Date(r.done_at)) : '');
    }
    return C.STATUS[r.status] + (x.owners.length ? ' · ' + x.owners.join(', ') : '') +
      (r.hidden_tasks ? ' · 열람 제한 업무 ' + r.hidden_tasks + '건' : '');
  }
  function line(x, titleHtml, jump) {
    var f = x.flag;
    var flag = '';
    if (f) {
      var cls = 'flag flag--' + (M.group.indexOf(x) >= 0 ? 'quiet' : f.tone);
      flag = jump ? '<a class="' + cls + '" href="#" data-jump="' + esc(x.id) + '">' + esc(f.label) + '</a>' : '<span class="' + cls + '">' + esc(f.label) + '</span>';
    }
    return '<div class="line item"><div class="line__main">' + reqBtn(x, titleHtml) +
      '<span class="line__state">' + flag + (flag ? ' · ' : '') + esc(stateText(x)) + '</span></div><div class="slot"></div></div>';
  }
  function section(title, body, cls) {
    return '<section class="sec ' + (cls || '') + '"><h2 class="sec__h">' + title + '</h2><div class="sec__b">' + body + '</div></section>';
  }
  function fold(id, label, body) {
    return '<button type="button" class="link" data-toggle="' + id + '" aria-expanded="false" aria-controls="' + id + '">' + label + '</button>' +
      '<div class="fold" id="' + id + '" hidden>' + body + '</div>';
  }

  /* ---------- 본문 ---------- */

  function lead(M) {
    var pg = M.p.progress, left = pg.total - pg.done;
    var s1 = pg.done === 0 ? '요구사항 ' + pg.total + '개 중 완료한 것은 아직 없습니다.'
      : left === 0 ? '요구사항 ' + pg.total + '개를 모두 완료했습니다.'
        : '요구사항 ' + pg.total + '개 중 ' + pg.done + '개를 완료했고 ' + left + '개가 남았습니다.';
    var me = M.home.me, subj = me.kind === 'ai' ? esc(me.name) + '(AI)가' : esc(me.name) + ' 님이';
    var kinds = [['decision', '결정 대기'], ['handoff', '인계받은 업무'], ['next', '다음 조치']], parts = [];
    kinds.forEach(function (k) {
      var first = null, n = 0;
      M.entries.forEach(function (x) {
        x.signals.forEach(function (g) { if (g.k === k[0]) { n++; first = first || x; } });
      });
      if (n) parts.push('<a href="#" class="jump" data-jump="' + esc(first.id) + '">' + k[1] + ' ' + n + '건</a>');
    });
    var s2 = parts.length ? subj + ' 처리할 업무는 ' + parts.join(', ') + '입니다.' : subj + ' 처리할 업무는 없습니다.';
    return '<p class="lead"><span class="lead__now">' + s1 + '</span> <span class="lead__me">' + s2 + '</span></p>';
  }

  function route(M) {
    var ms = M.p.progress.milestones;
    var word = { done: '완료', current: '지금', upcoming: '예정' };
    var n = 0;
    return '<ol class="route" aria-label="중간 목표별 진척">' + ms.map(function (m, i) {
      var segs = '';
      for (var j = 0; j < m.total; j++) {
        segs += '<i class="seg' + (j < m.done ? ' seg--done' : '') + '" style="--i:' + (n++) + '"></i>';
      }
      return '<li class="route__m route__m--' + m.state + '" style="flex-grow:' + m.total + '">' +
        '<span class="route__segs" aria-hidden="true">' + segs + '</span>' +
        '<span class="route__name">' + word[m.state] + ' <span class="route__count">' + m.total + '개 중 ' + m.done + '개 완료</span></span>' +
        '<span class="route__title">' + esc(m.title) + '</span></li>';
    }).join('') + '</ol>';
  }

  function where(M) {
    var p = M.p, rows = '';
    var pace = p.pace;
    if (pace && pace.remaining > 0) {
      if (pace.eta_days != null) {
        var eta = new Date(Date.now() + pace.eta_days * 864e5);
        rows += '<div class="row"><dt>예상 완료</dt><dd>약 ' + pace.eta_days + '일 뒤, ' + dateOnly(eta) + '경 <span class="meta">최근 ' + pace.window_days + '일 동안 ' + pace.done_recent + '개를 완료한 속도 기준</span></dd></div>';
      } else {
        rows += '<div class="row"><dt>예상 완료</dt><dd>계산하지 않음 <span class="meta">최근 ' + pace.window_days + '일 동안 완료한 요구사항이 0개</span></dd></div>';
      }
    }
    var since = M.home.since, body;
    if (M.changes.length) {
      var list = '<ul class="changes">' + M.changes.map(function (c) {
        return '<li><span class="meta">' + when(c.at) + '</span> ' +
          (c.req ? '<a href="#" class="jumpreq" data-openreq="' + esc(c.req.id) + '">' + esc(c.req.r.title) + '</a>' : esc(c.task_title)) +
          ' — ' + esc(c.text) + ' <span class="meta">' + esc(M.nm(c.actor)) + '</span></li>';
      }).join('') + '</ul>';
      body = '요구사항 ' + M.changedReqs.length + '개에서 ' + M.changes.length + '건이 달라졌습니다 <span class="meta">' + when(since.at) + '부터</span> ' +
        fold('since', '달라진 내용', list);
    } else {
      body = '달라진 것이 없습니다 <span class="meta">' + when(since.at) + '부터</span>';
    }
    rows += '<div class="row"><dt>마지막 확인 이후</dt><dd>' + body + '</dd></div>';
    return section('현재 위치', route(M) + '<dl class="rows rows--wide">' + rows + '</dl>');
  }

  function judge(M) {
    if (!M.entries.length) return section('판단할 것', '<p class="none">판단이 필요한 요구사항이 없습니다.</p>');
    var out = '', shown = [];
    M.entries.forEach(function (x) {
      if (M.group.indexOf(x) < 0) { out += entry(x); return; }
      var gi = -1;
      M.groups.forEach(function (g, i) { if (g.indexOf(x) >= 0) gi = i; });
      if (shown.indexOf(gi) >= 0) return;
      shown.push(gi);
      var G = M.groups[gi], f = G[0].flag;
      var common = G.every(function (y) { return y.flag.text === f.text; });
      out += '<article class="entry" id="e-g' + gi + '"><div class="entry__head"><h3 class="entry__title entry__title--plain">요구사항 ' + G.length + '개</h3></div>' +
        '<dl class="rows"><div class="row row--' + f.tone + '"><dt>' + esc(f.label) + '</dt><dd>' +
        (common ? f.text : '구현 완료 보고만 있고 구현자가 아닌 사람의 확인은 0건') + ' ' +
        fold('grp' + gi, G.length + '개 목록', G.map(function (y) {
          return '<div class="line item"><div class="line__main">' + reqBtn(y) + '<span class="line__state">' + esc(y.m.title) + '</span></div><div class="slot"></div></div>';
        }).join('')) + '</dd></div></dl></article>';
    });
    return section('판단할 것', out, 'sec--judge');
  }

  function done(M) {
    if (!M.done.length) return section('확인된 완료', '<p class="none">구현자가 아닌 사람이 확인해 완료한 요구사항이 아직 없습니다.</p>');
    return section('확인된 완료', M.done.map(function (x) { return line(x, null, true); }).join(''));
  }

  function left(M) {
    var word = { done: '완료', current: '지금', upcoming: '예정' }, out = '';
    M.p.milestones.forEach(function (m, i) {
      var xs = M.reqs.filter(function (x) { return x.m === m && x.r.status !== 'done'; });
      if (!xs.length) return;
      var pm = M.p.progress.milestones[i];
      out += '<div class="ms"><h3 class="ms__h"><span class="ms__t">' + esc(m.title) + '</span><span class="ms__s">중간 목표 ' + (i + 1) + ' · ' + word[pm.state] + '</span></h3>' +
        xs.map(function (x) { return line(x, null, true); }).join('') + '</div>';
    });
    if (!out) out = '<p class="none">남은 요구사항이 없습니다.</p>';
    return section('남은 것', out);
  }

  function excluded(M) {
    var rows = '';
    if (M.later.length) {
      rows += '<div class="row"><dt>후순위</dt><dd>' + M.later.length + '개 ' + fold('later', '목록', '<ul class="plain">' + M.later.map(function (r) {
        return '<li>' + esc(r.title) + (r.note ? ' <span class="meta">' + esc(r.note) + '</span>' : '') + '</li>';
      }).join('') + '</ul>') + '</dd></div>';
    }
    if (M.cancelled.length) {
      rows += '<div class="row"><dt>취소' + DAGGER + '</dt><dd>' + M.cancelled.length + '개 ' + fold('cancel', '목록', '<ul class="plain">' + M.cancelled.map(function (r) {
        return '<li><s>' + esc(r.title) + '</s> <span class="meta">취소 사유: ' + esc(r.reason) + '</span></li>';
      }).join('') + '</ul>') + '</dd></div>';
    }
    if (!rows) return '';
    return section('진척에서 뺀 것', '<dl class="rows rows--wide">' + rows + '</dl>', 'sec--quiet');
  }

  /* ---------- 찾기 ---------- */

  function finder(M) {
    var q = ui.q.trim().toLowerCase();
    var all = M.reqs.map(function (x) {
      var hay = [x.r.title, x.m.title, C.STATUS[x.r.status]].concat(x.signals.map(function (g) { return g.label; }));
      x.r.tasks.forEach(function (t) { hay.push(t.title, t.assignee && t.assignee.name, t.next_owner && t.next_owner.name); });
      return { x: x, key: x.r.status, title: x.r.title, hay: hay.join(' ').toLowerCase() };
    });
    M.later.forEach(function (r) { all.push({ key: 'later', title: r.title, note: r.note, hay: (r.title + ' ' + (r.note || '') + ' 후순위').toLowerCase() }); });
    M.cancelled.forEach(function (r) { all.push({ key: 'cancel', title: r.title, note: '취소 사유: ' + r.reason, sample: true, hay: (r.title + ' ' + r.reason + ' 취소').toLowerCase() }); });
    var names = { all: '전체' };
    Object.keys(C.STATUS).forEach(function (k) { names[k] = C.STATUS[k]; });
    names.later = '후순위'; names.cancel = '취소';
    var hit = all.filter(function (a) { return !q || a.hay.indexOf(q) >= 0; });
    var filters = Object.keys(names).map(function (k) {
      var n = k === 'all' ? hit.length : hit.filter(function (a) { return a.key === k; }).length;
      if (k !== 'all' && !all.some(function (a) { return a.key === k; })) return '';
      return '<button type="button" class="chip" data-status="' + k + '" aria-pressed="' + (ui.status === k) + '"' + (n ? '' : ' disabled') + '>' + names[k] + ' ' + n + '개</button>';
    }).join('');
    var shown = hit.filter(function (a) { return ui.status === 'all' || a.key === ui.status; });
    function mark(t) {
      var e = esc(t);
      if (!q) return e;
      var i = t.toLowerCase().indexOf(q);
      if (i < 0) return e;
      return esc(t.slice(0, i)) + '<mark>' + esc(t.slice(i, i + q.length)) + '</mark>' + esc(t.slice(i + q.length));
    }
    var list = shown.map(function (a) {
      if (a.x) return line(a.x, mark(a.title));
      return '<div class="line"><div class="line__main"><span class="line__plain">' + mark(a.title) + (a.note ? ' <span class="meta">' + esc(a.note) + '</span>' : '') + '</span>' +
        '<span class="line__state">' + names[a.key] + (a.sample ? DAGGER : '') + '</span></div></div>';
    }).join('');
    if (!shown.length) list = '<p class="none">' + (q ? '“' + esc(ui.q.trim()) + '”에 해당하는 요구사항이 없습니다. 제목, 담당자 이름, 상태로 찾을 수 있습니다.' : '해당하는 요구사항이 없습니다.') + '</p>';
    return section(q ? '찾기 결과' : '전체 요구사항',
      '<div class="chips" role="group" aria-label="상태로 걸러 보기">' + filters + '</div>' + list +
      '<p class="back"><button type="button" class="btn" data-exitfind>보고서로 돌아가기</button></p>', 'sec--find');
  }

  /* ---------- 요구사항 상세(제자리에서 열림) ---------- */

  function stateWord(key, state) {
    if (state === 'na') return '해당 없음';
    if (state === 'part') return '일부 통과';
    return STAGE[key][state] || '미실시';
  }
  function detail(M, x) {
    var r = x.r, s = x.s, rows = '';
    var rec = {};
    r.tasks.forEach(function (t) {
      var d = get('tasks/' + t.id);
      if (d.status !== 200 || !d.body.task) return;
      d.body.task.stages.forEach(function (g) { if (g.current && !rec[g.key]) rec[g.key] = g.current; });
    });
    if (s && s.before) {
      rows += '<div class="row"><dt>이전 → 이후' + DAGGER + '</dt><dd><span class="before">' + esc(s.before) + '</span> <span class="arrow" aria-label="에서">→</span> <strong>' + esc(s.after) + '</strong></dd></div>';
    }
    if (s && s.change) {
      rows += '<div class="row row--alert"><dt>요구사항 변경' + DAGGER + '</dt><dd><s>' + esc(s.change.from) + '</s> <span class="arrow" aria-label="에서">→</span> ' + esc(s.change.to) + ' <span class="meta">변경 전에 받은 검증은 효력 없음</span></dd></div>';
    }
    function cell(g) {
      var c = rec[g.key];
      return '<div class="stage stage--' + g.state + '"><span class="stage__l">' + esc(STAGE[g.key].label) + '</span>' +
        '<span class="stage__v">' + esc(stateWord(g.key, g.state)) + '</span>' +
        (c && g.state !== 'none' && g.state !== 'na' ? '<span class="stage__by">' + esc(M.nm(c.by)) + ' · ' + when(c.at) + '</span>' : '') + '</div>';
    }
    var impl = r.stages.filter(function (g) { return g.key === 'impl'; });
    var rest = r.stages.filter(function (g) { return g.key !== 'impl'; });
    var failNote = '';
    r.stages.forEach(function (g) {
      if (g.state === 'fail' && rec[g.key] && rec[g.key].summary) failNote += '<p class="failnote"><span class="flag flag--alert">' + esc(STAGE[g.key].label + ' ' + STAGE[g.key].fail) + '</span> ' + esc(rec[g.key].summary) + '</p>';
    });
    rows += '<div class="row"><dt>검증 단계</dt><dd><div class="stages">' +
      '<div class="stages__g"><span class="stages__cap">구현자의 보고</span><div class="stages__c">' + impl.map(cell).join('') + '</div></div>' +
      '<div class="stages__g stages__g--others"><span class="stages__cap">구현자가 아닌 사람의 확인</span><div class="stages__c">' + rest.map(cell).join('') + '</div></div>' +
      '</div>' + failNote + '</dd></div>';
    if (s && s.checks && s.checks.length) {
      rows += '<div class="row"><dt>종류별 확인' + DAGGER + '</dt><dd><ul class="checks">' + s.checks.map(function (c) {
        var zero = c.pass + c.fail === 0, leftN = c.need - c.pass - c.fail;
        var z = zero && x.stage.impl === 'pass';
        return '<li><span class="checks__t">' + esc(c.type) + '</span><span>필요 ' + c.need + '건 중 통과 ' + c.pass + '건' +
          (c.fail ? ', <b class="bad">실패 ' + c.fail + '건</b>' : '') + (leftN > 0 ? ', ' + (z ? '<b class="bad">확인 0건</b>' : '미확인 ' + leftN + '건') : '') + '</span></li>';
      }).join('') + '</ul></dd></div>';
    }
    var tasks = r.tasks.map(function (t) {
      var bits = '<span class="meta">' + C.STATUS[t.status] + ' · 업무 담당자 ' + esc(M.nm(t.assignee)) + '</span>';
      var sub = '';
      if (t.status !== 'done' && t.next_action) sub += '<div class="task__r"><span class="task__k">다음 조치</span><span>' + esc(M.nm(t.next_owner)) + ' — ' + esc(t.next_action) + '</span></div>';
      if (t.blocked_reason) sub += '<div class="task__r"><span class="task__k">' + (t.status === 'hold' ? '보류 사유' : '막힘 사유') + '</span><span>' + esc(t.blocked_reason) + '</span></div>';
      return '<li class="task"><a href="#" data-noop class="task__t">' + esc(t.title) + '</a> ' + bits + sub + '</li>';
    }).join('');
    if (r.hidden_tasks) tasks += '<li class="task"><span class="meta">열람 제한 업무 ' + r.hidden_tasks + '건</span></li>';
    if (!tasks) tasks = '<li class="task"><span class="meta">등록된 업무가 없습니다.</span></li>';
    rows += '<div class="row"><dt>업무 ' + r.tasks.length + '건</dt><dd><ul class="tasks">' + tasks + '</ul></dd></div>';
    if (s && s.deliverables) {
      rows += '<div class="row"><dt>산출물' + DAGGER + '</dt><dd>' + (s.deliverables.length ? esc(s.deliverables.join(' · ')) : '<span class="meta">아직 없음</span>') + '</dd></div>';
    }
    if (s && s.followup) {
      rows += '<div class="row row--alert"><dt>후속 조치' + DAGGER + '</dt><dd>' + esc(s.followup.text) + ' <span class="meta">' + esc(s.followup.owner) + ' · ' + esc(s.followup.state) + '</span></dd></div>';
    }
    return '<div class="detail"><div class="detail__in"><dl class="rows">' + rows + '</dl>' +
      '<p class="detail__foot"><span class="meta">' + esc(x.m.title) + ' · ' + C.STATUS[r.status] + '</span><button type="button" class="btn" data-close>닫기</button></p></div></div>';
  }

  /* ---------- 그리기 ---------- */

  var doc = document.getElementById('doc');
  var M = null;

  function render() {
    M = build();
    var p = M.p, now = new Date();
    document.getElementById('projects').innerHTML = M.home.projects.map(function (x) {
      return '<a href="#' + x.id + '"' + (x.id === p.id ? ' aria-current="page"' : '') + '>' + esc(x.name) + '</a>';
    }).join('');
    var head = '<header class="head"><div class="head__date"><span>' + dateOnly(now) + ' ' + pad(now.getHours()) + ':' + pad(now.getMinutes()) + ' 기준</span>' +
      '<span class="head__note"><span class="dgk">†</span> 표시는 예시 데이터</span></div>' +
      '<div class="head__b"><h1 class="head__name">' + esc(p.name) + '</h1><p class="head__goal">' + esc(p.goal) + '</p>' + lead(M) + '</div></header>';
    var body = (ui.listing || ui.q.trim()) ? finder(M)
      : where(M) + judge(M) + done(M) + left(M) + excluded(M) +
        '<p class="tail"><button type="button" class="link" data-listing>전체 요구사항 목록</button></p>';
    doc.className = 'doc' + (ui.animate ? ' doc--draw' : '');
    doc.innerHTML = head + body;
    document.title = 'Thread · ' + p.name + ' 현황 보고';
    ui.animate = false;
  }

  function closeDetail(focusBack) {
    var open = doc.querySelector('.slot.is-open');
    if (!open) return;
    var item = open.closest('.item');
    open.classList.remove('is-open');
    var btn = item.querySelector('.req');
    btn.setAttribute('aria-expanded', 'false');
    item.classList.remove('is-open');
    var el = open;
    setTimeout(function () { if (!el.classList.contains('is-open')) el.innerHTML = ''; }, 240);
    if (focusBack) btn.focus();
  }
  function openDetail(btn) {
    var item = btn.closest('.item'), slot = item.querySelector(':scope > .slot');
    var was = slot.classList.contains('is-open');
    closeDetail(false);
    if (was) return;
    var x = M.reqs.filter(function (y) { return y.id === btn.dataset.req; })[0];
    if (!x) return;
    slot.innerHTML = detail(M, x);
    void slot.offsetHeight;
    slot.classList.add('is-open');
    item.classList.add('is-open');
    btn.setAttribute('aria-expanded', 'true');
  }
  function jumpTo(id, open) {
    if (ui.listing || ui.q) { ui.listing = false; ui.q = ''; document.getElementById('find').value = ''; render(); }
    var el = document.getElementById('e-' + id);
    if (!el) {
      M.groups.forEach(function (g, i) {
        if (g.some(function (x) { return x.id === id; })) el = document.getElementById('e-g' + i);
      });
      if (el) {
        var t = el.querySelector('[data-toggle]'), box = el.querySelector('.fold');
        if (box.hidden) { box.hidden = false; t.setAttribute('aria-expanded', 'true'); }
      }
    }
    var btn = el && el.querySelector('.req[data-req="' + id + '"]');
    if (!el) { btn = doc.querySelector('.req[data-req="' + id + '"]'); el = btn && btn.closest('.item'); }
    if (!el) return;
    var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
    el.classList.remove('is-hit'); void el.offsetWidth; el.classList.add('is-hit');
    if (btn) {
      btn.focus({ preventScroll: true });
      if (open && btn.getAttribute('aria-expanded') !== 'true') openDetail(btn);
    }
  }

  doc.addEventListener('click', function (e) {
    var t = e.target.closest('button, a');
    if (!t || !doc.contains(t)) return;
    if (t.matches('a[href="#"]')) e.preventDefault();
    if (t.classList.contains('req')) return openDetail(t);
    if (t.dataset.jump) return jumpTo(t.dataset.jump, false);
    if (t.dataset.openreq) return jumpTo(t.dataset.openreq, true);
    if (t.dataset.toggle) {
      var box = document.getElementById(t.dataset.toggle), on = box.hidden;
      box.hidden = !on; t.setAttribute('aria-expanded', String(on));
      return;
    }
    if ('close' in t.dataset) return closeDetail(true);
    if ('listing' in t.dataset) { ui.listing = true; ui.status = 'all'; render(); window.scrollTo(0, 0); doc.querySelector('.chip').focus(); return; }
    if ('exitfind' in t.dataset) { ui.listing = false; ui.q = ''; ui.status = 'all'; document.getElementById('find').value = ''; render(); return; }
    if (t.dataset.status) { ui.status = t.dataset.status; render(); var c = doc.querySelector('.chip[data-status="' + ui.status + '"]'); if (c) c.focus(); }
  });

  var findEl = document.getElementById('find');
  findEl.addEventListener('input', function () { ui.q = findEl.value; ui.status = 'all'; render(); });
  document.addEventListener('keydown', function (e) {
    if (e.key === '/' && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName)) { e.preventDefault(); findEl.focus(); return; }
    if (e.key === 'Escape') {
      if (document.activeElement === findEl && (ui.q || ui.listing)) { ui.q = ''; ui.listing = false; findEl.value = ''; render(); return; }
      closeDetail(true);
    }
  });

  var viewerEl = document.getElementById('viewer');
  viewerEl.innerHTML = VIEWERS.map(function (id) {
    var me = get('home', id).body.me;
    return '<option value="' + id + '">' + esc(me.name) + ' · ' + esc(me.team) + '</option>';
  }).join('');
  viewerEl.addEventListener('change', function () { ui.uid = viewerEl.value; ui.animate = true; render(); });

  function route_() {
    var h = (location.hash || '').replace('#', '');
    if (/^p\d+$/.test(h)) ui.pid = h;
    ui.animate = true; ui.listing = false; ui.q = ''; findEl.value = '';
    render();
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', route_);
  window.ThreadBrief = { state: st, render: render, ui: ui };
  route_();
})();
