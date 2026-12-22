(() => {
  'use strict';
  const st = ThreadCore.seed();
  const get = (path, userId) => ThreadCore.handle(st, { method: 'GET', path, query: {}, userId }).body;
  const VIEWERS = ['u_me', 'u_dev', 'ai_claude'];
  const PROJECTS = ['p1', 'p0', 'p2', 'p3'];
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const down = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6l5 5 5-5"/></svg>';
  const tip = '<svg width="12" height="16" viewBox="0 0 12 16" fill="none" stroke="currentColor" stroke-width="4" aria-hidden="true"><path d="M2 2l6 6-6 6"/></svg>';

  const ui = { user: 'u_me', filter: 'all', q: '', open: new Set(), out: false, pid: 'p1' };
  const asked = new URLSearchParams(location.search).get('as');
  if (VIEWERS.includes(asked)) ui.user = asked;

  // 화면 표시를 위한 읽기 전용 계산. 업무 규칙은 core.js에만 있다.
  function read(r, sample, mine) {
    const s = (sample.reqs || {})[r.id] || {};
    const stage = Object.fromEntries(r.stages.map((x) => [x.key, x.state]));
    const checkOnly = r.tasks.length > 0 && r.tasks.every((t) => t.track === 'check');
    const funcName = checkOnly ? '제3자 검수' : '제3자 기능 검증';
    const checks = s.checks || [];
    const built = stage.impl === 'pass';
    const done = r.status === 'done';
    const need = checks.reduce((n, c) => n + c.need, 0);
    const pass = checks.reduce((n, c) => n + c.pass, 0);
    const steps = ['func', 'field'].filter((k) => stage[k] && stage[k] !== 'na');
    const share = done ? 1 : need ? pass / need : steps.length ? steps.filter((k) => stage[k] === 'pass').length / steps.length : 0;
    const started = built || pass > 0;
    const fails = [], lacks = [];
    if (!done) {
      checks.filter((c) => c.fail).forEach((c) => fails.push(`${c.type} ${c.fail}건 실패`));
      if (!fails.length && stage.func === 'fail') fails.push(`${funcName} 실패`);
      if (stage.func === 'redo') fails.push(`${funcName} 재검증 필요`);
      if (started) {
        checks.filter((c) => !c.pass && !c.fail).forEach((c) => lacks.push(`${c.type} ${c.need}건 미실시`));
        if (!checks.length) {
          if (stage.func === 'none') lacks.push(`${funcName} 미실시`);
          else if (stage.func === 'pass' && stage.field === 'none') lacks.push('실사용자 검증 미실시');
        }
      }
    }
    const blocked = r.status === 'blocked';
    const my = mine.filter((x) => x.requirement && x.requirement.id === r.id);
    const problem = blocked || fails.length > 0 || lacks.length > 0 || !!s.followup;
    return { r, s, stage, funcName, checks, built, done, need, pass, share, fails, lacks, blocked, my, problem,
      major: !done && (blocked || fails.length > 0 || my.length > 0) };
  }

  const reasonOf = (v) => (v.r.tasks.find((t) => t.status === v.r.status && t.blocked_reason) || {}).blocked_reason || '';

  // 증명 칸의 말. 정상인 것은 한 줄, 빠진 것이 있으면 무엇이 빠졌는지 적는다.
  function caption(v) {
    const { r } = v, out = [];
    if (v.done) {
      out.push(v.checks.length ? `${v.checks.map((c) => `${c.type} ${c.pass}건`).join(', ')} 모두 통과` : '제3자 기능 검증, 실사용자 검증 통과');
      if (v.s.followup) out.push(`<strong class="bad">완료 후 문제 보고 1건, ${esc(v.s.followup.state)}</strong>`);
      return out;
    }
    if (v.blocked) {
      out.push(`<strong class="bad">막힘</strong> ${esc(reasonOf(v))}`);
      return out;
    }
    if (v.fails.length || v.lacks.length) {
      const claim = v.built && !v.fails.length ? (v.stage.func === 'pass' && !v.checks.length ? '제3자 기능 검증 통과, ' : '구현 완료, ') : '';
      out.push(`${claim}${[v.fails.length ? `<strong class="bad">${esc(v.fails.join(', '))}</strong>` : '', v.lacks.length ? `<strong class="lack">${esc(v.lacks.join(', '))}</strong>` : ''].filter(Boolean).join(', ')}`);
      if (v.pass) out.push(`구현 완료, ${v.s.change ? '현행 기준 ' : ''}확인 ${v.need}건 중 ${v.pass}건 통과`);
      return out;
    }
    const why = r.status === 'hold' ? reasonOf(v) : '';
    out.push(why ? `<strong>${esc(ThreadCore.STATUS[r.status])}</strong> ${esc(why)}` : esc(ThreadCore.STATUS[r.status]));
    if (r.hidden_tasks) out.push(`열람 제한 업무 ${r.hidden_tasks}건`);
    return out;
  }

  const kindOf = (t) => (t.isDecision ? '결정 대기' : '인계받은 업무');

  function rowHtml(v) {
    const { r, s } = v, open = ui.open.has(r.id);
    const cap = caption(v);
    // 더 볼 것이 없는 줄은 선 위에 한 마디만 얹어 한 줄로 끝낸다.
    const inline = !v.major && (v.done || !v.built);
    const track = inline
      ? `<span class="thread${v.done ? ' full' : ''}"><i></i><span class="cap">${cap.shift()}</span><i></i>${v.done ? tip : ''}</span>`
      : `<span class="path${v.built ? ' built' : ''}" aria-hidden="true">${v.share ? `<i style="--p:${v.share.toFixed(3)}"></i>` : ''}</span>`;
    const cls = ['req', v.done ? 'done' : '', v.major ? 'major' : ''].filter(Boolean).join(' ');
    return `<li class="${cls}" id="req-${r.id}"><h3><button class="row grid" data-req="${r.id}" aria-expanded="${open}" aria-controls="det-${r.id}">
      <span class="b">${s.before ? `<span class="sr">이전: </span>${esc(s.before)}` : ''}</span>
      <span class="m">${track}
        ${cap.map((c, i) => `<span class="cap${i || inline ? '' : ' first'}">${c}</span>`).join('')}
        ${v.my.length ? `<span>${v.my.map((t) => `<span class="chip">${kindOf(t)}</span>`).join(' ')}</span>` : ''}</span>
      <span class="a"><span class="sr">이후: </span>${esc(r.title)}${s.change ? '<span class="changed">요구사항 변경, 종전 확인은 효력 없음</span>' : ''}<span class="chev">${down}</span></span>
    </button></h3>${open ? detailHtml(v) : ''}</li>`;
  }

  function detailHtml(v) {
    const { r, s } = v;
    const word = { pass: ['통과', 'ok'], fail: ['실패', 'bad'], redo: ['재검증 필요', 'bad'], part: ['일부 통과', 'lack'], none: ['미실시', 'none'] };
    const line = (name, state, words, extra = '', cls = '') => {
      const [w, c] = word[state] || word.none;
      return `<tr><th scope="row">${name}${extra}</th><td class="${cls || c}">${words || w}</td></tr>`;
    };
    const stale = s.change || r.tasks.some((t) => t.stages.some((x) => x.key === 'func' && x.previous && x.previous.text === '통과' && t.criteria_version > 1));
    const sub = v.checks.map((c) => {
      const left = c.need - c.pass - c.fail;
      const bits = [c.pass ? `${c.pass}건 통과` : '', c.fail ? `${c.fail}건 실패` : '', left ? `${left}건 미실시` : ''].filter(Boolean).join(', ');
      const cl = c.fail ? 'bad' : c.pass === c.need ? 'ok' : !c.pass && v.built ? 'lack' : 'none';
      return `<tr class="sub"><th scope="row">${esc(c.type)} ${c.need}건</th><td class="${cl}">${c.pass === c.need ? '모두 통과' : bits}</td></tr>`;
    }).join('');
    const rows = [];
    if (v.stage.impl !== 'na') rows.push(line('구현', v.stage.impl, v.stage.impl === 'pass' ? '구현 완료' : '', '<small>구현자 보고</small>', v.stage.impl === 'pass' ? 'plain' : ''));
    if (v.stage.func !== 'na') rows.push(line(v.funcName, v.stage.func, '', stale ? '<small>종전 기준 통과는 효력 없음</small>' : '') + sub);
    if (v.stage.field !== 'na') rows.push(line('실사용자 검증', v.stage.field));
    if (v.stage.deploy !== 'na') rows.push(line('운영 배포', v.stage.deploy, v.stage.deploy === 'pass' ? '배포됨' : ''));

    const tasks = r.tasks.map((t) => {
      const my = v.my.find((x) => x.id === t.id);
      return `<li class="task" id="task-${t.id}" tabindex="-1">${my ? `<span class="chip">${kindOf(my)}</span><br>` : ''}<a href="#" data-task>${esc(t.title)}</a>
        <dl><dt>상태</dt><dd>${esc(ThreadCore.STATUS[t.status])}</dd>
        ${t.blocked_reason ? `<dt>${t.status === 'hold' ? '보류 사유' : '막힘 사유'}</dt><dd>${esc(t.blocked_reason)}</dd>` : ''}
        ${t.next_action ? `<dt>다음 조치</dt><dd>${esc(t.next_action)}</dd>` : ''}
        ${t.next_owner ? `<dt>다음 조치 담당자</dt><dd>${esc(t.next_owner.name)}(${esc(t.next_owner.team)})</dd>` : ''}
        ${v.fails.length && t.failing.length ? `<dt>진행 상황</dt><dd>${esc(t.current_state)}</dd>` : ''}</dl></li>`;
    }).join('');

    const left = [];
    if (s.change) left.push(`<section><h4>요구사항 변경</h4><dl class="pair"><dt>종전</dt><dd><s>${esc(s.change.from)}</s></dd><dt>현행</dt><dd>${esc(s.change.to)}</dd></dl></section>`);
    else if (s.after) left.push(`<section><h4>${v.done ? '달라진 것' : '완료되면 달라지는 것'}</h4><p>${esc(s.after)}</p></section>`);
    left.push(`<section><h4>산출물</h4>${(s.deliverables || []).length ? `<ul>${s.deliverables.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>` : `<p class="note">${s.deliverables ? '아직 없음' : '기록 없음'}</p>`}</section>`);

    return `<div class="detail grid" id="det-${r.id}"><div>${left.join('')}</div>
      <div><h4>구현과 증명</h4>${rows.length ? `<table class="res"><tbody>${rows.join('')}</tbody></table>` : '<p class="note">확인할 단계가 아직 없음</p>'}
      ${s.followup ? `<h4 class="bad">완료 후 후속 조치</h4><p>${esc(s.followup.text)}</p><p class="note">다음 조치 담당자 ${esc(s.followup.owner)}, ${esc(s.followup.state)}</p>` : ''}</div>
      <div><h4>업무</h4>${tasks ? `<ul>${tasks}</ul>` : r.hidden_tasks ? '' : '<p class="note">등록된 업무 없음</p>'}
      ${r.hidden_tasks ? `<p class="note">열람 제한 업무 ${r.hidden_tasks}건</p>` : ''}</div></div>`;
  }

  let data;
  function load() {
    const p = get('projects/' + ui.pid, ui.user), home = get('home', ui.user);
    const mine = [...home.decisions.map((t) => ({ ...t, isDecision: true })), ...home.handoffs].filter((t) => t.project.id === ui.pid);
    const sample = (window.ThreadSample || {})[ui.pid] || {};
    const ms = p.milestones.map((m, i) => ({ ...m, prog: p.progress.milestones[i], v: m.requirements.map((r) => read(r, sample, mine)) }));
    data = { p, mine, sample, ms, all: ms.flatMap((m) => m.v), cancelled: sample.cancelled || [], later: p.later || [] };
  }

  const hay = (v) => [v.r.title, v.s.before, v.s.after, ...(v.s.deliverables || []), ...v.r.tasks.map((t) => t.title)].join(' ').toLowerCase();
  function matches(v) {
    const f = { all: true, problem: v.problem, left: !v.done, done: v.done }[ui.filter];
    return f && (!ui.q || hay(v).includes(ui.q.toLowerCase()));
  }

  function boardHtml() {
    const { p, ms, all, sample } = data;
    const rec = all.filter((v) => v.s.before).length;
    const stateWord = { done: '중간 목표', current: '현재 중간 목표', upcoming: '중간 목표' };
    const body = ms.map((m) => {
      const v = m.v.filter(matches);
      if (!v.length) return '';
      return `<section class="ms ${m.prog.state}"><h2><span class="p">${stateWord[m.prog.state]}</span><span class="t">${esc(m.title)}</span><span class="n">요구사항 ${m.prog.total}개 중 ${m.prog.done}개 완료</span></h2><ul>${v.map(rowHtml).join('')}</ul></section>`;
    }).join('');
    return `<div class="cols grid"><div><b>이전</b>${rec === all.length ? '' : rec ? `요구사항 ${all.length}개 중 ${rec}개만 기록됨` : '기록 없음'}</div><div><b>증명</b>구현자가 아닌 사람·AI의 확인</div><div><b>이후</b>요구사항</div></div>
      ${body || '<p class="empty">조건에 맞는 요구사항이 없음<button data-reset>전체 보기</button></p>'}`;
  }

  function outHtml() {
    const q = ui.q.toLowerCase();
    const hit = (x) => !q || (x.title + (x.note || x.reason || '')).toLowerCase().includes(q);
    const later = data.later.filter(hit), cancelled = data.cancelled.filter(hit);
    if (!later.length && !cancelled.length) return '';
    const open = ui.out || !!q;
    const count = [later.length ? `후순위 ${later.length}개` : '', cancelled.length ? `취소 ${cancelled.length}개` : ''].filter(Boolean).join(', ');
    return `<button data-out aria-expanded="${open}"><span><b>${count}</b> 진척에서 제외한 요구사항</span>${down}</button>
      ${open ? `<ul>${later.map((r) => `<li><span>후순위</span><span>${esc(r.title)}</span><span>${esc(r.note)}</span></li>`).join('')}${cancelled.map((r) => `<li><span>취소</span><s>${esc(r.title)}</s><span>${esc(r.reason)}</span></li>`).join('')}</ul>` : ''}`;
  }

  function wholeHtml() {
    const { p, all } = data;
    const done = p.progress.done, total = p.progress.total;
    const built = all.filter((v) => !v.done && v.built).length;
    const part = (cls, n, label) => (n ? `<li class="${cls}" style="--n:${n}"><i></i><span><b>${n}개</b> ${label}</span></li>` : '');
    const pace = p.pace && p.pace.eta_days ? `<p class="pace">최근 ${p.pace.window_days}일 동안 ${p.pace.done_recent}개 완료, 이 속도면 약 ${p.pace.eta_days}일 뒤 끝남</p>` : '';
    return `<section class="whole grid" aria-label="프로젝트 진척"><p class="b"><span class="sr">이전: </span>${esc(p.start)}</p>
      <div><p class="left">요구사항 ${total}개 중 ${total - done}개 남음</p>
      <ul class="parts">${part('proven', done, '완료')}${part('built', built, '구현 완료, 확인 남음')}${part('rest', total - done - built, '작업 남음')}</ul>${pace}</div>
      <p class="a"><span class="sr">목표: </span>${esc(p.goal)}</p></section>`;
  }

  function mineHtml() {
    const { mine } = data, me = VIEWERS.includes(ui.user) && get('home', ui.user).me;
    if (!mine.length) return `<p class="nomine">이 프로젝트에 ${esc(me.name)} 님이 처리할 업무 없음</p>`;
    return `<section class="mine grid" aria-label="처리할 업무"><h2>처리할 업무 ${mine.length}건</h2><ul>${mine.map((t) =>
      `<li><a href="#${ui.pid}/${t.requirement.id}/${t.id}" data-jump="${t.requirement.id}" data-to="${t.id}"><span class="kind">${kindOf(t)}</span><span class="act" title="${esc(t.next_action)}">${esc(t.next_action)}</span>${down}</a></li>`).join('')}</ul></section>`;
  }

  const FILTERS = [['all', '전체'], ['problem', '문제·미실시'], ['left', '남은 요구사항'], ['done', '완료']];
  function render(draw) {
    load();
    const { p, all } = data, main = $('#main');
    document.title = `${p.name} · Thread`;
    main.className = (all.some((v) => v.s.before) ? '' : 'nobefore') + (draw ? ' draw' : '');
    $('#projects').innerHTML = PROJECTS.map((id) => { const x = get('projects/' + id, ui.user); return x && x.name ? `<a href="#${id}" title="${esc(x.name)}"${id === ui.pid ? ' aria-current="page"' : ''}><span>${esc(x.name)}</span></a>` : ''; }).join('');
    main.innerHTML = `<h1 class="sr">${esc(p.name)}</h1>${wholeHtml()}${mineHtml()}
      <div class="tools"><label class="find"><span class="sr">요구사항 찾기</span><input id="q" type="search" placeholder="요구사항·업무·산출물 찾기" value="${esc(ui.q)}"></label>
      <div class="filters" role="group" aria-label="걸러 보기">${FILTERS.map(([k, w]) => `<button data-filter="${k}" aria-pressed="${ui.filter === k}">${w}</button>`).join('')}</div>
      <span class="shown" role="status"></span>
      ${data.sample.reqs ? `<span class="sample"><b>예시 데이터</b> 이전 상태, 확인 건수, 산출물${ui.pid === 'p1' ? ', 요구사항 변경, 완료 후 문제, 취소' : ''}</span>` : ''}</div>
      <div class="board" id="board" tabindex="-1"></div><section class="out" id="out" aria-label="진척에서 제외한 요구사항"></section>`;
    list();
  }
  function list() {
    $('#board').innerHTML = boardHtml();
    $('#out').innerHTML = outHtml();
    const n = data.all.filter(matches).length;
    $('.shown').textContent = n === data.all.length ? '' : `요구사항 ${data.all.length}개 중 ${n}개 표시`;
    document.querySelectorAll('[data-filter]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.filter === ui.filter));
  }
  function jump(rid, tid) {
    ui.filter = 'all'; ui.q = ''; $('#q').value = ''; ui.open.add(rid);
    list();
    const li = $('#req-' + rid), task = tid && $('#task-' + tid);
    if (!li) return;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    li.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
    const to = task || $('.row', li);
    to.focus({ preventScroll: true });
    to.classList.add('hit');
  }

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-req],[data-jump],[data-filter],[data-out],[data-reset],[data-task]');
    if (!el) return;
    const d = el.dataset;
    $('#main').classList.remove('draw');
    if (d.req) { ui.open.has(d.req) ? ui.open.delete(d.req) : ui.open.add(d.req); list(); $(`[data-req="${d.req}"]`).focus({ preventScroll: true }); }
    else if (d.jump) { e.preventDefault(); history.replaceState(null, '', '#' + ui.pid + '/' + d.jump); jump(d.jump, d.to); }
    else if (d.filter) { ui.filter = d.filter; list(); }
    else if ('out' in d) { ui.out = !ui.out; list(); $('[data-out]').focus({ preventScroll: true }); }
    else if ('reset' in d) { ui.filter = 'all'; ui.q = ''; $('#q').value = ''; list(); $('#q').focus(); }
    else if ('task' in d) e.preventDefault();
  });
  document.addEventListener('input', (e) => { if (e.target.id === 'q') { ui.q = e.target.value.trim(); list(); } });

  const names = VIEWERS.map((id) => [id, get('home', id).me.name]);
  $('#viewer').innerHTML = names.map(([id, n]) => `<option value="${id}">${esc(n)}</option>`).join('');
  $('#viewer').value = ui.user;
  $('#viewer').addEventListener('change', (e) => { ui.user = e.target.value; ui.open.clear(); render(); });

  function route() {
    const [pid, rid, tid] = location.hash.slice(1).split('/');
    if (location.hash === '#board') return;
    ui.pid = PROJECTS.includes(pid) ? pid : 'p1';
    ui.open.clear(); ui.filter = 'all'; ui.q = ''; ui.out = false;
    render(true); scrollTo(0, 0);
    if (rid) jump(rid, tid);
  }
  addEventListener('hashchange', route);
  route();
})();
