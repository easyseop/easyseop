(() => {
  'use strict';
  const T = window.ThreadCore, S = window.ThreadSample || {};
  const st = T.seed();
  const VIEWERS = ['u_me', 'u_dev', 'ai_claude'];
  const KEYS = ['impl', 'func', 'field', 'deploy'];
  const LABEL = { impl: '구현', func: '제3자 기능 검증', field: '실사용자 검증', deploy: '운영 배포' };
  const COL = [['todo', '시작 전', ''], ['impl', '구현', '구현자 보고'], ['func', '제3자 기능 검증', '다른 사람 확인'], ['field', '실사용자 검증', ''], ['deploy', '운영 배포', '']];
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const get = (path, u) => T.handle(st, { method: 'GET', path, query: {}, userId: u });
  const app = $('#app');
  let viewer = 'u_me', pid = 'p1', filter = null, query = '', open = null, M = null, turn = -1;

  const who = p => !p ? '' : p.name === '김지수' ? `${p.name}(${p.team})` : p.name;
  const word = (k, s) => s === 'pass' ? (k === 'impl' ? '구현 완료' : k === 'deploy' ? '배포됨' : '통과')
    : ({ fail: '실패', part: '일부 통과', none: '미실시', na: '해당 없음', redo: '재검증 필요', lapsed: '효력 없음' }[s] || '미실시');

  /* 요구사항 하나가 판의 어디에 어떤 모습으로 서는지 계산한다 */
  function place(r, sample, mine) {
    const s = (sample.reqs || {})[r.id] || {};
    const state = Object.fromEntries(r.stages.map(x => [x.key, x.state]));
    const first = KEYS.findIndex(k => !['pass', 'na'].includes(state[k]));
    const passed = KEYS.some(k => state[k] === 'pass');
    let col = r.status === 'done' ? 5 : r.status === 'todo' && !passed ? 0 : first < 0 ? 1 : first + 1;
    const cur = KEYS[col - 1];
    const failed = KEYS.some(k => state[k] === 'fail');
    const claimed = state.impl === 'pass' && state.func === 'none' && r.status !== 'done';
    const zero = state.impl === 'pass' && !claimed && r.status !== 'done' ? (s.checks || []).filter(c => c.need && !(c.pass + c.fail)) : [];
    const cars = [];
    if (failed) cars.push(['trouble', '실패']);
    else if (r.status === 'blocked') cars.push(['trouble', '막힘']);
    else if (r.status === 'hold' && mine.length) cars.push(['wait', '보류']);
    if (mine.some(t => t.mine === '결정 대기')) cars.push(['mine', '결정 대기']);
    if (mine.some(t => t.mine === '인계받은 업무')) cars.push(['mine', '인계받은 업무']);
    if (r.status === 'done') { if (s.followup) cars.push(['trouble', '후속 조치']); }
    else if (!cars.length) {
      if (claimed) cars.push(['claim', '확인 0건']);
      else if (r.status === 'todo' || r.status === 'hold') cars.push(['wait', T.STATUS[r.status]]);
      else cars.push(['go', T.STATUS[r.status]]);
    }
    const off = r.status !== 'done' && (failed || r.status === 'blocked' || mine.length > 0);
    let sub = '', bad = false;
    const parts = [];
    zero.forEach(c => parts.push(`${c.type} ${c.need}건 중 0건 확인`));
    if (s.change) parts.push('요구사항 변경, 재검증 필요');
    if (parts.length) { sub = parts.join(' · '); bad = true; }
    else if (mine.length) sub = mine[0].question || mine[0].next_action;
    else if (off) sub = (r.tasks.find(t => t.blocked_reason) || {}).blocked_reason || (r.tasks.find(t => t.failing.length) || {}).next_action || '';
    return { r, s, state, col, cur, cars, off, sub, bad, mine, zero, claimed,
      check: failed || r.status === 'blocked' || claimed || zero.length > 0 || !!s.change || !!s.followup || mine.some(t => t.decision_open) };
  }

  function load() {
    const res = get('projects/' + pid, viewer);
    if (res.status !== 200) return null;
    const p = res.body, home = get('home', viewer).body, sample = S[pid] || {};
    const mine = [...home.decisions.map(t => ({ ...t, mine: '결정 대기' })), ...home.handoffs.map(t => ({ ...t, mine: '인계받은 업무' }))].filter(t => t.project.id === pid);
    const items = {}, all = [];
    p.milestones.forEach(m => m.requirements.forEach(r => {
      const it = place(r, sample, mine.filter(t => t.requirement && t.requirement.id === r.id));
      it.m = m; items[r.id] = it; all.push(it);
    }));
    const since = {};
    home.since.changes.filter(c => c.project.id === pid && c.requirement).forEach(c => (since[c.requirement.id] = since[c.requirement.id] || []).push(c));
    return { p, mine, items, all, since, sample, cancelled: [...p.cancelled, ...(sample.cancelled || [])] };
  }

  const FILTERS = {
    check: ['확인 필요', it => it.check],
    since: ['마지막 확인 이후 변경', it => !!M.since[it.r.id]]
  };
  const match = it => {
    if (filter) {
      const f = FILTERS[filter];
      if (f ? !f[1](it) : it.col !== +filter) return false;
    }
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return [it.r.title, it.m.title, ...it.r.tasks.flatMap(t => [t.title, t.assignee && t.assignee.name, t.next_owner && t.next_owner.name]), ...(it.s.deliverables || [])].join(' ').toLowerCase().includes(q);
  };

  const arrow = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2v11M3.5 8.5 8 13l4.5-4.5" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function rowHtml(it) {
    const { r } = it, done = r.status === 'done';
    const say = `${T.STATUS[r.status]}. ${r.stages.map(x => `${LABEL[x.key]} ${word(x.key, x.state)}`).join(', ')}. ${it.cars.map(c => c[1]).join(', ')}`;
    const name = `<button class="name" aria-expanded="false" aria-controls="d-${r.id}" title="${esc(r.title)}"><span class="t">${esc(r.title)}</span>${it.sub && it.off ? `<small class="${it.bad ? 'bad' : ''}">${esc(it.sub)}</small>` : ''}<span class="sr">${esc(say)}</span></button>`;
    const cars = it.cars.length ? `<span class="cars" aria-hidden="true">${it.cars.map(c => `<span class="car ${c[0]}">${c[1]}</span>`).join('')}</span>` : '';
    return `<li class="req" data-id="${r.id}"><div class="rail"><svg aria-hidden="true"></svg>${done
      ? `<div class="load dock">${cars}</div><div class="tile">${name}</div>`
      : `<div class="berth"></div><div class="load ${it.off ? 'siding' : 'online'}">${cars}${name}</div>`}</div></li>`;
  }

  function render() {
    const seen = get('home', viewer).body.projects;
    $('#tabs').innerHTML = seen.map(p => `<a href="#${p.id}"${p.id === pid ? ' aria-current="page"' : ''}>${esc(p.name)}</a>`).join('');
    M = load();
    if (!M) { app.innerHTML = '<p class="none">이 프로젝트를 열람할 권한이 없습니다. 위에서 다른 프로젝트를 고르십시오.</p>'; return; }
    const { p, all, mine } = M, n = c => all.filter(i => i.col === c).length;
    document.title = `${p.name} · Thread`;
    const jump = mine.length ? `<button class="btn mine" data-jump title="누를 때마다 다음 업무로 이동">내가 처리할 업무 ${mine.length}건${arrow}</button>` : '';
    const left = p.progress.total - p.progress.done;
    const pace = p.pace && p.pace.eta_days && left ? `, 약 ${p.pace.eta_days}일 뒤 완료 예상` : '';
    app.innerHTML = `
    <section class="head"><div><h1>${esc(p.name)}</h1><p class="goal">${esc(p.goal)}</p></div>
      <div class="tools">${jump}${Object.entries(FILTERS).map(([k, f]) => { const c = all.filter(f[1]).length; return c ? `<button class="btn" data-filter="${k}" aria-pressed="false">${f[0]} ${c}개</button>` : ''; }).join('')}
      <input class="find" type="search" placeholder="요구사항 찾기" aria-label="요구사항, 업무, 담당자, 산출물 찾기"></div></section>
    <section class="board" aria-label="요구사항 ${p.progress.total}개의 검증 단계">
      <div class="stages">${COL.map((c, i) => `<button class="stage${n(i) ? '' : ' zero'}" data-filter="${i}" aria-pressed="false">${c[2] ? `<span>${c[2]}</span>` : ''}<b>${c[1]}</b><em>${n(i)}개</em></button>`).join('')}
        <button class="stage end" data-filter="5" aria-pressed="false"><b>완료</b><em>${p.progress.done}개 <small>/ ${p.progress.total}개</small></em><span title="${p.pace && p.pace.eta_days ? `최근 ${p.pace.window_days}일 동안 ${p.pace.done_recent}개를 완료한 속도로 계산` : ''}">${left ? `${left}개 남음${pace}` : '남은 요구사항 없음'}</span></button></div>
      ${p.milestones.map((m, i) => { const pr = p.progress.milestones.find(x => x.id === m.id);
        return `<section class="lane ${pr.state}" data-m="${m.id}"><h2><strong>${{ done: '완료', current: '현재 중간 목표', upcoming: '중간 목표' }[pr.state] || '중간 목표'}</strong>${esc(m.title)}<span>${pr.total}개 중 ${pr.done}개 완료</span></h2><ul><li class="gates" aria-hidden="true"></li>${m.requirements.map(r => rowHtml(M.items[r.id])).join('')}</ul></section>`; }).join('')}
      <p class="none" hidden>해당하는 요구사항이 없습니다. 찾는 말을 줄이거나 선택한 버튼을 다시 누르십시오.</p>
    </section>
    <section class="foot">${p.later.length + M.cancelled.length ? `<details class="out"><summary>진척에서 제외한 요구사항: ${[p.later.length && `후순위 ${p.later.length}개`, M.cancelled.length && `취소 ${M.cancelled.length}개`].filter(Boolean).join(', ')}</summary><ul>
      ${M.cancelled.map(c => `<li><b>${esc(c.title)}</b>취소. ${esc(c.reason || (c.cancelled && c.cancelled.reason) || '')}</li>`).join('')}
      ${p.later.map(c => `<li><b>${esc(c.title)}</b>후순위. ${esc(c.note)}</li>`).join('')}</ul></details>` : '<span></span>'}
      ${S[pid] ? '<p class="sample"><b>예시 데이터</b>: 검증 종류별 건수, 산출물, 이전과 이후, 후속 조치, 요구사항 변경, 취소</p>' : ''}</section>`;
    draw(); applyFilter();
    const b = $('.board'); b.classList.add('play'); setTimeout(() => b.classList.remove('play'), 1000);
    if (open && M.items[open]) { const id = open; open = null; toggle(id); } else open = null;
  }

  /* 선로를 실제 폭에 맞춰 그린다 */
  function draw() {
    if (!M || !$('.stages')) return;
    const cells = $$('.stage'), base = $('.stages').getBoundingClientRect(), W = base.width;
    const X = cells.map(c => c.getBoundingClientRect().left - base.left); X.push(W);
    if (X[5] - X[1] < 40) return; // 스타일이 아직 적용되지 않았다
    const dense = M.all.length > 10, narrow = W < 1150;
    $$('.gates').forEach(g => { g.innerHTML = X.slice(1, 6).map((x, i) => `<i class="${i === 1 ? 'line' : ''}" style="left:${x}px"></i>`).join(''); });
    $$('.lane').forEach(lane => {
      const said = {};
      $$('.req', lane).forEach(row => {
        const it = M.items[row.dataset.id], done = it.col === 5, shut = row.classList.contains('shut');
        let h = shut ? 20 : it.off ? 92 : done ? (narrow ? 56 : 52) : narrow ? 56 : dense ? 44 : 48;
        const y = shut ? 10 : it.off ? 20 : h / 2, R = shut ? 4 : 10;
        const rail = $('.rail', row), load = $('.load', row);
        const sx = it.col === 0 ? 12 : X[it.col] + 8;  // 요구사항이 선 자리
        if (it.off && !shut) { load.style.cssText = `left:${sx}px;max-width:${X[5] - sx - 8}px;top:38px`; h = 38 + load.offsetHeight + 12; }
        rail.style.setProperty('--h', h + 'px');
        const end = X[5] + 4, dock = X[5] + 8;
        let g = '';
        const stop = done ? 4 : it.col - 1;           // 여기까지 지나왔다
        if (it.col > 0) g += `<path d="M12 ${y}H${X[1]}" stroke="var(--track)" stroke-width="3"/>`;
        for (let k = 0; k < stop; k++) {
          const a = X[k + 1] + 3, b = X[k + 2] - (k === 3 ? -8 : 3), s = it.state[KEYS[k]];
          const key = k + s, tell = !shut && !said[key]; if (tell) said[key] = 1;
          if (s === 'pass') {
            const claim = k === 0;
            g += claim ? `<rect x="${a + 1}" y="${y - R + 1}" width="${b - a - 2}" height="${2 * R - 2}" rx="4" fill="none" stroke="var(--proven)" stroke-width="2"/>`
              : `<rect x="${a}" y="${y - R}" width="${b - a}" height="${2 * R}" rx="4" fill="var(--proven)"/>`;
            if (tell && b - a > (k === 3 && it.cars.length ? 160 : 60)) g += `<text class="seg-t${claim ? ' o' : ''}" x="${a + 10}" y="${y + 4.5}">${word(KEYS[k], s)}</text>`;
          } else {
            g += `<path d="M${a} ${y}H${b}" stroke="var(--track)" stroke-width="3"/>`;
            if (tell && s === 'na') g += `<rect x="${a + 4}" y="${y - 10}" width="64" height="20" fill="var(${lane.classList.contains('current') ? '--lane-now' : '--lane'})"/><text class="seg-t n" x="${a + 8}" y="${y + 4.5}">${word('', s)}</text>`;
          }
        }
        if (!done) {
          const from = it.off ? sx + 44 : sx + 20;
          g += `<path d="M${from} ${y}H${end}" stroke="var(--track)" stroke-width="3" stroke-linecap="round" stroke-dasharray="1 9"/>`;
          if (it.off && !shut) g += `<path d="M${X[it.col]} ${y}h6q14 0 14 14v12" fill="none" stroke="${{ trouble: 'var(--trouble)', wait: 'var(--track)' }[it.cars[0][0]] || 'var(--mine)'}" stroke-width="6"/>`;
          if (shut) g += `<rect x="${sx}" y="4" width="28" height="12" rx="4" fill="var(--track)"/>`;
        }
        $('svg', rail).innerHTML = g;
        const slot = $('.berth,.tile', rail); slot.style.left = dock + 'px'; if (!done) { slot.style.top = y - 14 + 'px'; slot.style.display = shut ? 'none' : ''; }
        if (done) {
          load.style.cssText = `right:${W - dock + 12}px;top:${y - 16}px;--from:${-X[4]}px`;
          $('.name', rail).style.cssText = `--back:${-dock}px;--full:${W}px;--up:-4px;--tall:${h}px`;
        } else {
          load.style.cssText = `left:${sx}px;max-width:${X[5] - sx - 8}px;--from:${12 - sx}px;` + (it.off ? `top:38px` : `top:0;height:${h}px`);
          $('.name', rail).style.cssText = `--back:${-sx}px;--full:${W}px;--up:${it.off ? -38 : 0}px;--tall:${h}px`;
        }
      });
    });
  }

  function applyFilter() {
    let hit = 0;
    const on = filter !== null || query.trim();
    M.all.forEach(it => { const ok = match(it); if (ok) hit++; const el = $(`.req[data-id="${it.r.id}"]`); el.classList.toggle('shut', !ok); $('.name', el).tabIndex = ok ? 0 : -1; if (!ok && open === it.r.id) toggle(open); });
    $$('[data-filter]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.filter === filter)));
    $('.none').hidden = hit > 0;
    $('#live').textContent = on ? `요구사항 ${M.all.length}개 중 ${hit}개 해당` : '';
    draw();
  }

  function sheet(it, cut) {
    const { r, s } = it;
    const turns = it.mine.map(t => `<div class="turn"><p>${t.mine}: ${esc(t.question || t.next_action)}${t.blocked_reason ? `<span>${t.status === 'hold' ? '보류' : '막힘'} 사유: ${esc(t.blocked_reason)}</span>` : ''}</p><a class="btn" href="#" data-task>${t.mine === '결정 대기' ? `선택지 ${t.option_count}개 보기` : '업무 열기'}</a></div>`).join('');
    const notes = (s.followup ? `<div class="note"><b>완료 후 후속 조치, ${esc(s.followup.state)}</b><br>${esc(s.followup.text)}. 담당 ${esc(s.followup.owner)}</div>` : '')
      + (s.change ? `<div class="note"><b>요구사항 변경: 변경 전 검증은 효력 없음</b><br>변경 전: ${esc(s.change.from)}<br>변경 후: ${esc(s.change.to)}</div>` : '');
    const checks = (s.checks || []).map(c => { const nil = !(c.pass + c.fail);
      return `<div><span>${c.type} ${c.need}건 중 ${nil ? (it.zero.includes(c) || it.claimed ? '<b class="bad">0건 확인</b>' : '0건 확인') : `${c.pass}건 통과`}${c.fail ? `, <b class="bad">${c.fail}건 실패</b>` : ''}</span><div class="cells" aria-hidden="true">${Array.from({ length: c.need }, (_, i) => `<i class="${i < c.pass ? 'p' : i < c.pass + c.fail ? 'f' : ''}"></i>`).join('')}</div></div>`; }).join('');
    const mineIds = it.mine.map(t => t.id);
    const tasks = r.tasks.map(t => { const up = mineIds.includes(t.id); return `<div class="task"><a href="#" data-task>${esc(t.title)}</a><dl><dt>상태</dt><dd>${T.STATUS[t.status]}${t.failing.length ? `, <b class="bad">${esc(t.failing.join(', '))}</b>` : ''}</dd>${t.blocked_reason && !up ? `<dt>${t.status === 'hold' ? '보류 사유' : '막힘 사유'}</dt><dd>${esc(t.blocked_reason)}</dd>` : ''}${t.next_owner ? `${up ? `<dt>다음 조치 담당자</dt><dd><b>${esc(who(t.next_owner))}</b></dd>` : `<dt>다음 조치</dt><dd><b>${esc(who(t.next_owner))}</b> ${esc(t.next_action)}</dd>`}` : ''}</dl></div>`; }).join('');
    const when = r.done_at ? new Date(r.done_at).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' }) + ' 완료' : '';
    const lines = (M.since[r.id] || []).map(c => `<li>${esc(c.text)}, ${esc(who(c.actor))}</li>`).join('');
    return `<div class="sheet" id="d-${r.id}" role="region" aria-label="${esc(r.title)} 상세">${cut ? `<p class="full">${esc(r.title)}</p>` : ''}${turns}${notes}
      <div class="cols"><div>${s.before ? `<h3>이전과 이후</h3><dl class="ba"><dt class="k">이전</dt><dd>${esc(s.before)}</dd><dt class="k">이후</dt><dd class="after">${esc(s.after)}</dd></dl>` : ''}
        <h3>산출물</h3>${s.deliverables && s.deliverables.length ? `<ul class="del">${s.deliverables.map(d => `<li>${esc(d)}</li>`).join('')}</ul>` : '<p>등록된 산출물 없음</p>'}</div>
      <div><h3>검증${s.change ? ' (현행 기준)' : ''}</h3><dl class="st">${r.stages.map(x => `<dt>${LABEL[x.key]}</dt><dd class="${x.state === 'fail' ? 'bad' : ''}">${word(x.key, x.state)}</dd>`).join('')}</dl>${checks ? `<div class="checks">${checks}</div>` : ''}</div>
      <div><h3>업무 ${r.tasks.length}건${when ? `, ${when}` : ''}</h3>${tasks || '<p>등록된 업무 없음</p>'}${r.hidden_tasks ? `<p>열람 제한 업무 ${r.hidden_tasks}건</p>` : ''}${lines ? `<h3>마지막 확인 이후 변경</h3><ul class="del">${lines}</ul>` : ''}</div></div></div>`;
  }

  function toggle(id, force) {
    if (open && open !== id) shut(open);
    const row = $(`.req[data-id="${id}"]`);
    if (open === id) { if (!force) { shut(id); open = null; } return row; }
    open = id; row.classList.add('open'); $('.name', row).setAttribute('aria-expanded', 'true');
    const t = $('.t', row);
    row.insertAdjacentHTML('beforeend', sheet(M.items[id], t.scrollHeight > t.clientHeight + 2));
    return row;
  }
  function shut(id) { const row = $(`.req[data-id="${id}"]`); if (!row) return; row.classList.remove('open'); $('.name', row).setAttribute('aria-expanded', 'false'); const d = $('.sheet', row); if (d) d.remove(); }

  
  app.addEventListener('click', e => {
    if (e.target.closest('[data-task]')) return e.preventDefault();
    const j = e.target.closest('[data-jump]'), f = e.target.closest('[data-filter]'), nm = e.target.closest('.name');
    if (j) {
      const list = M.mine, k = turn = (turn + 1) % list.length;
      filter = null; query = ''; $('.find').value = ''; applyFilter();
      const row = toggle(list[k].requirement.id, true);
      const still = matchMedia('(prefers-reduced-motion:reduce)').matches;
      $('.name', row).focus({ preventScroll: true });
      const y = row.getBoundingClientRect().top + scrollY - $('.stages').offsetHeight - 12;
      scrollTo({ top: y, behavior: still ? 'auto' : 'smooth' });
      row.classList.add('hit'); setTimeout(() => row.classList.remove('hit'), 700);
    } else if (f) { filter = filter === f.dataset.filter ? null : f.dataset.filter; applyFilter(); }
    else if (nm) toggle(nm.closest('.req').dataset.id);
  });
  app.addEventListener('input', e => { if (e.target.matches('.find')) { query = e.target.value; applyFilter(); } });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && open) { const n = $(`.req[data-id="${open}"] .name`); toggle(open); n.focus(); } });
  $('#viewer').innerHTML = VIEWERS.map(id => `<option value="${id}">${esc((st.users || []).find?.(u => u.id === id)?.name || { u_me: '한서윤', u_dev: '박도현', ai_claude: 'Claude' }[id])}</option>`).join('');
  $('#viewer').addEventListener('change', e => { viewer = e.target.value; filter = null; query = ''; render(); });
  const route = () => { const h = location.hash.slice(1); pid = /^p[0-3]$/.test(h) ? h : 'p1'; filter = null; query = ''; open = null; turn = -1; scrollTo(0, 0); render(); };
  addEventListener('hashchange', route);
  let w = 0; new ResizeObserver(() => { if (app.clientWidth !== w) { w = app.clientWidth; draw(); } }).observe(app);
  addEventListener('load', draw);
  route();
})();
