/* 화면만 그린다. 규칙과 진척 계산은 core.js, 예시 값은 sample.js에서 온다. */
(function () {
  const st = ThreadCore.seed();
  const STATUS = ThreadCore.STATUS;
  const STAGES = [['impl', '구현', '보고'], ['func', '제3자 기능 검증', '통과'], ['field', '실사용자 검증', '통과'], ['deploy', '운영 배포', '배포']];
  const VIEWERS = [['u_me', '한서윤'], ['u_dev', '박도현'], ['ai_claude', 'Claude']];
  const S = { me: 'u_me', pid: 'p1', open: null, filter: 'all', q: '' };
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const e = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const get = (path) => ThreadCore.handle(st, { method: 'GET', path, query: {}, userId: S.me });
  const day = (iso) => { const d = new Date(iso); return `${d.getMonth() + 1}월 ${d.getDate()}일`; };
  const ago = (iso) => { const m = Math.max(1, Math.round((Date.now() - new Date(iso)) / 6e4)); return m < 60 ? `${m}분 전` : m < 1440 ? `${Math.round(m / 60)}시간 전` : `${Math.round(m / 1440)}일 전`; };
  const who = (u) => u ? (u.kind === 'ai' ? u.name : `${u.name}(${u.team})`) : '없음';
  const icon = (d) => `<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="${d}"/></svg>`;
  const CHEV = 'M4 6l4 4 4-4', FIND = 'M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10zM10.8 10.8L14 14';

  let home, P, SP, reqs, mine;

  /* 요구사항 하나가 벽에서 어디까지 찼고, 멈춘 자리에 무엇이 적히는가 */
  function read(r, m) {
    const s = r.stages.map((x) => x.state);
    const x = (SP.reqs || {})[r.id] || {};
    let at = s.findIndex((v) => v !== 'pass' && v !== 'na');
    const done = r.status === 'done';
    if (done) at = -1; else if (at < 0) at = s.every((v) => v === 'na') ? 0 : 3;
    const zero = !done && s[0] === 'pass' && s[1] !== 'none' ? (x.checks || []).filter((c) => !(c.pass + c.fail)) : [];
    let word = STATUS[r.status], tone = '', sub = '';
    if (!done) {
      if (r.status === 'blocked') { word = '막힘'; tone = 'red'; }
      else if (s[at] === 'fail') { word = '검증 실패'; tone = 'red'; }
      else if (s[at] === 'redo') { word = '재검증 필요'; tone = 'amber'; }
      else if (at === 1 && s[0] === 'pass' && s[1] === 'none') { word = '확인 없음'; tone = 'amber'; }
      if (s[at] === 'part') sub = '일부 통과';
      else if (zero.length) sub = `${zero[0].type} ${zero[0].need}건 중 0건 확인`;
    }
    const todo = mine.filter((t) => t.requirement && t.requirement.id === r.id);
    return { r, m, s, x, at, done, zero, word, tone, sub, todo, care: !!tone || !!x.followup, changed: home.since.changes.filter((c) => c.requirement && c.requirement.id === r.id) };
  }

  function load() {
    home = get('home').body;
    if (!home.projects.some((p) => p.id === S.pid)) S.pid = home.projects.some((p) => p.id === 'p1') ? 'p1' : home.projects[0].id;
    P = get('projects/' + S.pid).body;
    SP = (window.ThreadSample || {})[S.pid] || { reqs: {}, cancelled: [] };
    mine = [...home.decisions.map((t) => ({ ...t, tag: '결정 대기', ask: t.question, act: '결정하기', by: t.requested_by && `${t.requested_by.name} 요청`, when: t.requested_at })),
      ...home.handoffs.map((t) => ({ ...t, tag: '인계받은 업무', ask: t.next_action, act: '업무 열기', by: t.handoff_from && `${t.handoff_from.name} 인계`, when: t.handed_at }))]
      .filter((t) => t.project.id === S.pid);
    reqs = P.milestones.flatMap((m) => m.requirements.map((r) => read(r, m)));
    if (S.open && !reqs.some((q) => q.r.id === S.open)) S.open = null;
  }

  function hit(q) {
    if (S.filter === 'care' && !q.care) return false;
    if (S.filter === 'done' && !q.done) return false;
    if (S.filter === 'new' && !q.changed.length) return false;
    return match([q.r.title, q.m.title, q.word, ...q.r.tasks.flatMap((t) => [t.title, who(t.assignee), t.next_owner ? who(t.next_owner) : '']), ...(q.x.deliverables || []), ...(q.x.checks || []).map((c) => c.type)]);
  }
  const match = (parts) => { const k = S.q.trim().toLowerCase(); return !k || parts.join(' ').toLowerCase().includes(k); };

  function top() {
    document.title = `${P.name} · Thread`;
    const todo = (id) => home.decisions.concat(home.handoffs).filter((t) => t.project.id === id).length;
    $('#top').innerHTML = `<span class="brand">Thread</span>
      <h1><button class="switch" popovertarget="projects" aria-label="프로젝트 전환. 현재 ${e(P.name)}">${e(P.name)}${icon(CHEV)}</button></h1>
      <p class="goal"><b>목표</b>${e(P.start)} → ${e(P.finish)}</p>
      <label class="viewer">보는 사람 <select id="viewer">${VIEWERS.map(([id, n]) => `<option value="${id}"${id === S.me ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <nav class="projects" id="projects" popover aria-label="프로젝트">${home.projects.map((p) => `<a href="#${p.id}"${p.id === S.pid ? ' aria-current="page"' : ''}><b>${e(p.name)}</b><span>${p.progress.total}개 중 ${p.progress.done}개 완료</span>${todo(p.id) ? `<span class="todo">처리할 업무 ${todo(p.id)}건</span>` : ''}</a>`).join('')}</nav>`;
    $('#viewer').onchange = (ev) => { S.me = ev.target.value; render(true); $('#viewer').focus(); };
  }

  /* 폭에 맞춰 중간 목표를 층으로 나눈다. 80개여도 칸은 읽을 수 있는 폭을 지킨다. */
  const AXIS = 124, GAP = 20;
  function tiers(width) {
    let room = width - AXIS, best = pack(room);
    /* 층 수가 같다면 층마다 비슷하게 채운다 */
    for (const n = best.length; n > 1 && (room -= 20) > 200;) { const next = pack(room); if (next.length > n) break; best = next; }
    return best;
  }
  function pack(room) {
    const min = 50, out = [[]];
    let used = 0;
    const big = (n) => (n === 1 ? 1.8 : n);
    for (const m of P.milestones) {
      let list = reqs.filter((q) => q.m.id === m.id), part = 0;
      const max = Math.max(1, Math.floor(room / min));
      while (list.length) {
        const need = big(Math.min(list.length, max)) * min + (used ? GAP : 0);
        if (used && used + need > room) { out.push([]); used = 0; continue; }
        const take = list.splice(0, max);
        out[out.length - 1].push({ m, list: take, part: part++, w: big(take.length) });
        used += need;
      }
    }
    return out;
  }

  function wall(width) {
    const ts = tiers(width);
    const units = Math.max(...ts.map((t) => t.reduce((a, g) => a + g.w, 0)));
    const colw = (width - AXIS) / units;
    const tall = ts.length === 1;
    return `<div class="${colw < 100 ? 'narrow' : ''} ${colw < 72 ? 'tiny' : ''}" style="--row:${colw < 100 ? '104px' : tall ? '96px' : '72px'}">` + ts.map((groups, ti) => {
      const cols = [`${AXIS}px`]; let html = '';
      STAGES.forEach(([key, label, verb], i) => {
        const need = reqs.filter((q) => q.s[i] !== 'na'), ok = need.filter((q) => q.s[i] === 'pass');
        html += `<div class="axis" style="grid-row:${6 - i}" title="${need.length}개 중 ${ok.length}개 ${verb}"><b>${label}</b>${i ? '' : '<span>구현자 보고</span>'}<span class="sr">${need.length}개 중 ${ok.length}개 ${verb}</span></div>`;
      });
      groups.forEach((g, gi) => {
        if (gi) cols.push(`${GAP}px`);
        const c0 = cols.length + 1, pm = P.progress.milestones.find((x) => x.id === g.m.id) || {};
        g.list.forEach(() => cols.push(`minmax(0, ${g.w / g.list.length}fr)`));
        html += `<div class="mhead ${pm.state}" style="grid-column:${c0} / span ${g.list.length}"><h3>${e(g.m.title)}${g.part ? ' (이어짐)' : ''}</h3>${g.part ? '' : `<p title="${pm.total}개 중 ${pm.done}개 완료">${{ done: '완료', current: '<b>현재</b>' }[pm.state] || ''}<span class="sr"> ${pm.total}개 중 ${pm.done}개 완료</span></p>`}</div>`;
        html += cells(g.list, c0);
        g.list.forEach((q, i) => {
          const col = `grid-column:${c0 + i}`, id = q.r.id;
          if (q.todo.length) html += `<div class="flag" data-mine="${id}" aria-hidden="true" style="${col}">${q.todo[0].tag}${q.todo.length > 1 ? ` ${q.todo.length}건` : ''}</div><div class="frame" data-mine="${id}" style="${col}"></div>`;
          html += `<div class="name ${q.tone === 'red' || q.x.followup || q.todo.length ? 'loud' : ''}" data-name="${id}" aria-hidden="true" style="${col}">${e(q.r.title)}</div>
            <button class="pick" data-open="${id}" style="${col}" aria-label="${e(say(q))}"></button>`;
        });
      });
      /* 층마다 칸 폭이 같도록 남는 자리는 비워 둔다 */
      const rest = units - groups.reduce((a, g) => a + g.w, 0);
      if (rest > .01) cols.push(`minmax(0, ${rest}fr)`);
      return `<div class="tier" style="--cols:${cols.join(' ')}">${html}</div>`;
    }).join('') + '</div>';
  }

  function say(q) {
    const passed = q.r.stages.map((x, i) => (x.state === 'pass' ? STAGES[i][1] : '')).filter(Boolean);
    return [q.r.title, q.word + (q.sub ? ', ' + q.sub : ''), passed.length ? `${passed.join('·')} 완료` : '', q.x.followup ? '완료 후 후속 조치 1건' : '', ...q.todo.map((t) => t.tag)].filter(Boolean).join('. ');
  }

  function cells(list, c0) {
    let html = '';
    for (let i = 0; i < 4; i++) {
      const at = (v2, q2) => `grid-row:${i === 2 && v2 === 'na' && q2.s[3] === 'na' && !q2.done && q2.s.some((x) => x !== 'na') ? '3 / 5' : 6 - i};--s:${i}`;
      for (let k = 0; k < list.length; k++) {
        const q = list[k], v = q.s[i];
        let cls = '', inner = '', span = 1;
        if (q.done && i === 3) {
          cls = 'proof';
          inner = `<b>완료</b>${q.x.followup ? '<em>후속 조치 1건</em>' : q.r.done_at ? `<span>${day(q.r.done_at)}</span>` : ''}`;
        } else if (i === q.at) {
          cls = q.tone;
          /* 이웃한 칸이 같은 말이면 한 번만 말한다 */
          const same = (o) => o && o.at === i && o.word === q.word && o.tone === q.tone && !o.sub && !q.sub && !o.todo.length && !q.todo.length && q.tone !== 'red';
          while (same(list[k + span])) span++;
          inner = `<b class="${q.tone ? 'strong' : ''}">${q.word}</b>${q.sub ? `<span>${e(q.sub)}</span>` : span > 1 ? `<span>요구사항 ${span}개${q.word === '확인 없음' && span > 2 ? ', 구현자 보고만 있음' : ''}</span>` : ''}`;
        } else if (v === 'pass') cls = i ? 'proof' : 'claim';
        else if (v === 'na' && q.r.stages.some((x) => x.state !== 'na')) { if (i === 3 && q.s[2] === 'na') continue; cls = 'na'; inner = '<span>해당 없음</span>'; }
        html += `<div class="cell ${cls}" aria-hidden="true" style="${at(v, q)};grid-column:${c0 + k} / span ${span}">${inner}</div>`;
        k += span - 1;
      }
    }
    return html;
  }

  function rail() {
    return `<aside class="rail" aria-label="처리할 업무"><h2>처리할 업무 ${mine.length}건</h2>${mine.length ? '' : `<p class="quiet">이 프로젝트에서 ${e(home.me.name)} 님을 기다리는 업무가 없습니다.</p>`}
      ${mine.slice(0, 2).map((t) => `<article class="item" data-req="${t.requirement.id}"><span class="tag">${t.tag}</span><p class="ask">${e(t.ask)}</p>
        <button class="link" data-open="${t.requirement.id}">${e(t.requirement.title)}</button><a class="btn primary" href="#" data-task>${t.act}</a></article>`).join('')}
      ${mine.length > 2 ? `<div class="more">${mine.slice(2).map((t) => `<button data-open="${t.requirement.id}" data-req="${t.requirement.id}"><b>${e(t.requirement.title)}</b><span class="quiet">${t.tag}</span></button>`).join('')}</div>` : ''}</aside>`;
  }

  function detail(q) {
    const { r, x, m } = q;
    const stateWord = q.done ? `완료 · ${day(r.done_at)}` : q.word;
    const ex = '<small>예시</small>';
    const stage = (s, i) => {
      const bad = s.state === 'fail' ? 'red' : (i === 1 && q.word === '확인 없음') || s.state === 'redo' ? 'amber' : '';
      const cls = s.state === 'pass' ? (i ? 'proof' : 'claim') : s.state === 'na' ? 'na' : bad;
      const txt = { pass: ['구현자 보고', '통과', '통과', '배포됨'][i], fail: '실패', redo: '재검증 필요', part: '일부 통과', na: '해당 없음', none: cls === 'amber' ? '확인 없음' : '미실시' }[s.state];
      return `<li class="${cls}"><b>${STAGES[i][1]}</b><span>${txt}</span></li>`;
    };
    return `<aside class="detail" aria-label="요구사항 상세" tabindex="-1">
      <header><span class="state ${q.tone}">${stateWord}</span><button class="btn" data-close>닫기</button></header><div class="in">
      <div><h2>${e(r.title)}</h2><p class="quiet" style="margin-top:4px">${e(m.title)}</p></div>
      ${q.todo.map((t) => `<section class="mybox"><span class="tag">${t.tag}</span><p class="ask">${e(t.ask)}</p>
        ${t.blocked_reason ? `<p>막힘 사유: ${e(t.blocked_reason)}</p>` : ''}<p class="quiet">${[t.option_count ? `선택지 ${t.option_count}개` : '', t.by, t.when ? ago(t.when) : ''].filter(Boolean).map(e).join(' · ')}</p>
        <a class="btn primary" href="#" data-task>${t.act}</a></section>`).join('')}
      ${x.followup ? `<section><h3 class="warn">완료 후 후속 조치 ${ex}</h3><p>${e(x.followup.text)}</p><p class="quiet">${e(x.followup.owner)} · ${e(x.followup.state)}</p></section>` : ''}
      ${x.change ? `<section><h3 class="warn">요구사항 변경 ${ex}</h3><dl class="pairs"><dt>변경 전</dt><dd class="quiet">${e(x.change.from)}</dd><dt>변경 후</dt><dd>${e(x.change.to)}</dd></dl><p style="margin-top:8px">변경 전에 받은 검증은 효력 없음</p></section>` : ''}
      <section><h3>검증</h3><ol class="steps">${r.stages.map(stage).reverse().join('')}</ol>
      ${(x.checks || []).length ? `<ul class="checks"><li class="quiet" style="display:block">제3자 기능 검증의 종류별 확인 건수 ${ex}</li>${x.checks.map((c) => `<li><b>${e(c.type)}</b><span class="units" aria-hidden="true">${Array.from({ length: c.need }, (_, i) => `<i class="${i < c.pass ? 'p' : i < c.pass + c.fail ? 'f' : ''}"></i>`).join('')}</span><span class="${!c.pass && !c.fail && r.stages[0].state === 'pass' ? 'warn' : ''}">${c.need}건 중 ${c.pass}건 통과${c.fail ? `, <b class="state red">${c.fail}건 실패</b>` : ''}</span></li>`).join('')}</ul>` : ''}</section>
      <section><h3>업무 ${r.tasks.length}건</h3>${r.tasks.length ? '' : '<p class="quiet">아직 등록한 업무가 없습니다.</p>'}<ul class="tasks">${r.tasks.map((t) => `<li><a href="#" data-task>${e(t.title)}</a><dl class="pairs"><dt>상태</dt><dd>${STATUS[t.status]}</dd><dt>업무 담당</dt><dd>${e(who(t.assignee))}</dd>${t.blocked_reason && !q.todo.some((o) => o.id === t.id) ? `<dt>${t.status === 'hold' ? '보류 사유' : '막힘 사유'}</dt><dd>${e(t.blocked_reason)}</dd>` : ''}${t.next_owner ? `<dt>다음 조치</dt><dd><b>${e(who(t.next_owner))}</b><br>${e(t.next_action)}</dd>` : ''}</dl></li>`).join('')}</ul>${r.hidden_tasks ? `<p class="quiet" style="margin-top:12px">열람 제한 업무 ${r.hidden_tasks}건</p>` : ''}</section>
      ${x.before ? `<section><h3>달라지는 점 ${ex}</h3><dl class="pairs"><dt>이전</dt><dd class="quiet">${e(x.before)}</dd><dt>이후</dt><dd>${e(x.after)}</dd></dl></section>` : ''}
      ${x.deliverables ? `<section><h3>산출물 ${x.deliverables.length}건 ${ex}</h3><ul class="files">${x.deliverables.map((d) => `<li>${e(d)}</li>`).join('')}</ul></section>` : ''}
      ${q.changed.length ? `<section><h3>마지막 확인 이후 변경 ${q.changed.length}건</h3><ul class="files">${q.changed.map((c) => `<li>${e(c.text)}<br><span class="quiet">${e(c.actor.name)} · ${ago(c.at)}</span></li>`).join('')}</ul></section>` : ''}
      </div></aside>`;
  }

  function below() {
    const done = reqs.filter((q) => q.done);
    const out = [...P.later.map((r) => ['후순위', r.title, r.note]), ...P.cancelled.map((r) => ['취소', r.title, (r.cancelled && r.cancelled.reason) || r.note]), ...(SP.cancelled || []).map((r) => ['취소', r.title, r.reason])];
    return `<section class="below">
      <div><h2>완료한 요구사항 ${done.length}개</h2><ul class="log">${done.length ? done.map((q) => `<li class="d ${hit(q) ? '' : 'off'}"><span>${day(q.r.done_at)}</span><div><button class="link" data-open="${q.r.id}">${e(q.r.title)}</button>${q.x.before ? `<p>이전: ${e(q.x.before)}</p><p>이후: ${e(q.x.after)}</p>` : ''}</div></li>`).join('') : '<li class="quiet">아직 없습니다. 네 단계를 모두 통과하면 여기에 남습니다.</li>'}</ul></div>
      <div><h2>진척에서 제외한 요구사항 ${out.length}개</h2><ul class="log">${out.map(([k, t, n]) => `<li class="x ${match([k, t, n]) ? '' : 'off'}"><span>${k}</span><div>${e(t)}${n ? `<p>${e(n)}</p>` : ''}</div></li>`).join('')}</ul></div>
      <div class="fullgoal"><h2>프로젝트 목표</h2><p>${e(P.goal)}</p></div></section>`;
  }

  function render(boot) {
    load(); top();
    const pr = P.progress, n = (k) => reqs.filter(k).length;
    const F = [['all', '전체'], ['care', `확인 필요 ${n((q) => q.care)}개`], ['done', `완료 ${pr.done}개`], ['new', `마지막 확인 이후 변경 ${n((q) => q.changed.length)}개`]];
    $('#main').innerHTML = `<div class="lead"><h2>요구사항 ${pr.total}개 중 ${pr.done}개 완료</h2>${P.pace.eta_days ? `<p title="최근 ${P.pace.window_days}일 동안 ${P.pace.done_recent}개를 완료한 속도로 계산">약 ${P.pace.eta_days}일 뒤 모두 완료 예상</p>` : ''}
      <div class="tools"><span id="found" class="quiet" role="status"></span><div class="seg" role="group" aria-label="요구사항 거르기">${F.map(([k, l]) => `<button data-filter="${k}" aria-pressed="${S.filter === k}"${k === 'new' ? ` title="마지막 확인: ${ago(home.since.at)}"` : ''}>${l}</button>`).join('')}</div>
      <label class="find">${icon(FIND)}<input type="search" id="q" placeholder="요구사항·업무 찾기" aria-label="요구사항, 업무, 담당자, 산출물 찾기" value="${e(S.q)}"></label></div></div>
      <div class="stage"><section class="wall" aria-label="요구사항별 검증 현황"><div id="wall"></div>${Object.keys(SP.reqs || {}).length ? '<details class="sample"><summary>예시 데이터 포함</summary><p>종류별 확인 건수, 산출물, 이전·이후, 요구사항 변경, 완료 후 후속 조치, 취소한 요구사항은 지어 넣은 값입니다. 나머지는 기록에서 계산했습니다.</p></details>' : ''}</section><div id="rail"></div></div>
      <div id="below"></div>`;
    paint(boot);
  }

  function paint(boot) {
    $('.stage').classList.toggle('open', !!S.open);
    $('#rail').innerHTML = rail() + (S.open ? detail(reqs.find((q) => q.r.id === S.open)) : '');
    const w = $('#wall'); w.innerHTML = wall(w.clientWidth);
    w.classList.toggle('boot', !!boot);
    if (boot) setTimeout(() => w.classList.remove('boot'), 1600);
    dim();
  }
  function dim() {
    let c = 0;
    reqs.forEach((q) => { const on = hit(q); c += on; const b = $(`.pick[data-open="${q.r.id}"]`); b.classList.toggle('off', !on); $$(`[data-mine="${q.r.id}"]`).forEach((x) => x.classList.toggle('off', !on)); $(`[data-name="${q.r.id}"]`).classList.toggle('sel', S.open === q.r.id); });
    $('#found').textContent = S.q.trim() ? `요구사항 ${c}개 찾음` : '';
    $$('[data-filter]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.filter === S.filter));
    $('#below').innerHTML = below();
  }

  let back = null;
  function open(id) { back = id; S.open = id; paint(); const d = $('.detail'); d.focus({ preventScroll: true }); if (d.getBoundingClientRect().top < 0) d.scrollIntoView({ block: 'nearest' }); if (d.getBoundingClientRect().top > innerHeight * .5) window.scrollTo(0, 0); }
  function close() { if (!S.open) return; S.open = null; paint(); const b = $(`.pick[data-open="${back}"]`); if (b) b.focus({ preventScroll: true }); }
  let tt;
  function toast(s) { const t = $('#toast'); t.textContent = s; t.hidden = false; clearTimeout(tt); tt = setTimeout(() => { t.hidden = true; }, 2600); }

  document.addEventListener('click', (ev) => {
    const o = ev.target.closest('[data-open]'), f = ev.target.closest('[data-filter]'), t = ev.target.closest('[data-task]');
    if (t) { ev.preventDefault(); toast('시안에서는 업무 상세 화면으로 이동하지 않습니다.'); }
    else if (o) { $('#tip').hidden = true; S.open === o.dataset.open ? close() : open(o.dataset.open); }
    else if (ev.target.closest('[data-close]')) close();
    else if (f) { S.filter = f.dataset.filter; dim(); }
  });
  document.addEventListener('input', (ev) => { if (ev.target.id === 'q') { S.q = ev.target.value; dim(); } });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && S.open) close();
    if (ev.key === 'Enter' && ev.target.id === 'q') { const q = S.q.trim() && reqs.find(hit); if (q) open(q.r.id); }
    const p = ev.target.closest && ev.target.closest('.pick');
    if (p && (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft')) { const all = $$('.pick'), n = all[all.indexOf(p) + (ev.key === 'ArrowRight' ? 1 : -1)]; if (n) { ev.preventDefault(); n.focus(); } }
  });
  /* 올려놓거나 초점이 가면: 벽과 오른쪽 업무를 서로 이어 보이고, 잘린 이름은 전부 보인다 */
  function hot(el, on) {
    const id = el && (el.dataset.req || el.dataset.open);
    $$('.hot').forEach((x) => x.classList.remove('hot')); $('#tip').hidden = true;
    if (!on || !id) return;
    const n = $(`[data-name="${id}"]`); if (n) n.classList.add('hot');
    $$(`.item[data-req="${id}"]`).forEach((x) => x.classList.add('hot'));
    if (S.open !== id && el.classList.contains('pick') && n && n.scrollHeight > n.clientHeight + 2) {
      const t = $('#tip'), b = n.getBoundingClientRect(); t.textContent = reqs.find((q) => q.r.id === id).r.title; t.hidden = false;
      const h = t.offsetHeight, y = b.bottom + 8 + h > innerHeight ? b.top - h - 8 : b.bottom + 8;
      t.style.left = Math.max(8, Math.min(innerWidth - t.offsetWidth - 8, b.left)) + 'px'; t.style.top = y + 'px';
    }
  }
  const src = (ev) => ev.target.closest && ev.target.closest('.pick, [data-req]');
  document.addEventListener('mouseover', (ev) => hot(src(ev), true));
  document.addEventListener('focusin', (ev) => hot(src(ev), true));
  addEventListener('scroll', () => { $('#tip').hidden = true; }, { passive: true });
  let lastW = innerWidth;
  addEventListener('resize', () => { if (innerWidth !== lastW) { lastW = innerWidth; const w = $('#wall'); w.innerHTML = wall(w.clientWidth); dim(); } });
  function route() { const id = location.hash.slice(1); S.pid = /^p[0-3]$/.test(id) ? id : 'p1'; S.open = null; S.filter = 'all'; S.q = ''; render(true); }
  addEventListener('hashchange', route);
  route();
})();
