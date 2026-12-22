(() => {
'use strict';
const C = window.ThreadCore, SAMPLE = window.ThreadSample || {};
const store = C.seed();
const get = (path, u) => C.handle(store, { method: 'GET', path, query: {}, userId: u }).body;
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = (d) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const I = { down: 'M6 9l6 6 6-6', up: 'M7 17L17 7M9 7h8v8', right: 'M4 12h16M13 5l7 7-7 7', find: 'M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l4 4', x: 'M6 6l12 12M18 6L6 18', grid: 'M5 20V9M12 20V4M19 20v-7' };
const STAGE = { impl: '구현', func: '제3자 기능 검증', field: '실사용자 검증', deploy: '운영 배포' };
const ORDER = ['deploy', 'field', 'func', 'impl'];
const DOOR = { done: '확인 완료', doing: '진행·대기', judge: '판단할 것' };
const VIEWERS = ['u_me', 'u_dev', 'ai_claude'], PROJECTS = ['p0', 'p1', 'p2', 'p3'];
const tt = (s) => esc(s).replace(/·/g, '\u2060·'); // 가운뎃점이 줄 머리에 오지 않게
const who = (p) => !p ? '' : p.kind === 'ai' ? p.name : `${p.name}(${p.team})`;
const day = (iso) => { const d = new Date(iso); return `${d.getMonth() + 1}월 ${d.getDate()}일`; };

const S = { u: 'u_me', p: 'p1', view: 'home', id: null, q: '', turn: 0 };
const canSee = (id, u) => !!get('projects/' + id, u)?.milestones;
let M; // 현재 프로젝트를 화면용으로 묶은 것

function model(pid, u) {
  const p = get('projects/' + pid, u), home = get('home', u), sm = SAMPLE[pid] || { reqs: {}, cancelled: [] };
  const mine = [...home.decisions.map((t) => ({ ...t, kind: '결정 대기' })), ...home.handoffs.map((t) => ({ ...t, kind: '인계받은 업무' }))]
    .filter((t) => t.project?.id === pid && t.requirement);
  const all = [];
  p.milestones.forEach((m, mi) => m.requirements.forEach((r) => {
    const st = {}; r.stages.forEach((s) => { st[s.key] = s.state; });
    const x = { ...r, st, m, mi, s: (sm.reqs || {})[r.id] || {}, mine: mine.filter((t) => t.requirement.id === r.id) };
    const bad = ['func', 'field', 'deploy'].find((k) => st[k] === 'fail' || st[k] === 'redo');
    x.group = r.status === 'done' ? 'done' : (x.mine.length || bad || r.status === 'blocked') ? 'judge' : 'doing';
    const last = ['field', 'func', 'impl'].find((k) => st[k] === 'pass');
    x.word = r.status === 'done' ? (x.s.followup ? '후속 조치 1건' : '')
      : x.mine.length ? x.mine[0].kind
      : bad ? (st[bad] === 'fail' ? '검증 실패' : '재검증 필요')
      : r.status !== 'doing' ? C.STATUS[r.status]
      : last === 'impl' ? '구현 보고만 있음' : last ? `${STAGE[last]}까지 통과` : C.STATUS.doing;
    all.push(x);
  }));
  const g = { done: [], doing: [], judge: [] };
  all.forEach((x) => g[x.group].push(x));
  g.done.sort((a, b) => (a.done_at || '').localeCompare(b.done_at || ''));
  const next = mine.map((t) => ({ t, r: all.find((x) => x.id === t.requirement.id) })).filter((x) => x.r);
  const rank = (x) => { const i = next.findIndex((n) => n.r === x); return i < 0 ? 99 : i; };
  g.judge.sort((a, b) => rank(b) - rank(a)); // 지금 할 것이 할 일 판과 맞닿는 오른쪽 끝
  const off = [
    ...p.later.map((r) => ({ ...r, off: '후순위', reason: r.note })),
    ...p.cancelled.map((r) => ({ ...r, off: '취소', reason: r.cancelled?.reason || r.note })),
    ...(sm.cancelled || []).map((r) => ({ ...r, off: '취소', reason: r.reason, sample: true, tasks: [], stages: [] }))
  ].map((r) => ({ ...r, s: {}, st: {}, mine: [] }));
  return { p, all, g, next, off, total: p.progress.total };
}

/* ── 조각: 요구사항 하나 = 네 층 ── */
const cls = (k, v) => v === 'na' ? 'na' : k === 'impl' && v === 'pass' ? 'claim' : v || 'none';
const res = (k, v) => k === 'impl' ? (v === 'pass' ? '구현자 보고' : v === 'part' ? '일부 구현' : '보고 없음')
  : { pass: k === 'deploy' ? '배포됨' : '통과', fail: '실패', redo: '재검증 필요', part: '일부 통과', none: k === 'deploy' ? '배포 전' : '미실시' }[v];
const need = (r) => ORDER.filter((k) => r.st[k] && r.st[k] !== 'na');
const spoken = (r) => `${r.title}. ${C.STATUS[r.status]}${r.word && r.word !== C.STATUS[r.status] ? ', ' + r.word : ''}. ${need(r).reverse().map((k) => `${STAGE[k]} ${res(k, r.st[k])}`).join(', ')}`;
const floors = (r) => ORDER.map((k) => { const v = r.st[k] || 'na'; return `<span class="fl ${cls(k, v)}">${v === 'fail' ? '<span class="fw">실패</span>' : v === 'redo' ? '<span class="fw">재검증</span>' : ''}</span>`; }).join('');
const slab = (r, i, { vt = true, next = false, cur = false } = {}) =>
  `<button class="slab ${r.status === 'done' ? 'done' : ''} ${next ? 'next-slab' : ''} ${r.word ? '' : 'plain'}" data-go="${r.id}" data-tip="${r.id}" style="--i:${i};${vt ? `view-transition-name:s-${r.id}` : ''}" aria-label="${esc(spoken(r))}" ${cur ? 'aria-current="true"' : ''}>${floors(r)}</button>`;
const axis = () => `<div class="axis" aria-hidden="true">${ORDER.map((k) => `<span>${STAGE[k]}${k === 'impl' ? '<small>구현자 보고</small>' : ''}</span>`).join('')}</div>`;

function groupsHTML(mini) {
  let i = 0; const cur = S.view === 'req' ? S.id : null, nx = M.next[S.turn]?.r;
  const inView = (r) => S.view === r.group || (S.view === 'req' && S.id === r.id) || S.view === 'find';
  return Object.keys(DOOR).map((k) => {
    const list = M.g[k], runs = [];
    const sorted = k === 'judge' && mini ? [...list].reverse() : k === 'doing' ? [...new Set(list.map((r) => r.word))].flatMap((w) => list.filter((r) => r.word === w)) : list;
    sorted.forEach((r) => { const l = runs.at(-1); l && k === 'doing' && l.word === r.word ? l.items.push(r) : runs.push({ word: r.word, items: [r] }); });
    const body = list.length ? runs.map((run) => `<div class="run ${!mini && run.items[0] === nx ? 'nx' : ''} ${run.items.some((r) => !need(r).includes('deploy')) ? 'open' : ''}" data-n="${run.items.length}">${run.items.map((r) => slab(r, i++, { vt: !mini || !inView(r), next: !mini && r === nx, cur: r.id === cur })).join('')}${!mini && run.word ? `<span class="word ${k === 'done' ? 'on-ink' : ''} ${run.items[0] === nx ? 'said' : ''}" aria-hidden="true"><span>${esc(run.word)}</span>${k === 'done' ? '<small>예시 데이터</small>' : ''}</span>` : ''}</div>`).join('')
      : `<div class="none-yet">아직<br>없음</div>`;
    return `<div class="group g-${k}" data-n="${list.length}"><div class="slabs">${mini && !list.length ? '<div class="none-yet"></div>' : body}</div>
      <button class="door" data-go="${k}" style="view-transition-name:door-${k}" ${S.view === k ? 'aria-current="page"' : ''}><span class="n">${DOOR[k]}${ic(I.up)}</span><span class="c">${mini ? `<b>${list.length}개</b>` : `<b>${list.length}</b> / ${M.total}개`}</span></button></div>`;
  }).join('');
}

/* 요구사항 하나의 폭은 어디서나 같다. 개수의 비율이 곧 그림의 비율이다 */
function fit() {
  $$('.groups').forEach((box) => {
    const mini = !!box.closest('.dock'), gs = $$('.group', box), g = mini ? 2 : 4, min = mini ? 136 : 136;
    const extra = $('.nx', box) && $('.nx', box).previousElementSibling ? 12 : 0, ns = gs.map((e) => +e.dataset.n), W = box.clientWidth - parseFloat(getComputedStyle(box).paddingRight) - 16 * (gs.length - 1) - extra;
    const pinned = new Set(ns.flatMap((n, i) => n ? [] : [i])); let w = 0;
    for (let k = 0; k < 4; k++) {
      const free = ns.reduce((a, n, i) => pinned.has(i) ? a : a + n, 0), gaps = ns.reduce((a, n, i) => pinned.has(i) ? a : a + g * (n - 1), 0);
      w = (W - pinned.size * min - gaps) / Math.max(1, free);
      const add = ns.findIndex((n, i) => !pinned.has(i) && n * w + g * (n - 1) < min);
      if (add < 0) break; pinned.add(add);
    }
    w = Math.max(3, Math.floor(w * 10) / 10);
    box.style.setProperty('--w', w + 'px');
    gs.forEach((e, i) => { e.style.width = Math.max(min, ns[i] * w + g * (ns[i] - 1) + (extra && e.matches('.g-judge') ? extra : 0)) + 'px'; });
    $$('.run', box).forEach((r) => { const lab = $('.word', r); if (lab) lab.classList.toggle('v', r.dataset.n * w < 88); });
    box.classList.toggle('thin', w < 40);
    $$('.fw', box).forEach((e) => { e.hidden = mini || w < 48; });
  });
}

/* ── 화면 ── */
function header() {
  const p = M.p, cur = p.progress.milestones.findIndex((m) => m.state === 'current');
  $('#top').innerHTML = `<span class="brand">Thread</span>
  <div class="proj"><button aria-expanded="false" aria-controls="menu" id="pj"><h1 style="font-size:inherit">${esc(p.name)}</h1>${ic(I.down)}<span class="sr">프로젝트 바꾸기</span></button>
    <nav class="menu" id="menu" hidden aria-label="프로젝트">${PROJECTS.filter((id) => canSee(id, S.u)).map((id) => {
      const q = id === S.p ? M : model(id, S.u);
      return `<a href="#${id}" ${id === S.p ? 'aria-current="page"' : ''}><strong>${esc(q.p.name)}</strong><span class="bars" aria-hidden="true">${[...q.g.done, ...q.g.doing, ...q.g.judge].map((r) => { const n = need(r), c = n.filter((k) => k !== 'impl' && r.st[k] === 'pass').length; return `<i style="--h:${r.status === 'done' ? 100 : n.length ? c / n.length * 100 : 0}%"></i>`; }).join('')}</span><span>요구사항 ${q.total}개 중 ${q.g.done.length}개 완료</span></a>`;
    }).join('')}</nav></div>
  <p class="where"><span><b>${esc(p.start)} → ${esc(p.finish)}</b></span>${cur >= 0 ? `<span>중간 목표 ${p.milestones.length}개 중 ${cur + 1}번째</span>` : ''}${p.pace?.eta_days ? `<span>약 ${p.pace.eta_days}일 뒤 완료 예상</span>` : ''}</p>
  <div class="tools"><label class="find">${ic(I.find)}<span class="sr">요구사항·업무·담당자 찾기</span><input id="q" type="search" placeholder="요구사항 찾기" value="${esc(S.q)}" autocomplete="off"></label>
    <select id="u" aria-label="보는 사람">${VIEWERS.map((u) => `<option value="${u}" ${u === S.u ? 'selected' : ''}>${esc(get('home', u).me.name)}</option>`).join('')}</select></div>`;
}

function homeView() {
  const n = M.next[S.turn]; let panel;
  if (n) {
    const text = n.t.question || n.t.next_action;
    const from = n.t.kind === '결정 대기' ? `${n.t.requested_by.name} 요청` : n.t.handoff_from ? `${n.t.handoff_from.name} 인계` : '';
    panel = `<aside class="next" aria-labelledby="nx"><h2 id="nx" class="${text.length > 34 ? 'long' : ''}">${esc(text)}</h2><p>${esc([n.t.kind, from].filter(Boolean).join(' · '))}</p><p class="of">${esc(n.r.title)}</p>
      <button class="btn" data-go="${n.r.id}">${n.t.kind === '결정 대기' ? '결정하기' : '업무 확인'}</button>
      ${M.next.length > 1 ? `<div class="pos"><span>처리할 업무 ${M.next.length}건 중 ${S.turn + 1}번째</span><button class="lnk" data-turn>${S.turn + 1 < M.next.length ? '다음 업무' : '처음 업무'}</button></div>` : ''}</aside>`;
  } else {
    const a = M.g.judge.find((r) => r.status === 'blocked') || M.g.judge[0], o = a && a.tasks.find((t) => t.next_owner && t.status !== 'done')?.next_owner;
    panel = `<aside class="next calm" aria-labelledby="nx"><h2 id="nx">처리할 업무 없음</h2>${a ? `<p>${esc(a.word)}${o ? ` · 다음 조치 담당자 ${esc(who(o))}` : ''}</p><button class="btn" data-go="${a.id}">요구사항 확인</button>` : ''}</aside>`;
  }
  return `<div class="ov"><div class="pic">${axis()}<div class="groups">${groupsHTML(false)}</div></div>${panel}</div>`;
}

const cell = (c, all) => {
  const zero = !c.pass && !c.fail, bad = c.fail || zero;
  const t = zero ? `${c.need}건 중 0건 확인` : `${c.need}건 중 ${c.pass}건 통과${c.fail ? `, ${c.fail}건 실패` : ''}`;
  return `<div class="ck ${bad && all !== 'quiet' ? 'bad' : ''} ${zero && all !== 'quiet' ? 'zero' : ''}"><b>${esc(c.type)}</b><span class="row" aria-hidden="true">${Array.from({ length: c.need }, (_, i) => i < c.pass ? '<i class="p"></i>' : i < c.pass + c.fail ? `<i class="f">${ic(I.x)}</i>` : '<i></i>').join('')}</span><span class="res">${t}</span></div>`;
};
const claimed = (r) => r.st.impl === 'pass' || r.st.impl === 'part';
const badChecks = (r) => (r.s.checks || []).filter((c) => c.fail || (claimed(r) && !c.pass));
const labelled = (r, c = '', vt = true) => {
  const n = need(r), rows = n.length ? n : null;
  return `<div class="tower ${c} ${r.status === 'done' ? 'alldone' : ''}" style="grid-template-rows:repeat(${n.length || 1},1fr);${vt ? `view-transition-name:s-${r.id}` : ''}">${rows ? n.map((k) => `<div class="fl ${r.status === 'done' ? 'pass' : cls(k, r.st[k])}"><div class="floor-t"><span>${STAGE[k]}</span><em>${res(k, r.st[k])}</em></div></div>`).join('') : `<div class="fl"><div class="floor-t"><span>${C.STATUS[r.status]}</span><em>검증 단계가 정해지지 않음</em></div></div>`}</div>`;
};
const nextTask = (r) => r.mine[0] || r.tasks.find((t) => t.next_owner && t.status !== 'done');

const headV = (t, sub = '') => `<div class="${sub ? 'vh' : 'vh sr'}"><h2 tabindex="-1">${t}</h2>${sub ? `<p>${sub}</p>` : ''}</div>`;
const sampleNote = (what) => `<p class="note"><b>예시 데이터</b> ${what}은 화면 확인용으로 지어 넣은 값이다.</p>`;

function judgeView() {
  const list = [...M.g.judge].reverse();
  if (!list.length) return `<div class="view">${headV(DOOR.judge)}<div class="empty"><strong>판단할 요구사항 없음</strong></div></div>`;
  return `<div class="view">${headV(DOOR.judge)}<div class="jt">${list.map((r) => {
    const t = nextTask(r), my = r.mine[0], bc = badChecks(r);
    return `<article class="j"><h3><button data-go="${r.id}">${tt(r.title)}</button></h3>${labelled(r)}
      <div class="ask ${my ? '' : 'other'}"><div><strong>${esc(my?.question || t?.next_action || '다음 조치 없음')}</strong>${my ? my.kind : t ? '다음 조치 담당자 ' + esc(who(t.next_owner)) : ''}</div>${my ? `<button class="btn" data-go="${r.id}">${my.kind === '결정 대기' ? '결정하기' : '업무 확인'}</button>` : ''}</div>
      <div class="cells">${bc.map((c) => cell(c)).join('')}</div></article>`;
  }).join('')}</div>${list.some((r) => badChecks(r).length) ? sampleNote('검증 종류별 건수') : ''}</div>`;
}

function chunks(list, cols) { const out = []; for (let i = 0; i < list.length; i += cols) out.push(list.slice(i, i + cols)); return out; }
const segs = (row) => row.reduce((a, r) => { const l = a.at(-1); l && l.m.id === r.m.id ? l.n++ : a.push({ m: r.m, n: 1 }); return a; }, []);
const seen = new Set();
const segHTML = (row, off) => { if (row.length === 1 && seen.has(row[0].m.id)) return ''; let c = off; return segs(row).map((s) => { const pr = M.p.progress.milestones.find((x) => x.id === s.m.id), h = `<div class="seg" style="grid-column:${c}/span ${s.n}">${esc(s.m.title)}<small>${seen.has(s.m.id) ? '이어짐' : `요구사항 ${pr.total}개 중 ${pr.done}개 완료`}</small></div>`; seen.add(s.m.id); c += s.n; return h; }).join(''); };
const width = () => Math.min(document.documentElement.clientWidth, 1920);

function tiles(list) {
  seen.clear();
  const cols = Math.max(1, Math.floor((width() - 160) / 188)), use = Math.min(cols, Math.max(3, list.length));
  return chunks(list, use).map((row) => `<div class="trow" style="--cols:${use}">${segHTML(row, 2)}${axis()}${row.map((r, i) => {
    const t = nextTask(r);
    return `<article class="t" style="grid-column:${i + 2}"><h3><button data-go="${r.id}">${tt(r.title)}</button></h3>
      <div class="tw"><div class="slab ${r.status === 'done' ? 'done' : ''}" style="view-transition-name:s-${r.id}" aria-hidden="true">${floors(r)}</div></div>
      <p class="who"><b>${esc(r.status === 'done' ? DOOR.done : r.group === 'judge' ? r.word : C.STATUS[r.status])}</b>${t ? `<br>다음 조치 ${esc(t.next_owner.name)}` : ''}</p></article>`;
  }).join('')}</div>`).join('');
}
const offHTML = (list, open) => list.length ? `<details class="ex" ${open ? 'open' : ''}><summary>진척에서 제외 ${['후순위', '취소'].map((k) => [k, list.filter((r) => r.off === k).length]).filter((x) => x[1]).map(([k, n]) => `${k} ${n}개`).join(', ')}</summary><ul>${list.map((r) => `<li><button data-go="${r.id}">${r.off === '취소' ? `<s>${esc(r.title)}</s>` : esc(r.title)}<span>${r.off}</span></button></li>`).join('')}</ul></details>` : '';

function doingView() {
  const l = M.g.doing;
  return `<div class="view">${headV(DOOR.doing)}${l.length ? tiles(l) : '<div class="empty"><strong>진행·대기 요구사항 없음</strong></div>'}${offHTML(M.off, M.off.length <= 4)}</div>`;
}
function doneView() {
  const l = M.g.done;
  if (!l.length) {
    const c = M.all.filter((r) => r.st.impl === 'pass').length;
    return `<div class="view">${headV(DOOR.done)}<div class="empty"><strong>확인을 마친 요구사항이 아직 없음</strong>${c ? `<p>구현자가 보고한 요구사항 ${c}개는 남은 검증을 기다린다.</p>` : ''}<button class="btn2" data-go="doing">${DOOR.doing} 보기</button></div></div>`;
  }
  const cols = Math.min(l.length, Math.max(1, Math.floor((width() - 64) / 400)));
  seen.clear(); const byM = [...l].sort((a, b) => a.mi - b.mi);
  return `<div class="view">${headV(DOOR.done)}${chunks(byM, cols).map((row) => `<div class="dt" style="grid-template-columns:repeat(${cols},minmax(0,1fr))">${segHTML(row, 1)}${row.map((r) => `<article class="d" style="view-transition-name:s-${r.id}"><h3><button data-go="${r.id}">${tt(r.title)}</button></h3><p class="sub">${day(r.done_at)} 완료</p>
    <div class="cells">${(r.s.checks || []).map((c) => cell(c)).join('')}</div>${r.s.followup ? `<p class="hotline"><b>완료 후 후속 조치 1건, ${esc(r.s.followup.state)}</b><br>${esc(r.s.followup.text)}</p>` : ''}</article>`).join('')}</div>`).join('')}${l.some((r) => r.s.checks) ? sampleNote('검증 종류별 건수와 후속 조치') : ''}</div>`;
}
function findList() {
  const q = S.q.trim().toLowerCase(), ws = q.split(/\s+/);
  const hay = (r) => [r.title, r.m?.title, C.STATUS[r.status], r.word, r.off, DOOR[r.group], ...(r.s.deliverables || []), ...r.tasks.flatMap((t) => [t.title, t.assignee?.name, t.next_owner?.name])].join(' ').toLowerCase();
  const ok = (r) => { const h = hay(r); return ws.every((w) => h.includes(w)); };
  return [M.all.filter(ok), M.off.filter(ok)];
}
function findView() {
  const [a, b] = findList();
  return `<div class="view">${headV('찾은 요구사항', `진척에 넣는 ${M.total}개 중 ${a.length}개${b.length ? `, 제외한 ${M.off.length}개 중 ${b.length}개` : ''}`)}${a.length ? tiles(a) : ''}${offHTML(b, true)}${!a.length && !b.length ? `<div class="empty"><strong>‘${esc(S.q)}’에 맞는 요구사항 없음</strong><p>요구사항·업무 이름, 담당자, 상태, 산출물로 찾는다.</p><button class="btn2" data-clear>찾기 지우기</button></div>` : ''}</div>`;
}

function reqView() {
  const r = [...M.all, ...M.off].find((x) => x.id === S.id), s = r.s, t = nextTask(r), my = r.mine[0], long = r.title.length > 44;
  const head = `<div class="head"><h2 tabindex="-1" class="${long ? 'long' : ''}">${tt(r.title)}</h2><p>${r.off ? `${r.off} · 진척에서 제외` : `${C.STATUS[r.status]}${r.done_at ? ` · ${day(r.done_at)}` : ''} · 중간 목표 ${r.mi + 1}: ${esc(r.m.title)}`}</p></div>`;
  if (r.off) return `<div class="view"><div class="rq"><div class="tower big off">${r.off}</div><div>${head}<section style="margin:0"><h3>${r.off} 사유</h3><p>${esc(r.reason)}</p></section>${r.sample ? sampleNote('이 취소 요구사항') : ''}</div></div></div>`;
  let act = '';
  if (s.followup) act = `<div class="act"><div><strong>${esc(s.followup.text)}</strong><p>완료 후 후속 조치 1건, ${esc(s.followup.state)} · 담당 ${esc(s.followup.owner)}</p></div></div>`;
  else if (t) {
    const dec = my?.kind === '결정 대기' ? (get('tasks/' + my.id, S.u).task || get('tasks/' + my.id, S.u)).decision : null;
    act = `<div class="act ${my ? '' : 'other'}"><div><strong>${esc(my?.question || t.next_action)}</strong><p>${my ? esc(my.kind) : `다음 조치 담당자 ${esc(who(t.next_owner))}`}</p>${t.blocked_reason ? `<p class="why">${r.status === 'hold' ? '보류' : '막힘'} 사유: ${esc(t.blocked_reason)}</p>` : ''}</div>
      ${my ? `<a class="btn" href="#" data-task>${dec ? '업무에서 결정' : '업무 열기'}</a>` : ''}
      ${dec ? `<ul class="opts" aria-label="선택지 ${dec.options.length}개">${dec.options.map((o, i) => `<li><b>선택지 ${i + 1}. ${esc(o.label)}</b><span>${esc(o.effect || '')}</span>${o.id === dec.recommended ? `<span class="rec">${esc(dec.requested_by.name)} 권고</span>` : ''}</li>`).join('')}</ul>` : ''}</div>`;
  }
  const checks = s.checks?.length ? `<section><h3>구현자 외 확인${s.change ? '<small>현행 기준</small>' : ''}</h3><div class="cells">${s.checks.map((c) => cell(c, claimed(r) ? '' : 'quiet')).join('')}</div></section>` : '';
  const ba = s.before ? `<section><h3>달라지는 것</h3><div class="ba"><div class="b"><small>이전</small>${esc(s.before)}</div>${ic(I.right)}<div class="a ${r.status === 'done' ? 'ok' : ''}"><small>이후${r.status === 'done' ? '' : ' (완료 전)'}</small>${esc(s.after)}</div></div>
    ${s.change ? `<div class="chg"><b>요구사항 변경</b> <s>${esc(s.change.from)}</s><br><b>${esc(s.change.to)}</b><br>변경 전에 받은 검증은 효력 없음</div>` : ''}</section>` : '';
  const dl = s.deliverables ? `<section class="dl"><h3>산출물 ${s.deliverables.length}개</h3>${s.deliverables.length ? `<ul>${s.deliverables.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>` : '<p>등록된 산출물 없음</p>'}</section>` : '';
  const tk = `<section class="tk"><h3>업무 ${r.tasks.length}건${r.hidden_tasks ? `<small>열람 제한 업무 ${r.hidden_tasks}건</small>` : ''}</h3>${r.tasks.length ? `<ul>${r.tasks.map((k) => `<li><span class="st">${C.STATUS[k.status]}</span><a href="#" data-task>${esc(k.title)}</a><p>담당 ${esc(who(k.assignee))}</p>${k.next_owner && k.status !== 'done' && k.id !== t?.id ? `<p>다음 조치 <b>${esc(who(k.next_owner))}</b> ${esc(k.next_action)}</p>` : ''}</li>`).join('')}</ul>` : '<p>등록된 업무 없음</p>'}</section>`;
  return `<div class="view"><div class="rq">${labelled(r, 'big')}<div>${head}${act}${checks}${ba}<div class="two">${tk}${dl}</div>${s.before ? sampleNote('확인 건수, 이전·이후, 요구사항 변경, 산출물, 후속 조치') : ''}</div></div></div>`;
}

const VIEW = { home: homeView, judge: judgeView, doing: doingView, done: doneView, find: findView, req: reqView };
function render() {
  document.title = `${M.p.name} · Thread`;
  $('#main').innerHTML = VIEW[S.view]();
  const d = $('#dock'); d.hidden = S.view === 'home';
  d.innerHTML = S.view === 'home' ? '' : `<button class="home" data-go="home">${ic(I.grid)}전체 그림</button><div class="groups">${groupsHTML(true)}</div>`;
  hideTip(); fit();
}

/* ── 이동 ── */
const hash = () => '#' + S.p + (S.view === 'home' ? '' : '/' + (S.view === 'req' ? S.id : S.view));
let from = null, still = matchMedia('(prefers-reduced-motion:reduce)');
function move(fn, focus) {
  const run = () => { fn(); render(); scrollTo(0, 0); };
  const after = () => { const e = typeof focus === 'string' ? $(focus) : null; e?.focus({ preventScroll: true }); };
  if (document.startViewTransition && !still.matches) document.startViewTransition(() => { run(); after(); }).finished.catch(() => {});
  else { run(); after(); }
}
function route() {
  const [p, v] = decodeURIComponent(location.hash.slice(1)).split('/');
  const pid = PROJECTS.includes(p) && canSee(p, S.u) ? p : 'p1', newP = pid !== S.p || !M, back = S.view === 'req' ? S.id : S.view;
  const apply = () => {
    if (newP) { S.p = pid; S.turn = 0; S.q = ''; M = model(S.p, S.u); }
    S.id = null;
    if (!v) S.view = 'home';
    else if (VIEW[v] && v !== 'req' && v !== 'home') S.view = v;
    else if ([...M.all, ...M.off].some((r) => r.id === v)) { S.view = 'req'; S.id = v; } else S.view = 'home';
    if (S.view === 'find' && !S.q.trim()) S.view = 'home';
    if (S.view !== 'find' && S.view !== 'req') S.q = '';
    if (newP) header(); else if ($('#q').value !== S.q) $('#q').value = S.q;
  };
  if (newP) { apply(); render(); $('.pic')?.classList.add('rise'); setTimeout(() => $('.pic')?.classList.remove('rise'), 1400); return; }
  move(apply, document.activeElement?.id === 'q' ? null : v ? '#main h2' : `[data-go="${back}"]`);
}
const go = (v) => { location.hash = '#' + S.p + (v === 'home' ? '' : '/' + v); };

document.addEventListener('click', (e) => {
  const m = $('#menu'), pj = e.target.closest('#pj');
  if (pj) { m.hidden = !m.hidden; pj.setAttribute('aria-expanded', !m.hidden); return; }
  if (m && !m.hidden) { m.hidden = true; $('#pj').setAttribute('aria-expanded', 'false'); }
  const g = e.target.closest('[data-go]'); if (g) return go(g.dataset.go);
  if (e.target.closest('[data-turn]')) return move(() => { S.turn = (S.turn + 1) % M.next.length; const n = M.next[S.turn].r; M.g.judge = [...M.g.judge.filter((r) => r !== n), n]; }, '[data-turn]');
  if (e.target.closest('[data-clear]')) { S.q = ''; go('home'); return; }
  if (e.target.closest('[data-task]')) { e.preventDefault(); const t = $('#toast'); t.textContent = '업무 상세 화면은 이 시안에 들어 있지 않다'; t.classList.add('on'); setTimeout(() => t.classList.remove('on'), 2400); }
});
document.addEventListener('input', (e) => {
  if (e.target.id !== 'q') return;
  S.q = e.target.value;
  if (!S.q.trim()) return S.view === 'find' && go('home');
  if (S.view === 'find') render(); else go('find');
});
document.addEventListener('change', (e) => { if (e.target.id === 'u') { S.u = e.target.value; S.turn = 0; move(() => { if (!canSee(S.p, S.u)) { S.p = 'p1'; S.view = 'home'; S.id = null; history.replaceState(null, '', hash()); } M = model(S.p, S.u); if (S.id && ![...M.all, ...M.off].some((r) => r.id === S.id)) { S.view = 'home'; history.replaceState(null, '', hash()); } header(); }, '#u'); } });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const m = $('#menu'); if (m && !m.hidden) { m.hidden = true; $('#pj').setAttribute('aria-expanded', 'false'); $('#pj').focus(); return; }
    if (S.view !== 'home') { if (e.target.id === 'q') { e.preventDefault(); S.q = ''; e.target.value = ''; e.target.blur(); } go('home'); }
  }
  if (e.key === '/' && !/INPUT|SELECT/.test(e.target.tagName)) { e.preventDefault(); $('#q').focus(); }
});

/* 이름은 올려놓거나 초점이 가면 나온다 */
const tip = $('#tip');
function hideTip() { tip.hidden = true; }
function showTip(b) {
  const r = M.all.find((x) => x.id === b.dataset.tip); if (!r) return;
  tip.innerHTML = `${esc(r.title)}<small>${esc(r.status === 'done' ? DOOR.done : [C.STATUS[r.status], r.word].filter((x, i, a) => x && a.indexOf(x) === i).join(' · '))}</small>`;
  tip.hidden = false;
  const a = b.getBoundingClientRect(), t = tip.getBoundingClientRect(), dock = b.closest('.dock');
  tip.style.left = Math.max(8, Math.min(innerWidth - t.width - 8, a.left + a.width / 2 - t.width / 2)) + 'px';
  tip.style.top = (dock ? a.top - t.height - 12 : a.top + a.height * .5 + 8) + 'px';
}
for (const [on, off] of [['pointerover', 'pointerout'], ['focusin', 'focusout']]) {
  document.addEventListener(on, (e) => { const b = e.target.closest?.('[data-tip]'); if (b && (on === 'pointerover' || b.matches(':focus-visible'))) showTip(b); });
  document.addEventListener(off, (e) => { if (e.target.closest?.('[data-tip]')) hideTip(); });
}
let rz; addEventListener('resize', () => { fit(); clearTimeout(rz); rz = setTimeout(() => { if (S.view !== 'home') { const y = scrollY; render(); scrollTo(0, y); } }, 150); });
addEventListener('hashchange', route);
route();
})();
