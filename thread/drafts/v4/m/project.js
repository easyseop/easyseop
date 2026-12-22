(() => {
'use strict';
const T = ThreadCore, state = T.seed();
const get = (path, u) => T.handle(state, { method: 'GET', path, query: {}, userId: u }).body;
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const LEVELS = ['impl', 'func', 'field', 'deploy'];
const NAME = { impl: '구현', func: '제3자 기능 검증', field: '실사용자 검증', deploy: '운영 배포' };
const SHORT = { impl: '구현', func: '제3자 검증', field: '실사용자', deploy: '배포' };
const VIEWERS = [['u_me', '한서윤(기획)'], ['u_dev', '박도현(개발)'], ['ai_claude', 'Claude(AI)']];
let viewer = 'u_me', pid = 'p1', openId = null, filter = 'all', q = '', M = null, turnAt = -1;

const day = (iso) => { const d = new Date(iso); return `${d.getMonth() + 1}월 ${d.getDate()}일`; };
const who = (p) => p ? (p.kind === 'ai' ? p.name : `${p.name}(${p.team})`) : '없음';

/* ---------- 기록에서 계산 ---------- */
function model() {
  const p = get('projects/' + pid, viewer), home = get('home', viewer);
  const sm = ThreadSample[pid] || { reqs: {}, cancelled: [] };
  const mine = {};
  for (const [k, label] of [['decisions', '결정 대기'], ['handoffs', '인계받은 업무']])
    for (const t of home[k]) if (t.project.id === pid && t.requirement) (mine[t.requirement.id] ||= []).push({ label, t });
  const changed = new Set(home.since.changes.filter((c) => c.project.id === pid && c.requirement).map((c) => c.requirement.id));
  const reqs = [];
  p.milestones.forEach((m, mi) => m.requirements.forEach((r) => {
    const s = sm.reqs[r.id] || {}, st = Object.fromEntries(r.stages.map((x) => [x.key, x.state]));
    const zero = (st.impl === 'pass' && !['none', 'na'].includes(st.func)) ? (s.checks || []).filter((c) => c.need && !c.pass && !c.fail) : [];
    const bad = LEVELS.filter((k) => st[k] === 'fail' || st[k] === 'redo');
    const claimed = st.impl === 'pass' && st.func === 'none';
    reqs.push({ r, s, st, mi, zero, bad, claimed, mine: mine[r.id] || [], changed: changed.has(r.id),
      floors: LEVELS.filter((k) => st[k] !== 'na'),
      trouble: r.status === 'blocked' || bad.length > 0 || zero.length > 0 || !!s.followup || claimed });
  }));
  return { p, sm, reqs, mineN: reqs.reduce((n, x) => n + x.mine.length, 0) };
}
const stateWord = (x) => x.r.status === 'done' && x.r.done_at ? `완료 ${day(x.r.done_at)}` : T.STATUS[x.r.status];
const VERDICT = { pass: { impl: '완료 보고', func: '통과', field: '통과', deploy: '배포됨' }, fail: '실패', redo: '재검증 필요', part: '일부 업무만 통과', none: '미실시' };
const verdict = (k, s) => s === 'pass' ? VERDICT.pass[k] : VERDICT[s] || '미실시';
const spoken = (x) => `${x.r.title}. ${stateWord(x)}. ${x.floors.map((k) => `${NAME[k]} ${verdict(k, x.st[k])}`).join(', ')}` +
  x.mine.map((m) => `. ${m.label}: ${m.t.next_action}`).join('') + x.zero.map((c) => `. ${c.type} 확인 ${c.need}건 중 0건`).join('') + (x.s.followup ? '. 완료 후 후속 조치 있음' : '');

/* ---------- 입체 그림 ---------- */
const poly = (pts, c, extra = '') => `<polygon class="${c}" points="${pts.map((p) => p.map((n) => n.toFixed(1)).join()).join(' ')}" ${extra}/>`;
/* 한 층. P(s,d,z)는 화면 좌표, kind: solid 확인됨 / frame 구현 보고 / bad 실패 / ghost 아직 없음 */
function block(P, s, d, ws, wd, z, h, kind, cls = '', cap = true) {
  const t = z + h;
  const A = [P(s, d, z), P(s, d + wd, z), P(s, d + wd, t), P(s, d, t)];
  const B = [P(s, d + wd, z), P(s + ws, d + wd, z), P(s + ws, d + wd, t), P(s, d + wd, t)];
  const C = [P(s, d, t), P(s, d + wd, t), P(s + ws, d + wd, t), P(s + ws, d, t)];
  if (kind === 'ghost') return poly(A, 'ghost ' + cls) + poly(B, 'ghost ' + cls) + (cap ? poly(C, 'ghost ' + cls) : '');
  const v = kind === 'bad' ? ['--bad-a', '--bad', '--bad-top'] : kind === 'frame' ? ['--frame-a', '--frame-b', '--frame-top'] : ['--solid-a', '--solid-b', '--solid-top'];
  let o = poly(A, cls, `fill="var(${v[0]})"`) + poly(B, cls, `fill="var(${v[1]})"`) + poly(C, cls, `fill="var(${v[2]})"`);
  if (kind === 'frame') { /* 기둥만 선 골조 */
    const L = (p1, p2, w = 2) => `<line x1="${p1[0].toFixed(1)}" y1="${p1[1].toFixed(1)}" x2="${p2[0].toFixed(1)}" y2="${p2[1].toFixed(1)}" stroke="var(--frame-line)" stroke-width="${w}" stroke-linecap="round"/>`;
    for (const f of [0, 1 / 3, 2 / 3, 1]) o += L(P(s, d + wd * f, z), P(s, d + wd * f, t)) + L(P(s + ws * f, d + wd, z), P(s + ws * f, d + wd, t));
    o += L(A[3], A[2]) + L(B[3], B[2]) + L(A[0], A[1]) + L(B[0], B[1]);
  }
  return o;
}
const kindOf = (k, s) => s === 'pass' ? (k === 'impl' ? 'frame' : 'solid') : s === 'fail' || s === 'redo' ? 'bad' : s === 'part' ? 'part' : 'ghost';

function layout() {
  const vw = document.documentElement.clientWidth, stack = vw < 1240;
  const A = stack ? 0.866 : 0.894, B = stack ? 0.5 : 0.447, n = M.reqs.length;
  const left = stack ? 136 : 160, right = stack ? 20 : 32, top0 = stack ? 24 : 8;
  let span = (vw - left - right) / A;                       // 길이 + 깊이
  const room = Math.max(window.innerHeight - 56, 700);
  if (!stack) span = Math.min(span, (room - 190) / B);
  const gap = 12, ms = M.p.milestones.map((m) => Math.max(m.requirements.length, n > 9 ? 1.7 : 1));
  const units = ms.reduce((a, b) => a + b, 0), gaps = gap * (ms.length - 1);
  const nameLen = stack ? 176 : 212;
  let u = (span - gaps - nameLen - 56) / (units + 0.5);
  u = Math.min(u, 190);
  const w = u * 0.5, back = 20, D = back + w + 14 + nameLen + 12, L = units * u + gaps;
  const h = Math.max(22, Math.min(40, w * 0.52));
  const ox = Math.max(left, left + (vw - left - right - (L + D) * A) / 2);
  const riser = 72;
  const flagRoom = stack ? 84 : 0;
  const topRel = -(L - u) * B - 4 * h - 24;
  let oy = Math.max(top0 + flagRoom - topRel, 0);
  let H = oy + D * B + riser + 24;
  if (!stack && H < room) { oy += Math.min((room - H), 60); H = room; }
  const P = (s, d, z = 0) => [ox + (s + d) * A, oy - s * B + d * B - z];
  let s0 = 0; const plates = M.p.milestones.map((m, i) => { const o = { m, s: s0, len: ms[i] * u, now: M.p.progress.milestones[i].state === 'current', pr: M.p.progress.milestones[i] }; s0 += o.len + gap; return o; });
  const seen = {};
  M.reqs.forEach((x) => { const pl = plates[x.mi], k = seen[x.mi] = (seen[x.mi] ?? -1) + 1; const slack = pl.len - pl.m.requirements.length * u; x.at = pl.s + slack / 2 + k * u + (u - w) / 2; x.slot = x.at - (u - w) / 2; x.now = pl.now; });
  return { vw, stack, A, B, u, w, h, D, L, back, nameLen, ox, oy, H, P, plates, riser };
}

function scene(enter) {
  const g = layout(), { P, A, B, w, h, u, D } = g; M.g = g;
  const pre = [], ab = [];
  /* 판 */
  for (const pl of [...g.plates].reverse()) {
    const n = pl.now ? 'now' : 'slab', z = -g.riser;
    pre.push(poly([P(pl.s, 0), P(pl.s, D), P(pl.s, D, z), P(pl.s, 0, z)], '', `fill="var(--${n}-a)"`) +
      poly([P(pl.s, D), P(pl.s + pl.len, D), P(pl.s + pl.len, D, z), P(pl.s, D, z)], '', `fill="var(--${n}-b)"`) +
      poly([P(pl.s, 0), P(pl.s, D), P(pl.s + pl.len, D), P(pl.s + pl.len, 0)], '', `fill="var(--${n})"`));
    const [x, y] = P(pl.s, D);
    ab.push(`<div class="lay riser ${n === 'now' ? 'now' : ''}" title="${esc(pl.m.title)}" style="width:${pl.len.toFixed(0)}px;height:${g.riser}px;transform:matrix(${A},${-B},0,1,${x.toFixed(1)},${y.toFixed(1)})"><i>${pl.now ? '현재 ' : ''}중간 목표${pl.len > 250 ? ` · 요구사항 ${pl.pr.total}개 중 ${pl.pr.done}개 완료` : ` ${pl.pr.done}/${pl.pr.total}개${pl.len > 160 ? ' 완료' : ''}`}</i><b>${esc(pl.m.title)}</b></div>`);
  }
  /* 끝에 세운 성공 조건 */
  { const s = g.L + 2, z = 78, [x, y] = P(s, 0, z), a = P(s, 4), a2 = P(s, 4, z), b = P(s, D - 4), b2 = P(s, D - 4, z);
    pre.unshift(`<path d="M${a}L${a2}M${b}L${b2}" stroke="var(--white)" stroke-width="3"/>`);
    ab.push(`<div class="lay end" title="${esc(M.p.finish)}" style="width:${D.toFixed(0)}px;padding-left:${(g.back + w + 8).toFixed(0)}px;transform:matrix(${A},${B},0,1,${x.toFixed(1)},${y.toFixed(1)})"><small>성공 조건</small><b class="${M.p.finish.length > 12 ? 'long' : ''}">${esc(M.p.finish)}</b></div>`); }
  /* 건물: 먼 것부터 */
  const bs = [], names = [];
  M.reqs.forEach((x, i) => {
    const s = x.at, d = g.back; let o = '', faces = '';
    const floors = x.floors.length ? x.floors : ['work'], tall = floors.length * h;
    o += poly([P(s, d), P(s, d + w), P(s + w, d + w), P(s + w, d)], '', 'fill="var(--shade)"');
    const face = (z, hh, txt, slip = 0, cls = '') => { const [fx, fy] = P(s, d + w + slip, z + hh); faces += `<div class="lay face ${w < 46 ? 'tiny' : ''} ${cls} ${x.now ? 'now-face' : ''}" style="width:${w.toFixed(1)}px;height:${hh.toFixed(1)}px;transform:matrix(${A},${-B},0,1,${fx.toFixed(1)},${fy.toFixed(1)})">${txt}</div>`; };
    floors.forEach((k, f) => {
      const kind = k === 'work' ? (x.r.status === 'done' ? 'solid' : 'ghost') : kindOf(k, x.st[k]), z = f * h, slip = kind === 'bad' ? w * 0.26 : 0;
      const style = `style="--w:${i * 45 + f * 60}ms;--bx:${(-slip * A).toFixed(1)}px;--by:${(-slip * B).toFixed(1)}px"`;
      if (kind === 'ghost') o += block(P, s, d, w, w, z, h, 'ghost', '', f === floors.length - 1);
      else if (kind === 'part') o += block(P, s, d, w, w, z, h, 'ghost') + `<g class="floor" ${style}>${block(P, s, d + w / 2, w, w / 2, z, h - 2, 'solid')}</g>`;
      else { if (slip) o += block(P, s, d, w, w, z, h, 'ghost'); o += `<g class="floor ${slip ? 'slip' : ''}" ${style}>${block(P, s, d + slip, w, w, z, h - 2, kind)}</g>`; }
      if (slip) face(z, h - 2, w > 66 ? '검증 실패' : '실패', slip);
      if (floors.length < 4 && kind === 'ghost' && !(x.r.status === 'blocked' && f === 0)) face(z, h, w > 66 ? (SHORT[k] || '업무') : (k === 'func' ? '제3자' : SHORT[k] || '업무'), 0, 'lit');
    });
    if (x.r.status === 'blocked') { const hh = h - 2; o += `<g class="floor" style="--w:${i * 45}ms">${block(P, s - 4, d + w + 2, w + 8, 5, 0, hh, 'bad')}</g>`; face(0, hh, '막힘', 7); }
    if (x.s.followup) { const z = (floors.length - 1) * h + 3, hh = h - 8; o += `<g class="floor" style="--w:${i * 45 + 300}ms">${block(P, s + 4, d + w - 1, w - 8, 4, z, hh, 'bad')}</g>`; face(z, hh, w > 66 ? '후속 조치' : '후속', 3); }
    o += poly([P(s, d), P(s, d + w), P(s + w, d + w), P(s + w, d + w, tall), P(s + w, d, tall), P(s, d, tall)], 'edge') ;
    o += poly([P(s, d), P(s, d + w), P(s + w, d + w), P(s + w, d + w, tall), P(s + w, d, tall), P(s, d, tall)], 'hit', 'fill="transparent"');
    x.tall = tall;
    bs.push(`<div class="b ${x.now ? 'now' : ''}" data-r="${x.r.id}" style="position:absolute;inset:0;pointer-events:none;z-index:${10 - 0}"><svg style="position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none" aria-hidden="true">${o}</svg><div aria-hidden="true">${faces}</div></div>`);
    /* 바닥에 적은 이름: 글줄은 길에서 앞쪽으로 */
    const push = x.bad.length ? w * 0.18 : 0, [nx, ny] = P(x.slot + u - 3, g.back + w + 10 + push);
    /* 자리에 들어가는 줄 수만큼만 적는다. 좁으면 상태 낱말부터 뺀다 */
    const room = Math.max(1, Math.floor((u - 6) / 21.2)), chip = x.zero.length > 0 && room > 1, word = x.r.status !== 'blocked' && room > (chip ? 3 : 2);
    const lines = Math.max(1, room - chip - word), len = g.nameLen - push - 10 * Math.min(room, 5);
    names.push(`<button class="lay name ${x.now ? 'now' : ''}" data-r="${x.r.id}" aria-label="${esc(spoken(x))}" style="width:${len.toFixed(0)}px;transform:matrix(${A},${B},-0.52,0.7,${nx.toFixed(1)},${ny.toFixed(1)})">${!word ? '' : `<span class="st">${stateWord(x)}</span>`}${chip ? `<span class="st chip">${esc(x.zero[0].type)} 확인 0/${x.zero[0].need}건</span>` : ''}<span class="ti" style="-webkit-line-clamp:${lines}">${esc(x.r.title)}</span></button>`);
  });
  /* 층 이름: 첫 건물 왼쪽 */
  const first = M.reqs[0]; let ruler = '', rl = '';
  if (first) { const base = P(first.at, g.back);
    LEVELS.forEach((k, f) => { const y = base[1] - f * h - h / 2, x1 = base[0] - 12; rl += `<line x1="${x1}" x2="${base[0] - 3}" y1="${y}" y2="${y}" stroke="var(--white)" stroke-width="1.25"/>`;
      ruler += `<div class="rul" style="right:calc(100% - ${x1 - 8}px);top:${(y - 8).toFixed(1)}px">${NAME[k]}${k === 'impl' ? '<small>(구현자 보고)</small>' : ''}</div>`; }); }
  const st = P(0, 0), startEl = `<div class="start" style="left:32px;top:${(st[1] + 56).toFixed(0)}px;width:${(g.ox - 8).toFixed(0)}px">시작<b>${esc(M.p.start)}</b></div>`;

  const { p, reqs } = M, pr = p.progress, claimed = reqs.filter((x) => x.claimed).length;
  const head = `<section class="head"><h1>${esc(p.name)}</h1><p class="goal">${esc(p.goal)}</p><div><p class="sum">요구사항 ${pr.total}개 중 ${pr.done}개 완료</p><p class="note">${claimed ? `구현 보고만 있고 다른 사람 확인이 없는 것 ${claimed}개` : p.pace.eta_days ? `최근 14일 속도로는 약 ${p.pace.eta_days}일 뒤 모두 완료` : reqs.some((x) => x.st.func === 'pass' && x.st.field === 'none') ? `제3자 기능 검증은 통과하고 실사용자 검증이 남은 것 ${reqs.filter((x) => x.st.func === 'pass' && x.st.field === 'none').length}개` : `${p.pace.remaining}개 남음`}</p></div>${''}</section>`;
  const F = [['all', '전체', reqs.length], ['mine', '내가 처리할 업무', reqs.filter((x) => x.mine.length).length], ['bad', '문제·미확인', reqs.filter((x) => x.trouble).length], ['left', '남음', reqs.filter((x) => x.r.status !== 'done').length], ['done', '완료', reqs.filter((x) => x.r.status === 'done').length], ['new', '마지막 확인 이후 변경', reqs.filter((x) => x.changed).length]];
  const tools = `<section class="tools" aria-label="찾기"><input id="q" type="search" placeholder="요구사항·업무·담당자 찾기" aria-label="요구사항·업무·담당자 찾기" value="${esc(q)}"><div class="filters">${F.map(([k, l, c]) => `<button class="btn" data-f="${k}" aria-pressed="${filter === k}" ${c ? '' : 'disabled'}>${l} ${c}개</button>`).join('')}</div><p class="hits" id="hits" role="status"></p></section>`;
  const world = `<div class="world ${enter ? 'enter' : ''}" id="world" style="height:${g.H.toFixed(0)}px"><svg aria-hidden="true">${pre.join('')}${rl}</svg>${ab.join('')}${ruler}${startEl}${names.join('')}<div class="tower">${bs.reverse().join('')}</div><svg id="poles" aria-hidden="true" style="z-index:15"></svg><div id="flags"></div>${g.stack ? '' : head + tools}</div>`;
  const later = p.later, gone = M.sm.cancelled.concat(p.cancelled || []);
  const out = later.length + gone.length ? `<section class="out" aria-label="진척에서 제외한 요구사항">${later.length ? `<div><h2>후순위 요구사항 ${later.length}개 (진척에서 제외)</h2><ul>${later.map((r) => `<li><b>${esc(r.title)}</b>${esc(r.note)}</li>`).join('')}</ul></div>` : ''}${gone.length ? `<div class="gone"><h2>취소한 요구사항 ${gone.length}개 (진척에서 제외)</h2><ul>${gone.map((r) => `<li><b>${esc(r.title)}</b>${esc(r.reason || r.cancelled?.reason || '')}</li>`).join('')}</ul></div>` : ''}</section>` : '';
  $('#main').innerHTML = `<div class="stage ${g.stack ? 'stack' : ''}">${g.stack ? head : ''}${world}${g.stack ? tools : ''}</div>${out}`;
  flags(); apply();
}

/* 내 차례 깃발: 겹치지 않는 자리를 찾아 세운다 */
function flags() {
  const g = M.g, box = $('#flags'), placed = [], wr = $('#world').getBoundingClientRect();
  if (!g.stack) { const r = $('.head').getBoundingClientRect(); placed.push([r.left - wr.left, r.top - wr.top, r.right - wr.left, r.bottom - wr.top]); }
  { const a = g.P(g.L, 0, 90), b = g.P(g.L, g.D); placed.push([a[0], a[1], b[0], b[1]]); }
  let poles = '';
  M.reqs.filter((x) => x.mine.length).forEach((x) => {
    const m = x.mine[0], el = document.createElement('button'), W = g.stack ? 220 : 236;
    el.className = 'flag'; el.dataset.r = x.r.id; el.style.width = W + 'px';
    el.innerHTML = `<b>${m.label}${x.mine.length > 1 ? ` 외 ${x.mine.length - 1}건` : ''}</b><span>${esc(m.t.next_action)}</span>`;
    el.setAttribute('aria-label', `${m.label}: ${m.t.next_action}. 요구사항: ${x.r.title}`);
    box.append(el);
    const fh = el.offsetHeight, [px, py] = g.P(x.at + g.w / 2, g.back + g.w / 2, x.tall);
    let best = null;
    for (let step = 0; step < 50 && !best; step++) for (const [lx, wait] of [[px - W, 0], [px - W + 60, 4], [px - W + 110, 6], [px, 10]]) {
      if (step < wait) continue; const lift = 16 + (step - wait) * 6;
      const l = Math.max(8, Math.min(lx, g.vw - W - 8)), t = py - lift - fh, r = [l, t, l + W, t + fh];
      if (t < 0 && !g.stack) continue;
      if (!placed.some((q) => r[0] < q[2] + 6 && r[2] > q[0] - 6 && r[1] < q[3] + 6 && r[3] > q[1] - 6)) { best = r; break; }
    }
    best ||= [Math.max(8, px - W), Math.max(4, py - 16 - fh), 0, 0];
    placed.push([best[0], best[1], best[0] + W, best[1] + fh]);
    el.style.left = best[0] + 'px'; el.style.top = best[1] + 'px';
    poles += `<line class="pole" x1="${px}" x2="${px}" y1="${best[1]}" y2="${py}"/>`;
  });
  $('#poles').innerHTML = poles;
}

/* ---------- 찾기·거르기 ---------- */
function matches(x) {
  const f = { all: 1, mine: x.mine.length, bad: x.trouble, left: x.r.status !== 'done', done: x.r.status === 'done', new: x.changed }[filter];
  if (!f) return false;
  if (!q.trim()) return true;
  const hay = [x.r.title, stateWord(x), ...(x.s.deliverables || []), ...x.r.tasks.flatMap((t) => [t.title, t.next_action, who(t.next_owner), who(t.assignee)])].join(' ').toLowerCase();
  return q.trim().toLowerCase().split(/\s+/).every((w) => hay.includes(w));
}
function apply() {
  const on = new Set(M.reqs.filter(matches).map((x) => x.r.id)), narrowed = filter !== 'all' || q.trim();
  $$('[data-r]', $('#main')).forEach((e) => { e.classList.toggle('dim', !on.has(e.dataset.r)); e.classList.toggle('hot', openId === e.dataset.r); });
  $$('[data-f]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.f === filter));
  const h = $('#hits');
  if (h) h.textContent = narrowed ? (on.size ? `요구사항 ${M.reqs.length}개 중 ${on.size}개 표시` : '맞는 요구사항이 없다. 찾는 말을 줄이거나 전체를 누른다.') : '예시 데이터: 종류별 확인 건수, 후속 조치, 요구사항 변경, 산출물, 이전·이후, 취소';
}

/* ---------- 상세: 층을 떼어 놓은 건물 ---------- */
function checks(x) {
  if (!x.s.checks || !x.s.checks.length) return '';
  return `<div class="ck">${x.s.checks.map((c) => { const rest = c.need - c.pass - c.fail;
    return `<span>${esc(c.type)}</span><span class="cells" aria-hidden="true">${'<i class="p"></i>'.repeat(c.pass)}${'<i class="f"></i>'.repeat(c.fail)}${'<i></i>'.repeat(rest)}</span><p class="${c.fail || (!c.pass && x.zero.includes(c)) ? 'bad' : ''}">${c.need}건 중 ${c.pass}건 통과${c.fail ? `, ${c.fail}건 실패` : ''}${rest ? `, ${rest}건 미실시` : ''}</p>`; }).join('')}</div>`;
}
function panel(animate) {
  const el = $('#panel'), x = M.reqs.find((y) => y.r.id === openId);
  if (!x) { el.hidden = true; shift(); return; }
  const i = M.reqs.indexOf(x), r = x.r, s = x.s;
  const P = (a, d, z = 0) => [92 + (a - d) * 0 + (a + d - 92) * 0.894, 62 - (a - d) * 0.447 - z];
  const fl = [...x.floors].reverse().map((k, n, arr) => {
    const st = x.st[k], kd = kindOf(k, st), slip = kd === 'bad' ? 22 : 0, last = n === arr.length - 1;
    const gl = n ? `<line class="guide" x1="${P(0, 0)[0]}" x2="${P(0, 0)[0]}" y1="${n === arr.length - 1 ? -90 : -60}" y2="${P(0, 0, 34)[1]}"/><line class="guide" x1="${P(92, 92)[0]}" x2="${P(92, 92)[0]}" y1="${n === arr.length - 1 ? -90 : -60}" y2="${P(92, 92, 34)[1]}"/>` : '';
    const body = kd === 'part' ? block(P, 0, 0, 92, 92, 0, 34, 'ghost') + block(P, 0, 46, 92, 46, 0, 34, 'solid') : (slip ? block(P, 0, 0, 92, 92, 0, 34, 'ghost') : '') + block(P, 0, slip, 92, 92, 0, 34, kd);
    return `<div class="fl"><svg viewBox="0 0 184 112" aria-hidden="true">${gl}<g style="--from:${(n - arr.length + 1) * -36 * -1}px">${body}</g></svg><div><b>${NAME[k]}</b> <span class="v ${kd === 'bad' ? 'bad' : kd === 'ghost' ? 'no' : ''}">${verdict(k, st)}</span>${k === 'func' ? checks(x) : ''}</div></div>`;
  }).join('');
  const warn = [];
  for (const t of r.tasks) if (t.blocked_reason) warn.push([r.status === 'hold' ? '보류 사유' : '막힘 사유', t.blocked_reason]);
  for (const t of r.tasks) if (t.stages.some((y) => y.state === 'fail')) warn.push(['제3자 기능 검증 실패', t.current_state]);
  if (s.change) warn.push(['요구사항 변경 · 변경 전 검증은 효력 없음', `‘${s.change.from}’에서 ‘${s.change.to}’로 변경`]);
  if (s.followup) warn.push([`완료 후 후속 조치 · ${s.followup.state}`, `${s.followup.text}. 담당 ${s.followup.owner}`]);
  el.innerHTML = `<div class="ptop"><button class="btn" data-go="${M.reqs[i - 1]?.r.id || ''}" ${i ? '' : 'disabled'}>이전 요구사항</button><button class="btn" data-go="${M.reqs[i + 1]?.r.id || ''}" ${i < M.reqs.length - 1 ? '' : 'disabled'}>다음 요구사항</button><button class="btn" data-close>닫기</button></div>
  <h2 id="ptitle" tabindex="-1">${esc(r.title)}</h2><p class="pst">${stateWord(x)}</p>
  ${x.mine.map((m) => `<div class="turn"><b>${m.label}</b><p>${esc(m.t.question || m.t.next_action)}${m.t.option_count ? ` (선택지 ${m.t.option_count}개)` : ''}</p><a class="btn" href="#" data-task>${m.label === '결정 대기' ? '결정하기' : '업무 열기'}</a></div>`).join('')}
  ${warn.length ? `<dl class="warn">${warn.map(([a, b]) => `<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl>` : ''}
  <h3>검증 단계</h3>${fl || '<p class="pst">검증 단계가 필요 없는 요구사항. 업무 완료로 판단한다.</p>'}
  ${s.before ? `<h3>이전과 이후</h3><dl class="ba"><div><dt>이전</dt><dd>${esc(s.before)}</dd></div><div><dt>이후</dt><dd>${esc(s.after)}</dd></div></dl>` : ''}
  <h3>업무 ${r.tasks.length}건</h3>${r.tasks.map((t) => `<div class="task"><a href="#" data-task>${esc(t.title)}</a><p>${T.STATUS[t.status]}${t.next_owner ? ` · 다음 조치 담당자 <b>${esc(who(t.next_owner))}</b>` : ` · 업무 담당자 <b>${esc(who(t.assignee))}</b>`}</p>${t.next_action ? `<p>${esc(t.next_action)}</p>` : ''}</div>`).join('')}${r.hidden_tasks ? `<p class="pst">열람 제한 업무 ${r.hidden_tasks}건</p>` : ''}
  ${s.deliverables ? `<h3>산출물 ${s.deliverables.length}건</h3>${s.deliverables.length ? `<ul class="dl">${s.deliverables.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>` : '<p class="pst">아직 없음</p>'}` : ''}
  ${s.checks ? '<p class="pst" style="margin-top:32px">예시 데이터: 종류별 확인 건수, 이전·이후, 산출물, 요구사항 변경, 후속 조치</p>' : ''}`;
  el.hidden = false; el.scrollTop = 0;
  if (animate) { el.classList.remove('in'); void el.offsetWidth; el.classList.add('in'); }
  shift(); $('#ptitle').focus({ preventScroll: true });
}
function shift() {
  const w = $('#world'); if (!w) return; const x = M.reqs.find((y) => y.r.id === openId), g = M.g;
  document.body.classList.toggle('open', !!x);
  let dx = 0;
  if (x && g.vw > 1100) { const free = g.vw - 640, c = g.P(x.at + g.w / 2, g.back + g.w / 2)[0]; if (c > free - 160) dx = free * 0.55 - c; }
  w.classList.toggle('moved', !!dx); w.style.transform = dx ? `translateX(${dx.toFixed(0)}px)` : '';
}

/* ---------- 화면 틀과 조작 ---------- */
const nav = () => { const ps = get('home', viewer).projects; $('#projects').innerHTML = ps.map((p) => `<a href="#${p.id}" ${p.id === pid ? 'aria-current="page"' : ''}>${esc(p.name)}</a>`).join(''); };
function render(enter) {
  M = model(); document.title = `${M.p.name} · Thread`; nav(); scene(enter); }
let last = null;
function route(first) {
  const [, p = 'p1', r = null] = location.hash.match(/^#(p[0-3])(?:\/(\w+))?$/) || [];
  const newP = first || p !== pid, was = openId; pid = p; openId = r;
  if (newP) { filter = 'all'; q = ''; turnAt = -1; render(true); window.scrollTo(0, 0); }
  if (openId && !M.reqs.some((x) => x.r.id === openId)) openId = null;
  apply(); panel(openId !== was);
  if (!openId && was && !newP) (last && last.isConnected ? last : $(`.name[data-r="${was}"]`))?.focus({ preventScroll: true });
}
const go = (id) => { location.hash = id ? `${pid}/${id}` : pid; };
$('#viewer').innerHTML = VIEWERS.map(([id, n]) => `<option value="${id}">${n}</option>`).join('');
$('#viewer').onchange = (e) => { viewer = e.target.value; filter = 'all'; render(true); apply(); panel(false); };
let toastT;
document.addEventListener('click', (e) => {
  const t = e.target;
  if (t.closest('[data-task]')) { e.preventDefault(); $('#toast').textContent = '업무 상세 화면은 이 시안에 넣지 않았다'; clearTimeout(toastT); toastT = setTimeout(() => { $('#toast').textContent = ''; }, 2600); return; }
  if (t.closest('[data-close]')) return go(null);
  const n = t.closest('[data-go]'); if (n) return go(n.dataset.go);
  const f = t.closest('[data-f]'); if (f) { filter = f.dataset.f; return apply(); }
  const r = t.closest('[data-r]'); if (r) { last = t.closest('button') || $(`.name[data-r="${r.dataset.r}"]`); hideTip(); go(openId === r.dataset.r ? null : r.dataset.r); }
});
document.addEventListener('input', (e) => { if (e.target.id === 'q') { q = e.target.value; apply(); } });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if (openId) go(null); else if (q) { q = ''; $('#q').value = ''; apply(); } }
  if (e.key === '/' && !/INPUT|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); $('#q')?.focus(); }
  if (e.key === 'Enter' && e.target.id === 'q') { const x = M.reqs.find(matches); if (x) { last = e.target; go(x.r.id); } }
});
/* 올려놓거나 초점이 가면 바른 글자로 전체 이름을 보여 준다 */
const tip = $('#tip'), hideTip = () => { tip.hidden = true; $$('.hot').forEach((e) => { if (e.dataset.r !== openId) e.classList.remove('hot'); }); };
function showTip(id) {
  hideTip(); const x = M.reqs.find((y) => y.r.id === id); if (!x || openId) return;
  $$(`[data-r="${id}"]`).forEach((e) => e.classList.add('hot'));
  const n = x.floors.length, ok = x.floors.filter((k) => x.st[k] === 'pass').length;
  tip.innerHTML = `<b>${esc(x.r.title)}</b>${stateWord(x)}${n ? ` · 검증 단계 ${n}개 중 ${ok}개 마침` : ''}${x.floors.filter((k) => x.st[k] !== 'pass').slice(0, 1).map((k) => `<br>다음 단계 ${NAME[k]}: ${verdict(k, x.st[k])}`).join('')}`;
  tip.hidden = false;
  const wr = $('#world').getBoundingClientRect(), g = M.g, p = g.P(x.at + g.w / 2, g.D, 0);
  const l = Math.min(wr.left + p[0] - 40, innerWidth - tip.offsetWidth - 8), t = wr.top + p[1] + 24;
  tip.style.left = Math.max(8, l) + 'px'; tip.style.top = Math.max(8, Math.min(t, innerHeight - tip.offsetHeight - 8)) + 'px';
}
document.addEventListener('pointerover', (e) => { const r = e.target.closest?.('.name,.hit'); if (r) showTip((r.dataset.r ? r : r.closest('.b')).dataset.r); else if (!document.activeElement?.matches?.('.name:focus-visible')) hideTip(); });
document.addEventListener('focusin', (e) => { if (e.target.matches('.name') && e.target.matches(':focus-visible')) showTip(e.target.dataset.r); else hideTip(); });
let rz, lastW = innerWidth; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { scene(false); shift(); }, 120); });
addEventListener('hashchange', () => route(false));
route(true);
})();
