(() => {
  const st = ThreadCore.seed();
  const PIDS = ['p0', 'p1', 'p2', 'p3'];
  const VIEWERS = { u_me: '한서윤(기획)', u_dev: '박도현(개발)', ai_claude: 'Claude(AI)' };
  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const S = { user: 'u_me', pid: 'p1', rid: null, q: '', f: '' };
  const api = path => ThreadCore.handle(st, { method: 'GET', path, query: {}, userId: S.user }).body;
  let D;

  // 볼 권한이 없는 프로젝트는 있는 티를 내지 않는다
  const pids = () => PIDS.filter(id => api('projects/' + id).milestones);

  /* ---------- 읽어서 계산 ---------- */
  function load() {
    const p = api('projects/' + S.pid), home = api('home'), sm = (window.ThreadSample || {})[S.pid] || { reqs: {}, cancelled: [] };
    const seen = new Set();
    const mine = [...home.decisions.map(t => ({ t, k: '결정 대기' })), ...home.handoffs.map(t => ({ t, k: '인계받은 업무' }))]
      .filter(x => x.t.project.id === S.pid && x.t.requirement && !seen.has(x.t.id) && seen.add(x.t.id));
    const changed = new Set(home.since.changes.filter(c => c.project && c.project.id === S.pid).map(c => c.task_id));
    const reqs = p.milestones.flatMap((m, mi) => m.requirements.map(r => {
      const x = { ...r, m, mi, sm: sm.reqs[r.id] || {}, changed: r.tasks.some(t => changed.has(t.id)) };
      x.v = verdict(x); x.s = status(x); return x;
    }));
    // 같은 순서값이면 원래 순서를 지킨다
    const left = reqs.filter(r => r.status !== 'done').sort((a, b) => a.s.o - b.s.o);
    const done = reqs.filter(r => r.status === 'done').sort((a, b) => String(b.done_at).localeCompare(a.done_at));
    D = { p, sm, mine, reqs, left, done };
  }
  const stage = (r, k) => (r.stages.find(s => s.key === k) || {}).state;
  const live = r => r.stages.filter(s => s.state !== 'na');
  const zero = r => stage(r, 'impl') === 'pass' && (r.sm.checks || []).filter(c => c.need && !c.pass && !c.fail);

  // 실제로 어디까지 확인됐는가
  function verdict(r) {
    const s = k => stage(r, k), L = live(r);
    if (r.status === 'done') return { t: '요구대로 완료', tone: 'ok' };
    if (L.some(x => x.state === 'fail')) return { t: '검증 실패', tone: 'alert' };
    if (!L.length) return { t: '확인한 기록 없음', tone: '' };
    if (s('impl') === 'pass' && s('func') === 'none') return { t: '구현자 보고만 있음', tone: 'alert' };
    if (s('impl') === 'pass' && s('func') === 'part') return { t: '일부 업무만 제3자 기능 검증 통과', tone: '' };
    if (s('func') === 'pass' && s('field') === 'none') return { t: '실사용자 검증 미실시', tone: '' };
    if (s('field') === 'pass' && s('deploy') === 'none') return { t: '운영 배포 미실시', tone: '' };
    if (s('impl') === 'na') return { t: '제3자 검수 미실시', tone: '' };
    if (s('impl') === 'none') return { t: '구현 완료 보고 없음', tone: '' };
    return { t: ThreadCore.STATUS[r.status], tone: '' };
  }
  // 더미에서 한 장에 붙는 말 하나
  function status(r) {
    if (r.status === 'done') return r.sm.followup ? { t: '완료 후 후속 조치 · ' + r.sm.followup.state, alert: 1 } : { t: day(r.done_at) + ' 완료' };
    const z = zero(r) || [];
    if (r.v.t === '검증 실패') return { t: r.v.t + (z.length ? ` · ${z.map(c => c.type).join(', ')} 확인 0건` : ''), alert: 1, o: 0 };
    if (r.status === 'blocked') return { t: r.tasks.some(t => t.status === 'blocked' && (t.decision_open || D0(t))) ? '막힘 · 결정 대기' : '막힘', alert: 1, o: 1 };
    if (r.v.t === '구현자 보고만 있음') return { t: r.v.t, alert: 1, o: 2 };
    if (r.status === 'doing') return { t: '진행 중' + (stage(r, 'func') === 'pass' ? ' · ' + r.v.t : ''), o: 3 };
    return { t: ThreadCore.STATUS[r.status], o: r.status === 'todo' ? 4 : 5 };
  }
  const D0 = t => api('home').decisions.some(d => d.id === t.id);
  const day = iso => { const d = new Date(iso); return `${d.getMonth() + 1}월 ${d.getDate()}일`; };
  const who = o => !o ? '담당자 미정' : o.id === S.user ? '나' : `${o.name}(${o.team})`;
  const mineOf = r => D.mine.filter(x => x.t.requirement.id === r.id);

  /* ---------- 그리기 ---------- */
  function hit(r) {
    if (S.f === 'changed' && !r.changed) return false;
    if (S.f && S.f !== 'changed' && r.m.id !== S.f) return false;
    const q = S.q.trim().toLowerCase();
    return !q || [r.title, r.s.t, ...r.tasks.map(t => t.title), ...(r.sm.deliverables || [])].join(' ').toLowerCase().includes(q);
  }
  function sheet(r, quiet) {
    const cur = r.id === S.rid;
    const s = cur ? '가운데에 펼침' : quiet ? '' : r.s.t;
    return `<li><button class="sheet ${s ? 'has-s' : ''}" data-r="${r.id}" ${cur ? 'aria-current="true"' : ''} title="${esc(r.title)}"><span class="t">${esc(r.title)}</span>${s ? `<span class="s ${!cur && r.s.alert ? 'alert' : ''}">${esc(s)}</span>` : ''}</button></li>`;
  }
  function pile(list) {
    // 같은 말이 셋 이상 이어지면 묶음 위에 한 번만 적는다
    let h = '', i = 0;
    while (i < list.length) {
      let j = i; while (j < list.length && list[j].s.t === list[i].s.t) j++;
      const run = j - i >= 3, g = list.slice(i, j);
      h += (run ? `<p class="run ${g[0].s.alert ? 'alert' : ''}">${esc(g[0].s.t)} ${g.length}개</p>` : '') + `<ul>${g.map(r => sheet(r, run)).join('')}</ul>`;
      i = j;
    }
    return h;
  }
  function piles() {
    const L = D.left.filter(hit), O = D.done.filter(hit), on = S.q.trim() || S.f;
    $('#left').innerHTML = L.length ? pile(L) : `<div class="empty">${on ? '찾은 요구사항 없음' : '남은 요구사항 없음'}</div>`;
    $('#done').innerHTML = O.length ? pile(O) : `<div class="empty">${on ? '찾은 요구사항 없음' : '아직 없음'}</div>`;
    $('#found').innerHTML = on ? `전체 ${D.reqs.length}개 중 <b>${L.length + O.length}개</b> 찾음` : '';
  }

  function action(r) {
    const my = mineOf(r)[0], fu = r.sm.followup;
    if (my) return band(my.t, my.k, true, my.k === '결정 대기');
    if (r.status === 'done') return fu ? `<div class="act other"><p class="k"><b class="alertx">완료 후 후속 조치 · ${esc(fu.state)}</b> · ${esc(fu.owner)}</p><p class="n">${esc(fu.text)}</p></div>` : '';
    const open = r.tasks.filter(t => t.status !== 'done' && t.next_action);
    const t = open.find(t => t.failing.length) || open.find(t => t.status === 'blocked') || open[0];
    if (!t) return `<div class="act other"><p class="k">다음 조치</p><p class="n">${r.hidden_tasks ? `열람 제한 업무 ${r.hidden_tasks}건` : '등록된 업무 없음'}</p></div>`;
    return band(t, `다음 조치 · ${who(t.next_owner)}`, false);
  }
  const band = (t, k, mine, dec) => `<div class="act ${mine ? '' : 'other'}"><p class="k">${esc(k)}</p><p class="n">${esc(t.next_action)}</p>${t.blocked_reason ? `<p class="w">${t.status === 'hold' ? '보류' : '막힘'} 사유: ${esc(t.blocked_reason)}</p>` : ''}${mine ? `<a class="btn" href="#" data-stop>${dec ? '결정하기' : '업무 열기'}</a>` : ''}</div>`;

  function wish(r) {
    const s = r.sm, c = s.change;
    if (!s.after) return `<p class="why">이전·이후 기록 없음</p>`;
    return `<dl class="wish"><dt>이전</dt><dd>${esc(s.before)}</dd><dt>이후</dt><dd class="after">${esc(s.after)}</dd>
      ${c ? `<div class="change"><dt><b class="alertx">요구사항 변경 · 변경 전 검증은 효력 없음</b></dt><dd><del>${esc(c.from)}</del><br>${esc(c.to)}</dd></div>` : ''}</dl>`;
  }
  function results(r) {
    const chk = !live(r).some(s => s.key === 'impl');
    const name = { impl: '구현(구현자 보고)', func: chk ? '제3자 검수' : '제3자 기능 검증', field: '실사용자 검증', deploy: '운영 배포' };
    const word = (k, s) => s === 'pass' ? { impl: '완료', deploy: '배포됨' }[k] || '통과' : { fail: '실패', part: '일부 통과', none: '미실시' }[s] || s;
    const L = live(r), started = L.some(s => s.state !== 'none');
    const rows = started ? L.map(s => `<dt>${name[s.key]}</dt><dd class="${s.state === 'fail' ? 'alertx' : ''}">${word(s.key, s.state)}</dd>`).join('') : '';
    const z = zero(r) || [];
    const cs = (r.sm.checks || []).map(c => {
      const rest = c.need - c.pass - c.fail;
      const t = c.pass === c.need ? `${c.need}건 모두 통과` : !c.pass && !c.fail ? `${c.need}건 중 0건 확인` : `${c.need}건 중 ` + [`${c.pass}건 통과`, c.fail && `${c.fail}건 실패`, rest && `${rest}건 남음`].filter(Boolean).join(', ');
      return `<dt>${esc(c.type)} 확인</dt><dd class="${c.fail || z.includes(c) ? 'alertx' : ''}">${t}</dd>`;
    }).join('');
    const d = r.sm.deliverables || [];
    const why = r.tasks.find(t => t.failing.length) || r.tasks.find(t => t.status === 'blocked');
    return `<p class="verdict ${r.v.tone}">${esc(r.v.t)}</p>${why && why.current_state ? `<p class="why">${esc(why.current_state)}</p>` : ''}
      <dl class="res">${rows}${rows && cs ? '<div class="gap"></div>' : ''}${cs}${d.length ? `<div class="gap"></div><dt>산출물</dt><dd>${d.map(esc).join('<br>')}</dd>` : ''}</dl>`;
  }
  function tasks(r) {
    const n = r.tasks.length, h = r.hidden_tasks;
    if (!n && !h) return '';
    return `<details class="tasks"><summary>업무 ${n}건${h ? ` · 열람 제한 업무 ${h}건` : ''} 보기</summary><ul>${r.tasks.map(t => `<li><a href="#" data-stop>${esc(t.title)}</a><span>${ThreadCore.STATUS[t.status]}</span><p>${t.next_action ? `다음 조치 · ${esc(who(t.next_owner))}: ${esc(t.next_action)}` : esc(t.current_state)}</p></li>`).join('')}</ul></details>`;
  }
  function center() {
    const r = D.reqs.find(x => x.id === S.rid);
    const rest = D.mine.filter(x => !r || x.t !== (mineOf(r)[0] || {}).t);
    const shown = S.all ? rest : rest.slice(0, 3);
    $('#open').innerHTML = `<h2 class="colh">${D.mine.length ? `<span style="all:unset">내가 처리할 업무 <b>${D.mine.length}건</b></span>` : '내가 처리할 업무 없음'}${rest.length > 3 && !S.all ? `<button class="more" id="all">${rest.length - 3}건 더 보기</button>` : ''}</h2>
      ${shown.map(x => `<button class="peek" data-r="${x.t.requirement.id}" title="${esc(x.t.next_action)}"><b>${x.k}</b>${esc(D.mine.filter(y => y.t.next_action === x.t.next_action).length > 1 ? x.t.requirement.title : x.t.next_action)}</button>`).join('')}
      ${r ? `<article class="paper" id="paper">${action(r)}
        <div class="face"><section><h3>요구한 것</h3><h2 id="title" tabindex="-1">${esc(r.title)}</h2>
        <p class="why">중간 목표 ${r.mi + 1} · ${esc(r.m.title)}</p>${wish(r)}</section><section><h3>실제로 확인된 것</h3>${results(r)}</section></div>
        ${tasks(r)}
        ${Object.keys(D.sm.reqs).length ? `<p class="sample"><b>예시 데이터</b>: 이전·이후, 종류별 확인 건수, 산출물, 요구사항 변경, 완료 후 후속 조치, 취소한 요구사항은 지어 넣은 값이다</p>` : ''}
      </article>` : ''}`;
  }
  function page() {
    const { p, sm } = D, pr = p.progress, ci = pr.milestones.findIndex(m => m.state === 'current'), cm = pr.milestones[ci];
    const pc = p.pace, ch = D.reqs.filter(r => r.changed).length;
    const pace = pc.remaining === 0 ? '' : pc.eta_days ? `최근 ${pc.window_days}일에 ${pc.done_recent}개 완료, 같은 속도면 <b>약 ${pc.eta_days}일 남음</b>` : `최근 ${pc.window_days}일에 완료한 요구사항이 없어 완료 예상일 없음`;
    const out = p.later.length + sm.cancelled.length;
    document.title = p.name + ' · Thread';
    $('#projects').innerHTML = pids().map(id => `<a href="#${id}" ${id === S.pid ? 'aria-current="page"' : ''}>${esc(api('projects/' + id).name)}</a>`).join('');
    $('#main').innerHTML = `<div class="head"><h1>${esc(p.name)}</h1><p>${esc(p.goal)}</p>
      <p>${cm ? `<b>지금 중간 목표 ${pr.milestones.length}개 중 ${ci + 1}번째</b> · ${esc(cm.title)}` : ''}</p>
      <div class="find"><input type="search" id="q" placeholder="요구사항·업무 찾기" aria-label="요구사항·업무 찾기" value="${esc(S.q)}">
        <select id="f" aria-label="중간 목표로 골라 보기"><option value="">중간 목표 전체</option>${pr.milestones.map((m, i) => `<option value="${m.id}">${i + 1}. ${esc(m.title)} (${m.total}개 중 ${m.done}개 완료)</option>`).join('')}${ch ? `<option value="changed">마지막 확인 이후 변경 (${ch}개)</option>` : ''}</select><p id="found" role="status"></p></div></div>
      <div class="desk ${D.reqs.length > 8 ? 'many' : ''}">
        <section class="left"><h2 class="colh">남은 요구사항 <span><b>${pr.total - pr.done}</b> / ${pr.total}개</span></h2><div class="pile" id="left"></div>${pace ? `<p class="pace">${pace}</p>` : ''}</section>
        <section class="open" id="open"></section>
        <section class="donecol"><h2 class="colh">완료한 요구사항 <span><b>${pr.done}</b> / ${pr.total}개</span></h2><div class="pile" id="done"></div>
          ${out ? `<details class="out"><summary>진척에서 제외한 요구사항 ${out}개</summary><ul>${p.later.map(r => `<li>${esc(r.title)}<small>후순위${r.note ? ' · ' + esc(r.note) : ''}</small></li>`).join('')}${sm.cancelled.map(r => `<li>${esc(r.title)}<small>취소 · ${esc(r.reason)}</small></li>`).join('')}</ul></details>` : ''}</section>
      </div>`;
    $('#f').value = S.f;
    piles(); center();
  }

  /* ---------- 움직임과 조작 ---------- */
  const inPile = id => $(`.pile [data-r="${id}"]`);
  function open(id, from) {
    if (id === S.rid) { $('#title')?.focus(); return; }
    const old = S.rid, swap = () => {
      S.rid = id; history.replaceState(null, '', `#${S.pid}/${id}`); piles(); center();
    };
    const after = () => { $('#title').focus({ preventScroll: true }); if ($('#open').getBoundingClientRect().top < 0) $('#open').scrollIntoView(); };
    if (!document.startViewTransition || matchMedia('(prefers-reduced-motion:reduce)').matches) { swap(); after(); return; }
    const src = from || inPile(id), clear = () => document.querySelectorAll('[style*="view-transition"]').forEach(e => e.style.viewTransitionName = '');
    if (src) src.style.viewTransitionName = 'open';
    if ($('#paper')) $('#paper').style.viewTransitionName = 'back';
    const vt = document.startViewTransition(() => {
      clear(); swap(); after(); $('#paper').style.viewTransitionName = 'open';
      if (inPile(old)) inPile(old).style.viewTransitionName = 'back';
    });
    vt.finished.finally(clear);
  }
  function route() {
    const [p, r] = location.hash.slice(1).split('/');
    const ok = pids(), pid = ok.includes(p) ? p : ok.includes('p1') ? 'p1' : ok[0];
    if (pid !== S.pid) { S.q = ''; S.f = ''; S.all = false; }
    S.pid = pid; load();
    const first = D.mine[0] ? D.mine[0].t.requirement.id : (D.left[0] || D.done[0] || {}).id;
    S.rid = D.reqs.some(x => x.id === r) ? r : first;
    page();
  }
  document.addEventListener('click', e => {
    if (e.target.closest('[data-stop]')) { e.preventDefault(); return; }
    if (e.target.closest('#all')) { S.all = true; center(); return; }
    const b = e.target.closest('[data-r]'); if (b) open(b.dataset.r, b);
  });
  document.addEventListener('input', e => { if (e.target.id === 'q') { S.q = e.target.value; piles(); } if (e.target.id === 'f') { S.f = e.target.value; piles(); } });
  $('#viewer').innerHTML = Object.entries(VIEWERS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
  $('#viewer').addEventListener('change', e => { S.user = e.target.value; S.all = false; history.replaceState(null, '', '#' + S.pid); route(); });
  addEventListener('hashchange', route);
  route();
})();
