/* Thread 화면. 서버가 있으면 /api 를, 시연본(window.THREAD_DEMO)이면 같은 core.js 를 브라우저에서 직접 쓴다. */
(function () {
  'use strict';
  const DEMO = !!window.THREAD_DEMO;
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* 저장소가 없어도 동작한다 */ } },
    getS(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
    setS(k, v) { try { sessionStorage.setItem(k, v); } catch { /* 없어도 동작한다 */ } },
  };
  const S = { viewer: store.get('thread.viewer') || 'u_me', users: [], home: null, dropNext: false, q: '', flash: null, pending: null, ui: {} };
  const demoState = DEMO ? ThreadCore.seed() : null;
  const STATUS = { todo: '시작 전', doing: '진행 중', blocked: '막힘', hold: '보류', done: '완료' };

  /* ───────── 통신 ───────── */
  class NetError extends Error {}
  class ApiError extends Error { constructor(status, body) { super(body.error || '요청을 처리하지 못했습니다.'); this.status = status; this.body = body; } }
  async function api(method, path, body, key) {
    const drop = method !== 'GET' && S.dropNext;
    if (drop) { S.dropNext = false; }
    if (DEMO) {
      await new Promise((r) => setTimeout(r, 120));
      const [p, qs] = path.split('?');
      const out = ThreadCore.handle(demoState, { method, path: p, query: Object.fromEntries(new URLSearchParams(qs || '')), userId: S.viewer, idemKey: key, body: body ? JSON.parse(JSON.stringify(body)) : null });
      if (drop) throw new NetError('dropped');
      if (out.status !== 200) throw new ApiError(out.status, out.body);
      return JSON.parse(JSON.stringify(out.body));
    }
    let res;
    try {
      const headers = { 'x-thread-user': S.viewer };
      if (body) headers['content-type'] = 'application/json';
      if (key) headers['idempotency-key'] = key;
      if (drop) headers['x-demo-drop-response'] = '1';
      res = await fetch('/api/' + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    } catch { throw new NetError('network'); }
    let data = {};
    try { data = await res.json(); } catch { /* 본문 없음 */ }
    // Thread 서버가 직접 한 답이 아니면(중간 서버의 5xx) 반영 여부를 알 수 없다. 실패로 단정하지 않는다.
    if (!res.headers.get('x-thread')) throw new NetError('gateway'); // 상태 코드와 무관하게, Thread의 답이 아니면 성공으로도 실패로도 보지 않는다
    if (!res.ok) throw new ApiError(res.status, data);
    return data;
  }
  const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : 'k' + Date.now() + Math.random().toString(16).slice(2));

  /* ───────── 표시 도우미 ───────── */
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  function abs(iso) { const d = new Date(iso); return `${d.getMonth() + 1}월 ${d.getDate()}일 ${pad(d.getHours())}:${pad(d.getMinutes())}`; }
  function rel(iso) {
    const m = Math.round((Date.now() - new Date(iso)) / 60000);
    if (m < 1) return '방금';
    if (m < 60) return `${m}분 전`;
    if (m < 60 * 24) return `${Math.round(m / 60)}시간 전`;
    return `${Math.round(m / 1440)}일 전`;
  }
  const when = (iso) => (iso ? `<time title="${esc(abs(iso))}">${rel(iso)}</time>` : '');
  const ICON = {
    todo: '<circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" stroke-width="1.8"/>',
    doing: '<circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8 2.5a5.5 5.5 0 0 1 0 11z" fill="currentColor"/>',
    blocked: '<rect x="2" y="2" width="12" height="12" rx="3" fill="currentColor"/><path d="M5.5 5.5l5 5m0-5l-5 5" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>',
    hold: '<circle cx="8" cy="8" r="6.4" fill="currentColor"/><path d="M6.2 5.3v5.4m3.6-5.4v5.4" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>',
    done: '<circle cx="8" cy="8" r="6.4" fill="currentColor"/><path d="M5 8.2l2.1 2.1L11 6.2" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    pass: '<circle cx="8" cy="8" r="6.4" fill="currentColor"/><path d="M5 8.2l2.1 2.1L11 6.2" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    fail: '<rect x="2" y="2" width="12" height="12" rx="3" fill="currentColor"/><path d="M5.5 5.5l5 5m0-5l-5 5" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>',
    none: '<circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-dasharray="2.4 2.2"/>',
    redo: '<path d="M12.6 8a4.6 4.6 0 1 1-1.5-3.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M11.4 1.8v3.2H8.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    next: '<path d="M2.5 8h9.5M8.2 4.2L12 8l-3.8 3.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    fork: '<path d="M2 8h3.2c2.3 0 2.6-4 5-4H14M5.2 8c2.3 0 2.6 4 5 4H14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    changes: '<path d="M8 4.4V8l2.4 1.6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M2.6 8a5.4 5.4 0 1 0 1.7-3.9M2.4 2.6v2.6H5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
    clock: '<circle cx="8" cy="8" r="5.6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 5v3.2l2 1.3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
    lock: '<rect x="3.4" y="7" width="9.2" height="6.4" rx="1.6" fill="currentColor"/><path d="M5.6 7V5.4a2.4 2.4 0 0 1 4.8 0V7" fill="none" stroke="currentColor" stroke-width="1.6"/>',
    unknown: '<circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="2.4 2.2"/><path d="M6.4 6.4a1.7 1.7 0 1 1 2.4 1.6c-.5.3-.8.6-.8 1.2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="8" cy="11.3" r=".9" fill="currentColor"/>',
  };
  const icon = (k) => `<svg class="ic" viewBox="0 0 16 16" aria-hidden="true">${ICON[k]}</svg>`;
  const chip = (st) => `<span class="chip st-${st}">${icon(st)}${STATUS[st]}</span>`;
  const stageChip = (s) => `<span class="chip sg-${s.state}">${icon(s.state)}${esc(s.text)}</span>`;
  const offChip = `<span class="chip sg-none">${icon('none')}요구사항 취소됨</span>`; // 취소된 요구사항의 업무: 상태 대신 보인다
  const laterChip = `<span class="chip sg-none">${icon('none')}후순위</span>`; // 후순위 요구사항의 업무: 막지는 않지만 현재 범위 밖이다
  const scopeChip = (q) => (q.cancelled ? offChip : q.later ? laterChip : '');
  const flags = (t) => t.failing.map((f) => `<span class="chip sg-fail">${icon('fail')}${esc(f)}</span>`).join('') + (t.redo || []).map((f) => `<span class="chip sg-redo">${icon('redo')}${esc(f)}</span>`).join('');
  // 이름이 같은 다른 사람이 있으면 소속을 반드시 글로 붙인다(마우스를 올려야만 보이는 곳에 두지 않는다).
  const twin = (u) => !!u && S.users.some((x) => x.id !== u.id && x.name === u.name);
  const nameT = (u) => (u ? esc(u.name) + (twin(u) ? `<small class="tw">${esc(u.team)}</small>` : '') : '');
  function who(u, opt) {
    if (!u) return '<span class="who none">정해지지 않음</span>';
    // 이름 앞의 머리글자 표시와 '나' 딱지는 두지 않는다(사용자: 불필요한 라벨·마크는 지운다). 나인 이름은 색으로만 구분하고, 낭독기에는 말로 알린다.
    const mine = u.id === S.viewer ? ' is-me' : '', me = u.id === S.viewer ? '<span class="sr"> (나)</span>' : '';
    const kind = u.kind === 'ai' ? '<span class="sr">AI </span>' : '';
    if (opt === 'mini') return `<span class="who mini${mine}" title="${esc(u.name)} · ${esc(u.team)}">${kind}<b>${esc(u.name)}</b>${twin(u) ? `<small class="tw">${esc(u.team)}</small>` : `<span class="sr">${esc(u.team)}</span>`}${me}</span>`;
    return `<span class="who${opt === 'plain' ? '' : mine}">${kind}<b>${esc(u.name)}</b><small>${esc(u.team)}</small>${opt === 'plain' ? '' : me}</span>`;
  }
  const ro = (w) => { const ch = w.charCodeAt(w.length - 1) - 0xac00; if (ch < 0 || ch > 11171) return '로'; const j = ch % 28; return j === 0 || j === 8 ? '로' : '으로'; };
  const iga = (w) => { const ch = w.charCodeAt(w.length - 1) - 0xac00; return ch >= 0 && ch <= 11171 && ch % 28 ? '이' : '가'; };
  const eun = (w) => { const ch = w.charCodeAt(w.length - 1) - 0xac00; return ch >= 0 && ch <= 11171 && ch % 28 ? '은' : '는'; };
  const eul = (w) => { const ch = w.charCodeAt(w.length - 1) - 0xac00; return ch >= 0 && ch <= 11171 && ch % 28 ? '을' : '를'; };
  const nm = (u) => (u ? `${esc(u.name)}(${esc(u.team)})` : '');
  const nameP = (u) => (u ? u.name + (twin(u) ? `(${u.team})` : '') : ''); // 글로만 쓰는 자리: 이름이 같은 사람이 있을 때만 소속을 붙인다
  // 변경 목록의 문장에서 보는 사람 자신은 어디서나 ‘나’로 적는다.
  const toMe = (text) => { const me = S.home && S.home.me; return me ? text.split(`${me.name}(${me.team}) 님에게`).join('나에게') : text; };
  const empty = (title, text) => `<div class="empty"><b>${esc(title)}</b><p>${esc(text)}</p></div>`;

  /* 실과 구슬: 구슬 하나가 요구사항 하나다. 중간 목표마다 한 구간, 완료한 구간까지는 실선, 그 뒤는 점선. 상태는 구슬 모양으로 구분한다. */
  function beadsOf(prog, detail) {
    const dm = detail && detail.milestones ? new Map(detail.milestones.map((m) => [m.id, m])) : null;
    return prog.milestones.map((m) => {
      const d = dm && dm.get(m.id);
      return { m, beads: d ? d.requirements.map((r) => ({ st: r.status, title: r.title, id: r.id })) : Array.from({ length: m.total }, (_, k) => ({ st: k < m.done ? 'done' : 'todo' })) };
    });
  }
  function track(prog, detail) {
    const segs = beadsOf(prog, detail);
    const all = segs.flatMap((s) => s.beads), cnt = (k) => all.filter((b) => b.st === k).length;
    const label = `요구사항 ${prog.total}개 중 ${prog.done}개 완료` + ['doing', 'blocked', 'hold', 'todo'].map((k) => (cnt(k) ? `, ${STATUS[k]} ${cnt(k)}개` : '')).join('');
    let i = 0;
    return `<span class="track" role="img" aria-label="${esc(label)}">${segs.map((s) => `<span class="seg ms-${s.m.state}" style="--n:${Math.max(1, s.beads.length)}">${s.beads.map((b) => `<i class="bd bd-${b.st}" style="--i:${i++}">${icon(b.st)}</i>`).join('')}</span>`).join('')}<i class="goal" aria-hidden="true"></i></span>`;
  }

  /* ───────── 저장 흐름: 한 번 만든 요청 키를 재시도에도 그대로 쓴다 ───────── */
  const PENDING = { type: 'err', title: '저장 응답을 받지 못했습니다', lines: ['반영 여부가 확인되지 않았습니다. 재시도해도 중복 저장되지 않습니다.', '확인 전까지 입력이 잠깁니다.'], retry: true };
  const KEPT = '입력한 내용은 그대로 있습니다.';
  // 다시 그리면서 고른 종류·인계·대상이 바뀌었으면 모두 그대로라고 말하지 않는다. 무엇이 바뀌었는지는 양식이 그 자리에서 말한다.
  const dropped = () => !!(S.ui.kindLost || S.ui.lost || S.ui.toLost);
  const keptLine = () => (!S.ui.rec ? '' : dropped() ? '바뀐 선택은 양식에 표시했습니다.' : KEPT);
  async function save(op) {
    if (S.saving) { S.flash = { type: 'busy', title: '앞의 저장이 아직 끝나지 않았습니다', lines: ['이 저장은 보내지 않았습니다. 앞의 저장이 끝난 뒤 다시 눌러 주세요.'] }; paintFlash(); return; }
    const sig = JSON.stringify([op.method, op.path, op.body]), from = location.hash;
    if (S.pending && S.pending.sig !== sig) { // 앞선 저장이 풀리기 전에는 다른 저장을 보내지 않는다.
      S.flash = Object.assign({}, PENDING, { lines: ['이전 저장의 반영 여부가 확인되지 않았습니다. 먼저 재시도하거나 반영 여부 확인해 주세요.'] });
      paintFlash(); return;
    }
    // 응답을 못 받은 같은 저장은 어느 버튼으로 다시 보내든 같은 요청 키를 쓴다.
    if (S.pending && !S.pending.op) { await resolvePending(); paintFlash(); return; }
    if (S.ui.rec) keepRec();
    const pend = S.pending || { op, key: newKey(), sig };
    if (!S.pending) markPend(op);
    S.pending = null; S.saving = true; lockForms(true);
    S.flash = { type: 'busy', title: '저장하는 중입니다' };
    paintFlash();
    store.setS('thread.pending', pend.key); // 보내는 순간부터 기억한다. 저장 중에 새로 고쳐도 반영 여부를 물을 수 있다.
    try {
      const out = await api(pend.op.method, pend.op.path, pend.op.body, pend.key);
      S.saving = false; store.setS('thread.pending', '');
      clearPendDraft(); // 저장된 것은 더 보관하지 않는다. 다른 화면에 가 있어도 지운다.
      const ch = out.saved && out.saved.changes;
      const myRec = out.replayed && out.task && out.saved && out.saved.record_id ? out.task.records.find((r) => r.id === out.saved.record_id) : null;
      if (myRec && myRec.void) { // 끊겼던 저장은 반영됐지만 그 사이 효력을 잃었다
        S.flash = { type: 'err', title: '이전 저장은 반영되었지만, 그 뒤 효력을 잃었습니다', lines: ['그 사이 구현이 다시 보고되었거나 담당자가 바뀌었습니다. 아래의 현재 상태를 확인하고 다시 검증해 주세요.'] };
        settle(); await render(); window.scrollTo(0, 0); return;
      }
      store.setS('thread.pending', '');
      if (out.replayed && out.changed_since) { // 끊겼던 저장은 반영됐지만 그 뒤 다른 변경이 있었다. 당시 결과를 지금 상태처럼 보여 주지 않는다.
        S.flash = { type: 'err', title: '이전 저장은 반영되었지만, 그 뒤 업무가 다시 변경되었습니다', lines: [ch && ch.length ? `당시 결과: ${ch.map((c) => `${c.label} ${c.to}`).join(', ')}` : out.saved && out.saved.summary ? `당시 결과: ${out.saved.summary}` : null, '두 번 저장되지 않았습니다. 아래의 현재 상태를 확인해 주세요.'].filter(Boolean) };
        if (location.hash !== from) { lockForms(false); paintFlash(); return; }
        settle(); await render(); window.scrollTo(0, 0); return;
      }
      S.flash = {
        type: 'ok', title: '반영되었습니다', changes: ch,
        lines: [ch && ch.length ? null : out.saved && out.saved.summary, ch && ch.length && out.saved && out.saved.notice ? out.saved.notice : null, out.replayed ? '끊겼던 저장이 이미 반영되어 있었습니다. 두 번 저장되지 않았습니다.' : null].filter(Boolean),
      };
      if (location.hash !== from) { // 저장하는 사이 다른 화면으로 옮겼다. 그 화면에서 쓰던 내용은 건드리지 않는다.
        S.flash = { type: 'ok', title: '이전 저장이 반영되었습니다', lines: ['이 화면에서 누른 저장이 있었다면 보내지 않았습니다. 다시 눌러 주세요.'] };
        lockForms(false); paintFlash(); return;
      }
      // 기록을 쓰던 중에 업무를 수정해 저장했으면, 쓰던 글은 돌려준다. 종류·인계·대상은 바뀐 업무 상태에 맞춰 새로 잡는다.
      const rk = S.ui.recKeep || (S.lastPart !== 'rec' && S.ui.rec ? S.ui : null); // 수정·결정·완료 처리를 저장해도 쓰던 기록은 돌려준다
      const back = rk && rk.rec ? pickRec(rk) : null;
      S.ui = back ? Object.assign(back, { rec: true, recBack: 'edit' }) : {};
      await render();
      if (S.ui.rec && S.flash && S.flash.lines) { S.flash.lines.push(dropped() ? '작성하던 기록의 바뀐 선택은 양식에 표시했습니다.' : '작성하던 기록은 그대로 있습니다.'); paintFlash(); }
      // 방금 내가 저장한 변경은 충돌로 보지 않는다. 단, 기록을 쓰기 시작한 뒤 이 저장 전에 남이 바꾼 것이 있으면 본 것으로 치지 않는다. 완료 조건·구현 기준도 글을 쓰기 시작한 때의 것을 유지한다.
      if (S.ui.rec && out.task && S.ui.rev === (pend.op.body || {}).rev) S.ui.rev = out.task.rev;
      window.scrollTo(0, 0);
    } catch (e) {
      S.saving = false;
      if (e instanceof NetError) { S.pending = pend; store.setS('thread.pending', pend.key); S.flash = PENDING; paintFlash(); return; } // 입력 칸은 잠근 채로 둔다.
      store.setS('thread.pending', '');
      const latest = e.status === 409 && e.body.task, here = location.hash === from;
      const since = (e.body.changes_since || {}).lines || []; // 보던 화면 뒤에 누가 무엇을 바꿨는지
      delete S.ui.recBack; // 다시 연 양식이라는 안내는 거절 알림과 겹쳐 두지 않는다
      const say = (title, lines) => { S.flash = { type: 'err', title, lines: lines.filter(Boolean) }; };
      if (!here) { // 저장하는 사이 다른 화면으로 옮겼다. 쓰던 글은 그 업무에 보관되어 있다.
        say('이전 저장은 반영되지 않았습니다', [e.message, '쓰던 내용은 그 업무에 보관되어 있습니다.']); lockForms(false); paintFlash(); return;
      }
      if (e.body.task && e.body.task.cancelled) { // 그 사이 요구사항이 취소됐다. 까닭과 보관 여부는 다시 그린 화면이 그 자리에서 말한다.
        say('저장하지 못했습니다', ['그 사이 상위 요구사항이 취소되었습니다.']);
        await render(); window.scrollTo(0, 0); return;
      }
      if (latest && S.ui.mode && S.ui.base) {
        // 그 사이 다른 사람이 바꿨다. 내가 손대지 않은 항목은 최신 값을 따르고, 내가 고친 항목만 다시 비교한다. 남이 바꾼 항목은 어느 쪽이든 표에 보인다.
        const m = overlay(S.ui, latest);
        Object.assign(S.ui, { draft: m.draft, theirs: m.theirs, others: m.others, base: latest, mode: 'confirm' });
        say('다른 사람이 먼저 이 업무를 바꿨습니다', since.concat('저장되지 않았습니다. 최신 내용과 다시 비교한 아래 표를 확인한 뒤 저장해 주세요.'));
      } else if (latest && S.ui.rec && S.lastPart === 'rec') {
        const cvChanged = S.ui.cv !== latest.criteria_version, implChanged = (S.ui.seenImpl || null) !== latest.latest_impl;
        S.ui.cv = latest.criteria_version; S.ui.rev = latest.rev; S.ui.seenImpl = latest.latest_impl;
        await render();
        say(cvChanged ? (latest.criteria_cause === 'requirement' ? '상위 요구사항이 바뀌었습니다' : '완료 조건이 바뀌었습니다') : implChanged ? '구현이 다시 보고되었습니다' : '다른 사람이 먼저 이 업무를 변경했습니다',
          since.concat(e.body.undo, `저장되지 않았습니다. 확인한 뒤 다시 저장해 주세요. ${keptLine()}`, e.body.also));
        paintFlash(); showRec(); return;
      } else if (latest) { // 결정: 고른 안은 결정이 아직 열려 있는 한 그대로 둔다
        const open = latest.decision && !latest.decision.chosen;
        if (!open) S.ui.option = null;
        say('저장하지 못했습니다', open && since.length ? since.concat(`확인한 뒤 다시 ${S.ui.option ? '확정해 주세요. 선택한 안은 그대로 있습니다.' : '저장해 주세요.'}`) : since.concat(e.message));
      } else if (S.ui.rec && S.lastPart === 'rec' && S.task) {
        // 규칙에 걸려 거절됐다. 그 사이 담당자나 상태가 바뀐 탓일 수 있으니 화면을 최신으로 바꾸고, 쓰던 글은 그대로 둔다.
        const had = !!S.ui.kindLost, hadLost = !!S.ui.lost;
        await render();
        // 종류나 인계를 바꿔야 했던 까닭은 양식이 말하므로 여기서 되풀이하지 않는다.
        say('저장하지 못했습니다', [(!had && S.ui.kindLost) || (!hadLost && S.ui.lost) ? '' : e.message].concat(since, since.length ? keptLine() : ''));
        paintFlash();
        if (S.ui.rec && S.task) S.ui.rev = S.task.rev; // 무엇이 바뀌었는지 보여 줬으니 다음 저장은 그 기준으로 보낸다. 완료 조건·구현 기준은 그대로 둔다.
        if (since.length) showRec();
        return;
      } else {
        say('저장하지 못했습니다', [e.message]);
        if (e.status !== 409) { lockForms(false); paintFlash(); return; }
      }
      await render();
    }
  }
  // 거절된 뒤에는 쓰던 양식의 첫머리(바뀐 선택)와 알림이 함께 보이게 한다. 알림은 위에 붙어 있다.
  function showRec() {
    const f = document.getElementById('rec-form'), fl = document.getElementById('flash'); if (!f) return;
    window.scrollTo(0, 0);
    const top = f.getBoundingClientRect().top - 48, h = fl ? fl.offsetHeight : 0;
    if (f.getBoundingClientRect().top + 160 > window.innerHeight) window.scrollTo(0, Math.max(0, top - h));
  }
  // 고치던 내용(ui.base를 보고 쓴 ui.draft)을 최신 업무 위에 다시 얹는다. theirs: 내가 고친 것과 겹친 항목, others: 남이 바꿨고 나는 손대지 않은 항목.
  function overlay(ui, latest) {
    const was = ui.base.shaped || shape(ui.base), now = shape(latest), eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const draft = Object.assign({}, ui.draft), theirs = Object.assign({}, ui.theirs), others = Object.assign({}, ui.others);
    Object.keys(was).forEach((k) => {
      const mine = !eq(draft[k], was[k]), moved = !eq(was[k], now[k]);
      if (!mine) draft[k] = now[k];
      if (moved) { if (mine) { theirs[k] = true; delete others[k]; } else others[k] = true; }
    });
    return { draft, theirs, others };
  }
  // 응답을 못 받은 저장이 실제로 반영됐는지 서버에 묻는다.
  async function resolvePending() {
    try {
      const r = await api('POST', 'saves/' + S.pending.key + '/cancel');
      S.pending = null; store.setS('thread.pending', '');
      if (r.applied) clearPendDraft(); else store.setS('thread.pendingDraft', '');
      S.flash = r.applied && r.voided ? { type: 'err', title: '이전 저장은 반영되었지만, 그 뒤 효력을 잃었습니다', lines: ['그 사이 구현이 다시 보고되었거나 담당자가 바뀌었습니다. 아래의 현재 상태를 확인하고 다시 검증해 주세요.'] }
        : r.applied && r.changed_since ? { type: 'err', title: '이전 저장은 반영되었지만, 그 뒤 업무가 다시 변경되었습니다', lines: [r.summary ? `당시 결과: ${r.summary}` : null, '현재 상태를 확인해 주세요.'].filter(Boolean) }
        : r.applied ? { type: 'ok', title: '이전 저장은 반영되어 있습니다', lines: [r.summary || '다시 저장할 필요가 없습니다.'] }
        : { type: 'err', title: '이전 저장은 반영되지 않았습니다', lines: ['입력하던 내용이 화면에 남아 있지 않으면 다시 작성해 저장해 주세요.'] };
      return r.applied;
    } catch { S.flash = Object.assign({}, PENDING, { lines: ['아직 서버에 연결되지 않습니다. 잠시 뒤 다시 확인해 주세요.'] }); return null; }
  }
  function lockForms(on) {
    document.querySelectorAll('#rec-form, #edit-form, .confirm, .decision').forEach((f) =>
      f.querySelectorAll('button, input, select, textarea').forEach((el) => { el.disabled = on; }));
  }
  function paintFlash() {
    const el = document.getElementById('flash');
    if (!el) return;
    const f = S.flash;
    el.className = f && f.type !== 'ok' ? 'stick' : '';
    if (!f) { el.innerHTML = ''; return; }
    const li = (c) => `<li><span>${esc(c.label)}</span> ${esc(c.to)}</li>`;
    el.innerHTML = `<div class="flash ${f.type}" role="${f.type === 'err' ? 'alert' : 'status'}">
      ${icon(f.type === 'ok' ? 'done' : f.type === 'err' ? 'fail' : 'changes').replace('class="ic"', 'class="ic fl-ic"')}<div class="fl-main"><b>${esc(f.title)}</b>${(f.lines || []).map((l) => `<p>${esc(l)}</p>`).join('')}
      ${f.changes && f.changes.length ? `<ul>${f.changes.slice(0, 5).map(li).join('')}</ul>${f.changes.length > 5 ? `<details class="more"><summary>외 ${f.changes.length - 5}건</summary><ul>${f.changes.slice(5).map(li).join('')}</ul></details>` : ''}` : ''}
</div>
      <div class="fl-act">${f.retry ? '<button class="btn primary" data-act="retry">재시도</button><button class="btn ghost" data-act="check">반영 여부 확인</button>' : f.type !== 'busy' ? '<button class="btn ghost" data-act="flash-close">닫기</button>' : ''}</div></div>`;
    if (S.pending || S.saving) lockForms(true);
  }

  /* ───────── 화면: 홈 ───────── */
  // 뒤 단계(실사용자 검증·운영 배포)를 요청받았으면 그 단계 이름으로 적는다.
  const laterStage = (t) => (t.handoff_kind === 'review' && t.review_stage && t.review_stage !== 'func' ? (t.stages.find((x) => x.key === t.review_stage) || {}).label : '');
  const HAND = (t) => ({ review: laterStage(t) ? `${laterStage(t)} 요청` : t.track === 'check' ? '검수 요청' : '검증 요청', result: '결과 회신', work: '인계', reopen: '완료 해제', void: '재검증 필요 알림', fail: '실패 회신', criteria: '기준 변경 알림', decision: '결정 요청' }[t.handoff_kind]);
  // 사유 한 줄. 막힘 사유·보류 사유는 어디서나 이름표를 달고 나온다.
  const reasonLine = (t) => (t.blocked_reason ? `<span class="reason-line ${t.status === 'hold' ? 'hold' : ''}"><small>${t.status === 'hold' ? '보류 사유' : '막힘 사유'}</small><span>${esc(t.blocked_reason)}</span></span>` : '');
  // 다음 조치 한 줄. 이름표 대신 화살표 모양과 자리로 구분하고, 낭독기에는 이름을 읽어 준다.
  const nextLine = (t, withWho) => `<span class="next-line ${t.next_owner && t.next_owner.id === S.viewer ? 'mine' : ''}">${icon('next')}<span class="sr">다음 조치</span><span class="clip" title="${esc(t.next_action)}">${esc(t.next_action)}</span>${withWho ? who(t.next_owner, 'mini') : ''}</span>`;
  // 인계받은 업무 한 건: 상태, 제목, (막힘 사유), 다음 조치 한 줄. 누가 언제 보냈는지는 눌러서 본다.
  function homeItem(t, i, all) {
    const dup = all && all.some((x) => x.id !== t.id && x.requirement && t.requirement && x.requirement.id === t.requirement.id);
    const from = t.handoff_from && t.handoff_from.id !== S.viewer ? `${nameT(t.handoff_from)} ${HAND(t) || ''}` : '';
    const by = t.handoff_from ? `${t.handoff_from.name}(${t.handoff_from.team}) ${HAND(t)} · ${abs(t.handed_at)}` : `최종 변경 ${abs(t.updated_at)}`;
    return `<li><a class="hand" href="#task-${t.id}">
      <span class="hand-st">${['blocked', 'hold'].includes(t.status) ? chip(t.status) : ''}</span>
      <span class="hand-body"><b class="hand-title" title="업무: ${esc(t.title)}">${esc(t.requirement && t.requirement.title ? t.requirement.title : t.title)}</b>${dup ? `<span class="hand-task"><small>업무</small>${esc(t.title)}</span>` : ''}${reasonLine(t)}
        ${t.failing.length || (t.redo || []).length ? `<span class="flag-line">${flags(t)}</span>` : ''}${nextLine(t)}</span>
      <span class="hand-meta" title="${esc(by)}"><span class="crumb">${esc(t.project.name)}${(() => { const st = stageOf(t); return st && st.n ? ` <b class="dec-stage">중간 목표 ${st.n}</b>` : ''; })()}</span>${from ? `<span class="hand-from">${from}</span>` : ''}${when(t.handoff_from ? t.handed_at : t.updated_at)}</span></a></li>`;
  }
  // 결정 대기 한 건: 질문이 제목이다. 인계받은 업무와 모양이 다르다(갈림 표시, 결정 단추).
  // 이 업무가 프로젝트의 몇 번째 중간 목표(단계)에 속하는지. 홈 자료의 진척에서 찾는다.
  function stageOf(t) {
    if (!t.milestone) return null;
    const p = ((S.home && S.home.projects) || []).find((x) => x.id === t.project.id);
    const ms = p ? p.progress.milestones : [], i = ms.findIndex((m) => m.id === t.milestone.id);
    return i < 0 ? { n: 0, title: t.milestone.title, current: false } : { n: i + 1, title: t.milestone.title, current: ms[i].state === 'current' };
  }
  function decideItem(t) {
    return `<li><a class="decide" href="#task-${t.id}-decide" title="${esc(`${t.requested_by.name}(${t.requested_by.team}) 요청 · ${abs(t.requested_at)}`)}">
      <span class="dec-ic">${icon('fork')}</span>
      <span class="dec-body"><b>${esc(t.question)}</b><span class="dec-meta"><span class="crumb">${esc(t.project.name)}</span>${(() => { const st = stageOf(t); return st && st.n ? `<span class="dec-stage">중간 목표 ${st.n}</span>` : ''; })()}${t.requirement && t.requirement.title ? `<span class="clip"><small>요구사항</small> ${esc(t.requirement.title)}</span>` : ''}${when(t.requested_at)}</span></span>
      <span class="go">결정</span></a></li>`;
  }
  function viewHome(h) {
    const n = h.decisions.length + h.handoffs.length, sc = h.since;
    // 변경 목록도 요구사항이 단위다: 요구사항 한 줄(프로젝트 · 가장 눈여겨볼 변경 · 그 밖 몇 건), 펼치면 그 요구사항의 변경들. 묶음과 대표 변경은 core가 계산한다.
    const change = (c) => `<li><a href="${c.task_id ? '#task-' + c.task_id : `#project-${c.project.id}-${c.requirement.id}`}"><b>${esc(toMe(c.text))}</b><span class="clip" title="${esc(c.task_title || (c.requirement && c.requirement.title) || '')}">${esc(c.task_title || (c.requirement && c.requirement.title) || '')}</span></a><small>${nm(c.actor)} · ${when(c.at)}</small></li>`;
    // 현재 범위 밖의 변경은 그 사실을 앞에 적는다.
    const scopeWord = (g) => (g.requirement.cancelled ? (/취소/.test(g.headline) ? '' : '취소됨 · ') : g.requirement.later ? (/후순위/.test(g.headline) ? '' : '후순위 · ') : '');
    const group = (g) => `<li><details class="chg lv-${g.level}"><summary><b class="clip" title="${esc(g.requirement.title)}">${esc(g.requirement.title)}</b>${when(g.at)}
        <span class="chg-sub clip"><span class="chg-proj">${esc(g.project.name)}</span><em>${scopeWord(g)}${esc(g.headline)}</em>${g.count > 1 ? ` <small>외 ${g.count - 1}건</small>` : ''}</span></summary>
        <ul class="feed">${g.changes.map(change).join('')}</ul></details></li>`;
    // 같은 프로젝트에서 같은 변화가 여러 요구사항에 일어났으면 한 줄로 합친다("요구사항 7개 · 제3자 기능 검증 통과"). 펼치면 요구사항별로 나온다.
    const others = []; sc.requirements.filter((g) => g.level === 'other').forEach((g) => { const k = g.project.id + '|' + scopeWord(g) + g.headline; let m = others.find((x) => x.k === k); if (!m) { m = { k, project: g.project, headline: scopeWord(g) + g.headline, at: g.at, items: [] }; others.push(m); } m.items.push(g); });
    const merged = (m) => (m.items.length === 1 ? group(m.items[0]) : `<li><details class="chg chg-many"><summary><b class="clip">${esc(m.project.name)} <span class="chg-n">요구사항 ${m.items.length}개</span></b>${when(m.at)}
        <span class="chg-sub clip"><em>${esc(m.headline)}</em></span></summary><ul class="chgs sub">${m.items.map(group).join('')}</ul></details></li>`);
    const sect = (label, cls, rows) => (rows.length ? `<h3 class="chg-h chg-h-${cls}">${label} <span class="num">${rows.length}</span></h3><ul class="chgs">${rows.join('')}</ul>` : '');
    const sinceName = sc.at ? '미확인 변경' : '최근 변경';
    const since = `<details class="pop since" id="since"><summary>${icon('changes')}${sinceName} <span class="num">요구사항 ${sc.req_total}개</span>${sc.req_me ? `<span class="since-me">내 처리 대상 ${sc.req_me}개</span>` : ''}</summary>
      <div class="pop-body" role="group" aria-label="${sinceName}">
      ${sc.total ? `<div class="pop-act top"><button class="btn sm" data-act="seen">확인 처리</button></div>
        ${sect('내 처리 대상', 'me', sc.requirements.filter((g) => g.level === 'me').map(group))}${sect('이상', 'issue', sc.requirements.filter((g) => g.level === 'issue').map(group))}${sect('기타 진행', 'other', others.map(merged))}`
        : `<p class="muted small">${sc.at ? esc(abs(sc.at)) + ' 이후 변경이 없습니다.' : '변경이 없습니다.'}</p>`}</div></details>`;
    const myCount = (pid) => h.decisions.concat(h.handoffs).filter((t) => t.project.id === pid).length;
    const proj = h.projects.map((p) => {
      const ms = p.progress.milestones, ci = ms.findIndex((m) => m.state === 'current'), mc = myCount(p.id);
      return `<li><a class="proj" href="#project-${p.id}">
        <span class="proj-top"><b>${esc(p.name)}</b>${p.progress.state === 'none' ? '' : `<span class="count"><b>${p.progress.done}</b>/${p.progress.total} 완료</span>`}</span>
        <span class="stagebar" role="img" aria-label="${esc(ms.map((m, i) => `중간 목표 ${i + 1} ${m.title}: ${m.total}개 중 ${m.done}개 완료`).join(', '))}">${ms.map((m) => `<i class="sb ms-${m.state}" style="--n:${Math.max(1, m.total)};--f:${m.total ? Math.round((m.done / m.total) * 100) : 0}%"></i>`).join('')}</span>
        <span class="proj-now">${ci >= 0 ? `<span class="now-name"><b>중간 목표 ${ci + 1}</b><small>/${ms.length}</small>${esc(ms[ci].title)}</span>` : `<span class="now-name off">${{ none: '현재 범위의 요구사항 없음', done: '요구사항 모두 완료' }[p.progress.state] || '진행 중인 중간 목표 없음'}</span>`}
          <span class="proj-flags">${p.blocked ? `<span class="pf bad">막힘 요구사항 ${p.blocked}개</span>` : ''}${mc ? `<span class="pf mine">처리할 업무 ${mc}건</span>` : ''}</span></span></a></li>`;
    }).join('');
    const decSec = `<section class="dec-sec" aria-labelledby="h-dec"><h2 id="h-dec">결정 대기 <span class="num">${h.decisions.length}</span></h2>
            <ul class="decides">${h.decisions.map(decideItem).join('')}</ul></section>`;
    const handSec = `<section aria-labelledby="h-hand"><h2 id="h-hand">인계받은 업무 <span class="num">${h.handoffs.length}</span></h2>
            ${h.handoffs.length ? `<ul class="hands">${h.handoffs.map(homeItem).join('')}</ul>` : '<p class="none-line">인계받은 업무가 없습니다.</p>'}</section>`;
    return `
      <header class="page-head row"><h1>${n ? `처리할 업무 <span class="h-num">${n}건</span>` : '처리할 업무가 없습니다'}</h1>${since}</header>
      <div class="home-grid ${n ? '' : 'solo'}">
        <div class="col" ${n ? '' : 'hidden'}>
          ${h.decisions.length ? decSec : ''}${n ? handSec : ''}
        </div>
        <aside class="col"><section aria-labelledby="h-proj"><header class="row"><h2 id="h-proj">내 프로젝트</h2></header>
          ${proj ? `<ul class="projs">${proj}</ul>` : empty('참여 중인 프로젝트가 없습니다', '구성원으로 추가되면 여기에 보입니다.')}</section></aside>
      </div>`;
  }

  /* ───────── 화면: 프로젝트 ───────── */
  // 상태 표시: 막힘·보류는 낱말까지, 나머지는 구슬 모양만(위의 상태 단추 줄이 범례다).
  const stMark = (st) => (['blocked', 'hold'].includes(st) ? chip(st) : `<span class="st st-${st}" title="${STATUS[st]}">${icon(st)}<span class="sr">${STATUS[st]}</span></span>`);
  // 요구사항 한 줄에서 "됐다고 한 것"과 "확인된 것"을 가른다: 구현 · 제3자 · 실사용자 · 배포 네 칸.
  const SG_NAME = { impl: '구현', func: '제3자 검증', field: '실사용자 검증', deploy: '운영 배포' };
  const SG_WORD = { pass: '통과', fail: '실패', redo: '재검증 필요', part: '일부 통과', none: '미실시', na: '해당 없음' };
  function stageDots(r) {
    if (!r.stages || r.stages.every((x) => x.state === 'na')) return ''; // 연결된 업무가 없으면 점도 없다
    return `<span class="rs" role="img" aria-label="${esc(r.stages.map((x) => `${SG_NAME[x.key]} ${SG_WORD[x.state]}`).join(', '))}">${r.stages.map((x) => `<i class="rs-d rs-${x.state}" title="${SG_NAME[x.key]}: ${SG_WORD[x.state]}"></i>`).join('')}</span>`;
  }
  const uniq = (a) => a.filter((x, i) => a.indexOf(x) === i);
  // 접힌 중간 목표에서도 숨기지 않는 요구사항: 막힘·보류, 실패·재검증 필요, 사유가 있는 업무, 내가 다음 조치 담당자인 업무.
  const needsEye = (r) => ['blocked', 'hold'].includes(r.status) || r.tasks.some((t) => t.failing.length || (t.redo || []).length || (t.status !== 'done' && (t.blocked_reason || (t.next_owner && t.next_owner.id === S.viewer))));
  // 요구사항 한 줄: 상태 · 제목 · (실패·재검증) · 단계 점 · 다음에 움직일 사람. 업무와 다음 조치는 눌러서 본다. 막힘·보류 사유와 열람 제한 건수는 늘 보인다.
  function reqRow(r, focus, later) {
    const n = r.tasks.length, open = n > 0 && (focus === r.id || !!(S.ui.reqs && S.ui.reqs[r.id]));
    const live = r.tasks.filter((t) => t.status !== 'done');
    const owners = [];
    live.forEach((t) => { if (t.next_owner && !owners.some((u) => u.id === t.next_owner.id)) owners.push(t.next_owner); });
    owners.sort((a, b) => (b.id === S.viewer) - (a.id === S.viewer));
    const whoCell = !live.length ? '' : owners.length ? owners.slice(0, 2).map((u) => who(u, 'mini')).join('') + (owners.length > 2 ? `<span class="more-n">외 ${owners.length - 2}명</span>` : '') : who(null);
    const fl = uniq(r.tasks.flatMap((t) => t.failing)).map((f) => `<span class="chip sg-fail">${icon('fail')}${esc(f)}</span>`).join('') + uniq(r.tasks.flatMap((t) => t.redo || [])).map((f) => `<span class="chip sg-redo">${icon('redo')}${esc(f)}</span>`).join('');
    const reasons = live.filter((t) => t.blocked_reason).filter((t, i, a) => a.findIndex((x) => x.blocked_reason === t.blocked_reason && x.status === t.status) === i);
    const single = n === 1 && r.tasks[0].title.replace(/\s/g, '') === r.title.replace(/\s/g, '');
    const same = n > 0 && r.tasks.every((t) => t.status === r.status); // 요구사항과 상태가 같으면 업무 줄에서는 되풀이하지 않는다
    const tasks = r.tasks.map((t) => `
      <li class="trow ${t.status === 'done' ? 'is-done' : ''}"><div class="t-what"><span class="t-st">${chip(t.status)}</span><span class="t-ttl"><a href="#task-${t.id}">${single ? `<span class="sr">${esc(t.title)} </span>업무 열기` : esc(t.title)}</a>${n > 1 ? flags(t) : ''}</span></div>${t.status === 'done' ? '' : `<div class="t-next">${nextLine(t, true)}</div>${reasons.length > 1 && t.blocked_reason ? `<p class="t-reason">${reasonLine(t)}</p>` : ''}`}</li>`).join('');
    return `<li class="req ${r.status === 'done' ? 'is-done' : ''} ${focus === r.id ? 'focus' : ''} ${needsEye(r) ? '' : 'calm'} ${n > 1 ? 'multi' : ''} ${open ? 'open' : ''}" id="req-${r.id}" data-status="${r.status}">
      <div class="req-line">${later ? `<span class="st st-none" title="후순위">${icon('none')}<span class="sr">후순위</span></span>` : stMark(r.status)}
        <div class="req-ttl"><h4>${n ? `<button class="req-tog" data-act="req" data-v="${r.id}" aria-expanded="${open}" aria-controls="reqm-${r.id}">${esc(r.title)}<span class="sr">, 업무 ${n}건</span></button>` : esc(r.title)}</h4>${fl}</div>
        ${stageDots(r)}<span class="req-who">${whoCell}</span>
        <span class="req-n" aria-hidden="true">${n ? `업무 ${n}건` : r.hidden_tasks || r.note ? '' : '연결된 업무 없음'}</span></div>
      ${reasons.map((t) => `<p class="t-reason">${reasonLine(t)}</p>`).join('')}
      ${r.note ? `<p class="req-note">${esc(r.note)}</p>` : ''}
      ${r.hidden_tasks ? `<p class="req-note lock">${icon('lock')}열람 제한 업무 ${r.hidden_tasks}건</p>` : ''}
      ${n ? `<ul class="tasks" id="reqm-${r.id}" ${open ? '' : 'hidden'}><li class="tasks-h" aria-hidden="true"><span>이 요구사항의 업무 ${n}건</span><span>다음 조치 · 담당자</span></li>${tasks}</ul>` : `${!r.hidden_tasks && !r.note ? '<span class="sr">연결된 업무 없음</span>' : ''}`}</li>`;
  }
  // 취소된 요구사항 한 줄: 제목과 누가 언제 왜 취소했는지. 업무는 읽을 수만 있으므로 다음 조치와 담당자는 적지 않는다.
  function cancelledRow(r, focus) {
    const n = r.tasks.length, open = n > 0 && (focus === r.id || !!(S.ui.reqs && S.ui.reqs[r.id]));
    return `<li class="req calm ${focus === r.id ? 'focus' : ''} ${open ? 'open' : ''}" id="req-${r.id}">
      <div class="req-line"><span class="st st-none" title="취소됨">${icon('none')}<span class="sr">취소됨</span></span>
        <div class="req-ttl"><h4>${n ? `<button class="req-tog" data-act="req" data-v="${r.id}" aria-expanded="${open}" aria-controls="reqm-${r.id}">${esc(r.title)}<span class="sr">, 업무 ${n}건</span></button>` : esc(r.title)}</h4></div>
        <span class="req-who"></span><span class="req-n" aria-hidden="true">${n ? `업무 ${n}건` : ''}</span></div>
      <p class="req-note"><span>${esc(r.cancelled.reason)} <span class="muted">— ${nm(r.cancelled.by)} 취소 · ${when(r.cancelled.at)}</span></span></p>
      ${r.hidden_tasks ? `<p class="req-note lock">${icon('lock')}열람 제한 업무 ${r.hidden_tasks}건</p>` : ''}
      ${n ? `<ul class="tasks" id="reqm-${r.id}" ${open ? '' : 'hidden'}>${r.tasks.map((t) => `<li class="trow"><div class="t-what"><span class="t-ttl"><a href="#task-${t.id}">${esc(t.title)}</a></span></div></li>`).join('')}</ul>` : ''}</li>`;
  }
  function viewProject(p, focus) {
    const all = p.milestones.flatMap((m) => m.requirements);
    const none = !all.length; // 현재 범위에 요구사항이 없으면 진척 지도·상태별 조회·범례도 뜻이 없으므로 두지 않는다
    const f = none ? 'all' : S.ui.filter || 'all';
    const counts = Object.keys(STATUS).map((k) => [k, all.filter((r) => r.status === k).length]);
    const show = (r) => f === 'all' || r.status === f;
    const pm = new Map(p.progress.milestones.map((m) => [m.id, m]));
    const stateOf = (m) => (pm.get(m.id) || {}).state || 'upcoming';
    let bi = 0;
    const bk = !none && S.ui.brk && (S.ui.brk === 'all' || p.milestones.some((m) => m.id === S.ui.brk)) ? S.ui.brk : null; // 진척 내역을 펼친 범위: 전체 또는 중간 목표 하나
    const mapOpen = `<section class="panel map-panel" aria-label="진척">`;
    const map0 = `
        <div class="map-ends"><span><small>시작</small>${esc(p.start)}</span><span><small>최종 목표</small>${esc(p.finish)}</span></div>
        <ol class="rings">${p.milestones.map((m, i) => {
          const tt = m.requirements.length, d = m.requirements.filter((r) => r.status === 'done').length, st = stateOf(m);
          return `<li class="ring ms-${st}"><button class="ring-b" data-act="brk" data-v="${m.id}" aria-expanded="${bk === m.id}" aria-controls="brk" aria-label="중간 목표 ${i + 1}${st === 'current' ? ' (현재 위치)' : ''} ${esc(m.title)}, 요구사항 ${tt}개 중 ${d}개 완료. 진척 내역 보기"><span class="seg ms-${st}" aria-hidden="true">${m.requirements.map((r) => `<i class="bd bd-${r.status}">${icon(r.status)}</i>`).join('')}</span>
            <span class="ring-t"><span class="ring-step">중간 목표 ${i + 1}</span><b>${esc(m.title)}</b></span></button></li>`;
        }).join('')}</ol>`;
    // 브리핑: 들어오자마자 두 가지를 답한다 — 성공 조건까지 얼마나 남았나, 마지막으로 본 뒤 무엇이 달라졌나.
    // 문장은 지어 쓰지 않고 기록에서 계산한 것만 적는다.
    const hm = S.home, sc = hm && hm.since;
    const remain = p.progress.total - p.progress.done;
    const myDec = hm ? hm.decisions.filter((t) => t.project.id === p.id).length : 0, myHand = hm ? hm.handoffs.filter((t) => t.project.id === p.id).length : 0;
    const groups = sc ? sc.requirements.filter((g) => g.project.id === p.id) : []; // 홈의 변경 목록과 같은 묶음
    // 프로젝트 화면 맨 위는 한 판이다: 남은 양(과 예상) 한 줄 → 진척 지도 → 마지막 확인 이후 달라진 것(접힘).
    const etaSpan = p.pace && p.pace.eta_days ? `약 ${p.pace.eta_days >= 14 ? Math.round(p.pace.eta_days / 7) + '주' : p.pace.eta_days + '일'}` : '';
    const etaText = etaSpan ? (p.pace.blocked ? `막힘 ${p.pace.blocked}개 해소 시 ${etaSpan}` : `현재 속도 기준 ${etaSpan}`) : '';
    const etaWhy = p.pace ? (p.pace.eta_days ? `최근 ${p.pace.window_days}일 동안 요구사항 ${p.pace.done_recent}개 완료 기준${p.pace.blocked ? ` · 막힘 ${p.pace.blocked}개가 풀려야 함` : ''}` : `최근 ${p.pace.window_days}일 동안 완료된 요구사항이 없어 예상할 수 없습니다`) : '';
    // 맨 위 한 줄: 남은 양(전체 진척은 여기서 한 번만 말한다) · 예상 · 이 프로젝트에서 내가 처리할 업무(누르면 그 요구사항 줄로 간다).
    const tot0 = p.progress.total, mineN = myDec + myHand;
    const mineReq = hm ? [...hm.decisions, ...hm.handoffs].filter((t) => t.project.id === p.id && t.requirement).map((t) => t.requirement.id)[0] : null;
    const mineGo = mineN && mineReq ? `<button class="mine-go" data-act="goto" data-v="req-${mineReq}">처리할 업무 <b>${mineN}건</b><span>${[myDec ? `결정 ${myDec}건` : '', myHand ? `인계받은 업무 ${myHand}건` : ''].filter(Boolean).join(' · ')}</span></button>` : '';
    const headline = `<div class="top-line"><p class="brief-big">${p.progress.state === 'none' ? '현재 범위의 <b>요구사항 없음</b>' : remain ? `잔여 요구사항 <b>${remain}개</b> <span class="sub">${p.progress.done}/${tot0} 완료</span>` : '요구사항 <b>모두 완료</b>'}</p>${remain && etaText ? `<details class="eta"><summary>${etaText}</summary><span class="eta-why">최근 ${p.pace.window_days}일 동안 요구사항 ${p.pace.done_recent}개 완료 기준${p.pace.done_recent_out ? `(취소·후순위 ${p.pace.done_recent_out}개 포함)` : ''}${p.pace.hold ? ` · 보류 ${p.pace.hold}개 재개 필요` : ''}</span></details>` : ''}${mineGo}${none ? '' : `<button class="link brk-open" data-act="brk" data-v="all" aria-expanded="${bk === 'all'}" aria-controls="brk">진척 내역</button>`}</div>`;
    const sg = ['impl', 'func', 'field', 'deploy'].map((k) => { const xs = all.map((r) => (r.stages || []).find((x) => x.key === k)).filter((x) => x && x.state !== 'na'); return { k, n: xs.length, pass: xs.filter((x) => x.state === 'pass').length, fail: xs.filter((x) => x.state === 'fail' || x.state === 'redo').length }; }).filter((x) => x.n);
    // 진척 내역: 퍼센트가 무엇으로 계산됐는지 — 요구사항과 그 아래 업무가 어디까지 됐는지를 그 자리에서 보여 준다.
    const brkPanel = (() => {
      if (!bk) return '';
      const ms = bk === 'all' ? p.milestones : p.milestones.filter((m) => m.id === bk);
      const rs = ms.flatMap((m) => m.requirements), d = rs.filter((r) => r.status === 'done').length, pc = rs.length ? Math.round((d / rs.length) * 100) : 0;
      const head = bk === 'all' ? '전체 진척 내역' : `중간 목표 ${p.milestones.indexOf(ms[0]) + 1} 진척 내역`;
      const row = (r) => { const n = r.tasks.length, td = r.tasks.filter((t) => t.status === 'done').length;
        return `<li class="brk-req"><div class="brk-r">${chip(r.status)}<button class="link brk-t" data-act="goto" data-v="req-${r.id}">${esc(r.title)}</button><span class="brk-n">${n ? `업무 ${td}/${n} 완료` : r.hidden_tasks ? '' : '연결된 업무 없음'}</span></div>
          ${n ? `<ul class="brk-tasks">${r.tasks.map((t) => `<li>${chip(t.status)}<a href="#task-${t.id}">${esc(t.title)}</a>${t.status !== 'done' && t.next_owner ? `<span class="brk-who"><small>다음 조치</small>${who(t.next_owner, 'mini')}</span>` : ''}</li>`).join('')}</ul>` : ''}${r.hidden_tasks ? `<p class="req-note lock">${icon('lock')}열람 제한 업무 ${r.hidden_tasks}건</p>` : ''}</li>`; };
      return `<div class="brk" id="brk" role="region" aria-label="${head}"><div class="brk-head"><h3>${head}</h3><span class="brk-eq">${rs.length ? `완료 요구사항 <b>${d}개</b> / 전체 ${rs.length}개 = <b>${pc}%</b>` : '요구사항 없음'}</span><button class="link" data-act="brk" data-v="${bk}">닫기</button></div>
        <p class="brk-rule">요구사항은 연결된 업무가 모두 완료되면 완료로 계산됩니다. 후순위 요구사항과 취소된 요구사항은 제외됩니다.</p>
        ${bk === 'all' && sg.length ? `<div class="brk-sg"><h4>검증 단계별 통과 <small>통과한 요구사항 / 해당 요구사항</small></h4><ul class="dc-bars sg">${sg.map((x) => `<li><span>${SG_NAME[x.k]}</span><i class="${x.fail ? 'has-fail' : ''}" style="--w:${Math.round((x.pass / x.n) * 100)}%"></i><b>${x.pass}<small>/${x.n}</small></b>${x.fail ? `<span class="bad">실패·재검증 ${x.fail}</span>` : ''}</li>`).join('')}</ul></div>` : ''}
        ${ms.map((m) => `<h4 class="brk-m"><span>중간 목표 ${p.milestones.indexOf(m) + 1}</span>${esc(m.title)}<small>${m.requirements.length ? `요구사항 ${m.requirements.filter((r) => r.status === 'done').length}/${m.requirements.length} 완료` : '요구사항 없음'}</small></h4><ul class="brk-list">${m.requirements.map(row).join('')}</ul>`).join('')}</div>`;
    })();
    const sinceLine = groups.length ? `<details class="brief-since"><summary>${sc && sc.at ? '미확인 변경' : '최근 변경'} 요구사항 <b>${groups.length}개</b></summary>
          <ul class="gap">${groups.map((g) => `<li><button class="gap-row" data-act="goto" data-v="req-${g.requirement.id}">${g.requirement.cancelled ? `<span class="chip sg-none">${icon('none')}취소됨</span>` : g.requirement.later ? laterChip : chip(g.requirement.status)}<b class="clip">${esc(g.requirement.title)}</b><span class="gap-what clip lv-${g.level}">${esc(g.headline)}${g.count > 1 ? ` <small>외 ${g.count - 1}건</small>` : ''}</span></button></li>`).join('')}</ul></details>` : '';
    // 목록: 지금 하는 중간 목표만 펼쳐 둔다. 끝난 것과 아직 오지 않은 것은 한 줄. 단, 막힘·보류·실패·내 차례인 요구사항은 접힌 중간 목표에서도 보인다.
    const miles = p.milestones.map((m, i) => {
      const rs = m.requirements.filter(show);
      const d = m.requirements.filter((r) => r.status === 'done').length, st = stateOf(m);
      if (f !== 'all' && !rs.length) return '';
      const open = f !== 'all' ? true : S.ui.miles && m.id in S.ui.miles ? S.ui.miles[m.id] : st === 'current' || rs.some((r) => r.id === focus);
      const eye = rs.filter(needsEye).length, rest = rs.length - eye;
      return `<section class="mile ms-${st} ${open ? '' : 'closed'} ${eye ? '' : 'quiet'}" id="mile-${m.id}"><header><i class="no"><span class="sr">중간 목표 </span>${i + 1}</i><small class="lv-name">중간 목표</small><h3>${f === 'all' && rs.length ? `<button class="mile-tog" data-act="mile" data-v="${m.id}" aria-expanded="${open}" aria-controls="mreqs-${m.id}">${esc(m.title)}</button>` : esc(m.title)}</h3>${st === 'current' ? '<em class="now">현재 위치</em>' : ''}<span class="count">${m.requirements.length ? `<small>요구사항</small> ${d}/${m.requirements.length} 완료` : '요구사항 없음'}</span>${f === 'all' && rs.length ? '<i class="chev" aria-hidden="true"></i>' : ''}</header>
          ${rs.length ? `<ul class="reqs" id="mreqs-${m.id}"><li class="req-head" aria-hidden="true"><div class="req-line"><span class="rh rh-ttl">요구사항</span><span class="rh rh-dots">검증 단계</span><span class="rh rh-who">다음 조치 담당자</span><span class="rh rh-n">업무</span></div></li>${rs.map((r) => reqRow(r, focus)).join('')}${eye && rest && f === 'all' ? `<li class="rest"><button class="link" data-act="mile" data-v="${m.id}">나머지 요구사항 ${rest}개 보기</button></li>` : ''}</ul>` : ''}</section>`; // 요구사항이 없는 중간 목표는 머리 줄의 ‘요구사항 없음’으로 끝난다
    }).join('');
    return `
      <header class="page-head row"><div><h1>${esc(p.name)}${p.id === 'p0' ? ' <span class="tag">실제 개발 현황</span>' : ''}</h1>
        <p class="goal-line"><span>목표</span>${esc(p.goal)}</p></div></header>
      ${mapOpen}${headline}${none ? '' : map0}${brkPanel}${sinceLine}</section>
      ${none ? '' : `<div class="filters"><span class="lv-name">요구사항</span>
        <div class="dc-leg" role="group" aria-label="상태별 조회">${counts.map(([k, n]) => `<button class="fbtn ${f === k ? 'on' : ''} ${n ? '' : 'zero'}" aria-pressed="${f === k}" data-act="filter" data-v="${f === k ? 'all' : k}"><i class="ds-${k}"></i>${STATUS[k]}<b>${n}</b></button>`).join('')}</div>
        ${f !== 'all' ? `<span class="f-now">${STATUS[f]} 상태만 표시 <button class="link" data-act="filter" data-v="all">전체 보기</button></span>` : `<span class="f-now">전체 ${all.length}개</span>`}
        <details class="rs-help"><summary>검증 단계 범례</summary><span class="rs-key">${['pass', 'part', 'fail', 'redo', 'none', 'na'].map((k) => `<span class="rs-ex"><i class="rs-d rs-${k}"></i>${SG_WORD[k]}</span>`).join('')}<span class="rs-order">칸 순서: 구현 → 제3자 기능 검증 → 실사용자 검증 → 운영 배포</span></span></details></div>`}
      <div class="spine">${miles}</div>
      ${f !== 'all' && !all.some(show) ? `<div class="empty"><b>${STATUS[f]} 상태인 요구사항이 없습니다</b><p><button class="btn" data-act="filter" data-v="all">전체 보기</button></p></div>` : ''}
      ${p.later.length ? `<details class="later" ${focus && p.later.some((r) => r.id === focus) ? 'open' : ''}><summary>후순위 요구사항 ${p.later.length}개 <span>현재 범위 외 · 진척에서 제외</span></summary>
        <ul class="reqs">${p.later.map((r) => reqRow(r, focus, true)).join('')}</ul></details>` : ''}
      ${p.cancelled.length ? `<details class="later" ${focus && p.cancelled.some((r) => r.id === focus) ? 'open' : ''}><summary>취소된 요구사항 ${p.cancelled.length}개 <span>진척에서 제외</span></summary>
        <ul class="reqs">${p.cancelled.map((r) => cancelledRow(r, focus)).join('')}</ul></details>` : ''}`;
  }

  /* ───────── 화면: 업무 상세 ───────── */
  const KIND_OPTS = [['note', '기록'], ['impl', '구현 완료 보고'], ['func', '제3자 기능 검증'], ['field', '실사용자 검증'], ['deploy', '운영 배포']];
  const shape = (t) => ({ title: t.title, status: t.status, next_owner_id: t.next_owner ? t.next_owner.id : '', blocked_reason: t.blocked_reason, next_action: t.next_action, current_state: t.current_state, done_criteria: t.done_criteria.slice() });
  const outWord = (t, k, o) => (k === 'deploy' ? (o === 'pass' ? '배포됨' : '배포 실패') : t.track === 'check' ? (o === 'pass' ? '검수 통과' : '반려') : (o === 'pass' ? '통과' : '실패'));
  function editForm(t) {
    const d = S.ui.draft;
    return `<section class="panel edit" aria-labelledby="ed-h"><h2 id="ed-h">업무 수정</h2>
      <form id="edit-form" class="form">
        ${S.ui.editBack ? `<p class="note wide" role="status">저장하지 않은 수정 내용을 다시 열었습니다. ${S.ui.editBack === 'stale' ? `내가 고치던 항목 중 <b>${Object.keys(S.ui.theirs || {}).map((k) => EDIT_LBL[k] || k).join(', ')}</b> 항목은 그 사이 다른 사람이 변경했습니다. "변경 내용 확인"에서 최신 값과 비교한 뒤 저장해 주세요.` : '이어서 고치거나 "수정 취소"로 닫을 수 있습니다.'}</p>` : ''}
        <label class="wide">제목 <small>(필수)</small><input id="f-title" name="title" value="${esc(d.title)}" maxlength="200" required></label>
        <label>상태<select id="f-status" name="status">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${d.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <label>다음 조치 담당자 <small>(변경 시 업무 담당자도 함께 변경)</small><select id="f-owner" name="next_owner_id"><option value="">정해지지 않음</option>${t.members.map((u) => `<option value="${u.id}" ${d.next_owner_id === u.id ? 'selected' : ''}>${esc(u.name)} · ${esc(u.team)}</option>`).join('')}</select></label>
        <label class="wide" id="f-reason-wrap" ${['blocked', 'hold'].includes(d.status) ? '' : 'hidden'}><span id="f-reason-l">${d.status === 'hold' ? '보류 사유' : '막힘 사유'}</span> <small>(필수)</small><input id="f-reason" name="blocked_reason" value="${esc(d.blocked_reason)}"><span class="field-err" id="f-reason-err" hidden>사유를 입력해 주세요.</span></label>
        <label class="wide">다음 조치<textarea id="f-next" name="next_action" rows="2">${esc(d.next_action)}</textarea></label>
        <label class="wide">진행 상황<textarea id="f-state" name="current_state" rows="2">${esc(d.current_state)}</textarea></label>
        <label class="wide">완료 조건 <small>(한 줄에 한 항목)</small><textarea id="f-criteria" name="done_criteria" rows="4">${esc(d.done_criteria.join('\n'))}</textarea></label>
        <div class="form-act wide"><button class="btn primary" type="submit">변경 내용 확인</button><button class="btn ghost" type="button" data-act="edit-cancel">수정 취소</button></div>
      </form></section>`;
  }
  function draftDiff(t, d) {
    const name = (id) => { const u = t.members.find((m) => m.id === id); return u ? `${u.name}(${u.team})` : '정해지지 않음'; };
    const cur = shape(t);
    const L = { title: '제목', status: '상태', next_owner_id: '다음 조치 담당자', blocked_reason: d.status === 'hold' || (cur.status === 'hold' && d.status !== 'blocked') ? '보류 사유' : '막힘 사유', next_action: '다음 조치', current_state: '진행 상황', done_criteria: '완료 조건' };
    const fmt = (k, v) => (k === 'status' ? STATUS[v] : k === 'next_owner_id' ? name(v) : k === 'done_criteria' ? v.join(' / ') : v || '(비어 있음)');
    const rows = [], fields = {};
    Object.keys(L).forEach((k) => {
      if (JSON.stringify(cur[k]) !== JSON.stringify(d[k])) { rows.push({ label: L[k], from: fmt(k, cur[k]), to: fmt(k, d[k]), k }); fields[k] = d[k]; }
      if (k === 'next_owner_id' && cur[k] !== d[k] && d[k] && d.status !== 'done' && (!t.assignee || t.assignee.id !== d[k])) rows.push({ label: '업무 담당자', from: t.assignee ? `${t.assignee.name}(${t.assignee.team})` : '정해지지 않음', to: name(d[k]), k: 'assignee' });
    });
    // 완료로 바꾸면 시스템이 진행 상황도 다시 쓴다(직접 고쳤으면 그 글을 따른다).
    if (cur.status !== 'done' && d.status === 'done' && !('current_state' in fields) && t.state_if_done !== cur.current_state) rows.push({ label: '진행 상황', from: fmt('current_state', cur.current_state), to: t.state_if_done, k: 'auto_state' });
    return { rows, fields, name, others: Object.keys(S.ui.others || {}).filter((k) => !(k in fields) && !(k === 'blocked_reason' && !cur[k])).map((k) => ({ label: L[k], now: fmt(k, cur[k]) })) };
  }
  const EDIT_LBL = { title: '제목', status: '상태', next_owner_id: '다음 조치 담당자', blocked_reason: '사유', next_action: '다음 조치', current_state: '진행 상황', done_criteria: '완료 조건' };
  function confirmPanel(t) {
    const d = S.ui.draft, { rows, name, others } = draftDiff(S.ui.base, d), th = S.ui.theirs || {}, clash = uniq(rows.filter((r) => th[r.k]).map((r) => r.label));
    const notes = [];
    if (rows.some((r) => r.k === 'done_criteria') && S.ui.base.has_basis && t.track === 'build') notes.push('구현 단계도 현행 기준에서는 미실시로 표시됩니다. 바뀐 조건을 반영한 뒤 구현 완료를 다시 보고해야 합니다.');
    if (rows.some((r) => r.k === 'done_criteria') && S.ui.base.has_basis) notes.push('완료 조건이 바뀌어 지금까지의 검증 결과는 종전 기준으로 남습니다. 새 조건으로 다시 검증해야 합니다.');
    if (rows.some((r) => r.k === 'next_owner_id') && d.next_owner_id && d.status !== 'done') notes.push(t.later_notice || `${name(d.next_owner_id)} 님의 ‘인계받은 업무’에 표시됩니다.`);
    // 시스템이 다시 쓸 다음 조치는 core가 계산해 준 것만 적는다(다음 조치·담당자를 함께 고치는 경우는 제외).
    if (rows.some((r) => r.k === 'done_criteria') && S.ui.base.next_if_criteria_change && d.status !== 'done' && !rows.some((r) => ['next_action', 'next_owner_id'].includes(r.k))) notes.push(`다음 조치는 ‘${S.ui.base.next_if_criteria_change}’로 변경됩니다.`);
    if (rows.some((r) => r.k === 'done_criteria') && S.ui.base.next_owner_if_criteria_change && d.status !== 'done' && !rows.some((r) => r.k === 'next_owner_id')) notes.push(`보낸 ${t.track === 'check' ? '검수' : '검증'} 요청이 풀리고, 다음 조치 담당자가 업무 담당자 ${name(S.ui.base.next_owner_if_criteria_change.id)} 님으로 변경됩니다.`);
    const fst = t.stages.find((x) => x.key === 'func');
    if (rows.some((r) => r.k === 'next_owner_id') && fst && fst.current && ['pass', 'fail'].includes(fst.state) && fst.current.by.id === d.next_owner_id && d.status !== 'done') notes.push(`${name(d.next_owner_id)} 님이 남긴 ${fst.label} 결과는 효력을 잃으며, 재검증이 필요합니다.`);
    const toDone = rows.some((r) => r.k === 'status') && d.status === 'done';
    const im1 = t.stages.find((x) => x.key === 'impl');
    const noImpl = !!im1 && im1.state !== 'pass';
    // 완료된 업무에는 다음 조치를 둘 수 없다. 거절될 저장이면 core의 문구로 무엇을 바꿔야 하는지 알리고 저장을 막는다.
    const nl = d.status === 'done' && S.ui.base.next_locked, locked = !nl ? '' : rows.some((r) => r.k === 'next_owner_id') ? nl.owner : rows.some((r) => r.k === 'next_action') ? nl.action : '';
    const noPass = toDone && fst && (!t.may_complete || fst.state !== 'pass' || t.failing.length > 0 || t.decision_open || noImpl);
    if (toDone && fst && !noPass) notes.push(`현행 기준 ${fst.label} ‘${fst.text}’ 결과(${nameP(fst.current.by)})를 근거로 완료 처리됩니다.`);
    if (toDone && !noPass) t.stages.filter((x) => x.current && x.current.over_fail).forEach((x) => notes.push(`같은 구현에 ${nameP(x.current.over_fail.by)} 님이 남긴 ${x.label} 실패 결과가 있습니다(그 뒤 구현은 다시 보고되지 않았습니다). 그대로 완료하면 그 사실이 기록에 남습니다.`));
    if (toDone && fst && !noPass && fst.current.against && fst.current.against.mismatch) notes.push(`이 ${fst.label} 결과는 구현 보고(${fst.current.against.impl_commit.slice(0, 10)})와 다른 코드 변경 번호(${fst.current.against.commit.slice(0, 10)})에서 나왔습니다. 그대로 완료하면 그 사실이 기록에 남습니다.`);
    if (toDone && !noPass && (t.redo || []).length) notes.push(`${t.redo.join(', ')} 상태는 그대로 남습니다. 완료에는 필요하지 않습니다.`);
    const sysNext = /통과를 확인하고 업무를 완료 처리한다$/.test(d.next_action || '');
    if (sysNext && notes.some((n) => n.includes('효력을 잃으며'))) notes.push(`다음 조치는 ‘${fst.label}${eul(fst.label)} 다시 요청한다’로 변경됩니다.`);
    return `<section class="panel confirm" aria-labelledby="cf-h"><h2 id="cf-h">저장 시 변경 내용</h2>
      ${rows.length ? `<div class="scroll-x"><table class="diff"><thead><tr><th>항목</th><th>현재</th><th>저장 후</th></tr></thead><tbody>
        ${rows.map((r) => `<tr${th[r.k] ? ' class="their"' : ''}><th>${esc(r.label)}</th><td class="from">${th[r.k] ? '<small class="their-tag">그 사이 다른 사람이 변경</small>' : ''}${esc(r.from)}</td><td class="to">${esc(r.to)}</td></tr>`).join('')}${others.map((o) => `<tr><th>${esc(o.label)}</th><td class="from"><small class="their-tag">그 사이 다른 사람이 변경</small>${esc(o.now)}</td><td class="to">그대로 유지</td></tr>`).join('')}</tbody></table></div>
        ${clash.length ? `<p class="note err" role="alert">저장하면 다른 사람이 변경한 ${esc(clash.join(', '))} 항목이 내 수정으로 바뀝니다. 유지하려면 "수정 계속"에서 되돌려 주세요.</p>` : ''}
        ${notes.length ? `<div class="note will ${notes.some((n) => /효력을 잃|종전 기준|미실시|실패 결과가 있습니다|다른 코드 변경 번호/.test(n)) ? 'warn' : ''}"><b>${icon('changes')}저장 시</b><ul>${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></div>` : ''}` : '<p class="muted">바뀐 항목이 없습니다.</p>'}
      ${noPass ? `<p class="note err" role="alert">${!t.may_complete ? `완료 처리는 업무 담당자와 프로젝트 책임자 ${esc(nameP(t.project_owner))} 님만 할 수 있습니다.` : `${fst.state !== 'pass' ? `현행 기준 ${esc(fst.label)}${iga(fst.label)} ‘${esc(fst.text)}’ 상태여서` : t.decision_open ? '결정 대기 중이어서' : t.failing.length ? `${esc(t.failing.join(', '))} 상태여서` : '현행 기준의 구현 완료 보고가 없어'} 완료 처리할 수 없습니다.`}</p>` : ''}
      ${locked ? `<p class="note err" role="alert">${esc(locked)}</p>` : ''}
      <div class="form-act"><button class="btn primary" data-act="edit-save" ${rows.length && !noPass && !locked ? '' : 'disabled'}>저장</button><button class="btn ghost" data-act="edit-back">수정 계속</button></div></section>`;
  }
  function decisionPanel(t) {
    const d = t.decision;
    if (d.chosen) {
      const o = d.options.find((x) => x.id === d.chosen);
      return `<section class="panel decision done" id="sec-decide"><h2>${icon('fork')}결정 사항</h2><p class="q">${esc(d.question)}</p>
        <p class="chosen">${icon('done')}<b>${esc(o.label)}</b></p><p class="muted">${who(d.owner)} 결정 · ${when(d.chosen_at)}</p></section>`;
    }
    const sel = S.ui.option, o = d.options.find((x) => x.id === sel);
    // 순서: 질문 → (왜 막혀 있나) → 선택지와 그 결과 → 고르면 바뀌는 것 → 확정. 누가 언제 요청했는지는 머리 줄 끝으로 뺐다.
    return `<section class="panel decision ${d.can_decide ? '' : 'locked'} ${t.later_notice ? 'later-req' : ''}" id="sec-decide" aria-labelledby="dc-h">
      <header class="dec-head"><h2 id="dc-h" class="${d.can_decide && !t.later_notice ? 'mine' : ''}">${icon('fork')}${d.can_decide ? `결정 요청${t.later_notice ? '' : ' <em class="me">내 결정 필요</em>'}` : `${t.cancelled ? '취소 전 ' : ''}결정 요청 · 결정권자 ${nm(d.owner)}`}</h2>${t.later_notice ? laterChip : ''}${t.blocked_reason || t.cancelled ? '' : chip(t.status)}<span class="dec-by">${nm(d.requested_by)} 요청 ${when(d.requested_at)}</span></header>
      ${t.later_notice ? `<p class="dec-why">${esc(t.later_notice)}</p>` : ''}<p class="q">${esc(d.question)}</p>
      ${t.blocked_reason && !t.cancelled ? `<p class="dec-reason">${reasonLine(t)}</p>` : `<p class="dec-why">${esc(d.why)}</p>`}
      <div class="options" role="radiogroup" aria-label="선택지">${d.options.map((x) => `
        <label class="opt ${sel === x.id ? 'on' : ''}">${d.can_decide ? `<input type="radio" name="opt" id="opt-${x.id}" value="${x.id}" ${sel === x.id ? 'checked' : ''} data-act="pick">` : ''}
          <span class="opt-body"><span class="opt-l"><b>${esc(x.label)}</b>${d.recommended === x.id ? `<em class="rec">${esc(nameP(d.requested_by))} 추천</em>` : ''}</span><span class="opt-fx" title="${esc(x.effect)}">${esc(x.effect)}</span></span></label>`).join('')}</div>
      ${!d.can_decide ? '' : `<div class="will" id="will">${o ? `<h3>결정 시 변경 내용</h3><dl class="facts tight">
          ${t.next_owner && o.next_owner && t.next_owner.id === o.next_owner.id ? '' : `<div class="fact"><dt>다음 조치 담당자</dt><dd>${who(t.next_owner)} → ${who(o.next_owner)}</dd></div>`}
          ${t.assignee && o.next_owner && t.assignee.id !== o.next_owner.id ? `<div class="fact"><dt>업무 담당자</dt><dd>${who(t.assignee)} → ${who(o.next_owner)}</dd></div>` : ''}
          <div class="fact next"><dt>다음 조치</dt><dd><b>${esc(o.next_action)}</b></dd></div>
          ${t.status === 'blocked' ? '<div class="fact"><dt>상태</dt><dd>막힘 → 시작 전</dd></div>' : ''}
          ${(() => { const f = t.stages.find((x) => x.key === 'func'); return f && f.current && ['pass', 'fail'].includes(f.state) && o.next_owner && f.current.by.id === o.next_owner.id ? `<div class="fact reason hold"><dt>${esc(f.label)}</dt><dd>${esc(f.text)} 결과가 효력을 잃으며, 재검증이 필요합니다</dd></div>` : ''; })()}</dl>` : ''}
          <div class="row start"><button class="btn ${t.later_notice ? '' : 'primary'}" data-act="decide" ${o ? '' : 'disabled'}>선택한 안으로 확정</button></div></div>`}
    </section>`;
  }
  // 양식이 스스로 채운 요청 문구. 이 모양이 아니면 사람이 쓴 글이다.
  const DEFAULT_ACT = /(결과를 (검증|검수)하고 (검증|검수) 결과를 기록한다|다시 확인하고 결과를 기록한다|다시 배포하고 결과를 기록한다|수행하고 결과를 기록한다)$/;
  // 골라 둔 인계를 더는 보낼 수 없으면 말없이 빼지 않는다. 무엇을 골랐고 왜 빠졌는지와 직접 쓴 요청 내용을 남긴다.
  function dropHandoff(t, label, why) {
    const u = S.users.find((x) => x.id === S.ui.to), act = S.ui.act && !DEFAULT_ACT.test(S.ui.act) ? S.ui.act : '';
    S.ui.lost = { after: S.ui.after, label, to: u ? `${u.name}(${u.team})` : '', act, why };
    S.ui.after = 'keep'; S.ui.to = ''; S.ui.act = null; S.ui.rk0 = null; S.ui.ho0 = false; S.ui.toLost = null;
    return 'keep';
  }
  // 코드 변경 번호와 시험 건수를 한 줄로.
  const proofWords = (o) => [o.commit ? `코드 변경 ${o.commit}` : '', o.tp && o.tt ? `시험 ${o.tp}/${o.tt} 통과` : o.tp ? `시험 통과 ${o.tp}건` : o.tt ? `시험 전체 ${o.tt}건` : ''].filter(Boolean).join(' · ');
  // 고른 종류를 더는 남길 수 없으면 메모로 바꾸고, 메모로 보낼 수 없는 값(결과, 코드 변경 번호, 시험 건수)은 근거 칸에 옮겨 적는다.
  function dropKind(t) {
    const st = t.stages.find((x) => x.key === S.ui.kind), old = { kind: S.ui.kind, outcome: S.ui.outcome || '', commit: S.ui.commit || '', tp: S.ui.tp || '', tt: S.ui.tt || '' };
    const carry = [old.outcome && old.kind !== 'impl' && st ? `${st.label} ‘${outWord(t, old.kind, old.outcome)}’` : '', proofWords(old)].filter(Boolean).join(' · ');
    const ev = [S.ui.evidence, carry].filter(Boolean).join(' · '), moved = ev.length <= 2000;
    if (moved) S.ui.evidence = ev;
    S.ui.kindLost = Object.assign(old, { why: t.record_refusals[old.kind] || '', carry, moved });
    Object.assign(S.ui, { kind: 'note', outcome: '', commit: '', tp: '', tt: '' });
  }
  function recordForm(t) {
    const built = t.did_work.includes(S.viewer);
    const kinds = [['note', '메모']].concat(t.stages.filter((x) => !t.record_refusals[x.key]).map((x) => [x.key, x.key === 'impl' ? '구현 완료 보고' : x.label])); // 남길 수 있는 종류는 core가 정한다
    if (S.ui.kind && !kinds.some((x) => x[0] === S.ui.kind)) dropKind(t);
    const reviewer = !built && !t.decision_open && t.next_owner && t.next_owner.id === S.viewer && kinds.some((x) => x[0] === 'func');
    if (!S.ui.kind && t.review_stage && t.review_stage !== 'func' && t.next_owner && t.next_owner.id === S.viewer && kinds.some((x) => x[0] === t.review_stage)) { S.ui.kind = t.review_stage; S.ui.after = 'keep'; }
    if (reviewer && !S.ui.kind) { S.ui.kind = 'func'; S.ui.after = 'keep'; }
    const fs0 = t.stages.find((x) => x.key === 'func');
    if (!S.ui.kind && built && kinds.some((x) => x[0] === 'impl') && t.track === 'build' && t.status !== 'done' && fs0 && fs0.state === 'fail' && !fs0.requested_to) { S.ui.kind = 'impl'; S.ui.after = 'review'; }
    const im0 = t.stages.find((x) => x.key === 'impl');
    // 진행 중인 만드는 업무의 담당자가 주 버튼으로 결과를 남길 때, 현행 기준의 구현 완료 보고가 아직 없으면 그것이 기본값이다. 시작 전·막힘·보류는 메모가 기본이다.
    if (!S.ui.kind && S.ui.recHero && t.track === 'build' && t.status === 'doing' && !t.decision_open && t.assignee && t.assignee.id === S.viewer && im0 && im0.state !== 'pass' && fs0 && !fs0.requested_to && t.next_owner && t.next_owner.id === S.viewer) { S.ui.kind = 'impl'; S.ui.after = 'review'; }
    if (!S.ui.kind && !S.ui.after && t.status !== 'done' && t.next_owner && t.next_owner.id === S.viewer && fs0 && fs0.state === 'redo' && !fs0.requested_to) { S.ui.kind = 'note'; S.ui.after = 'review'; }
    const k = S.ui.kind || 'note', oc = S.ui.outcome || '', canPass = t.status !== 'done';
    let after = canPass ? S.ui.after || 'keep' : 'keep';
    const stage = t.stages.find((x) => x.key === k), needs = stage && k !== 'impl';
    const build = t.track === 'build' && ['impl', 'func'].includes(k);
    const others = t.members.filter((u) => u.id !== S.viewer);
    // 요청할 단계: 기본은 제3자 단계. 제3자 단계가 통과해 있으면 뒤 단계(실패·재검증 필요가 먼저, 없으면 아직 하지 않은 단계)를 요청한다.
    const f3 = t.stages.find((x) => x.key === 'func');
    const later = k !== 'impl' && f3 && f3.state === 'pass' ? (t.stages.find((x) => !['impl', 'func'].includes(x.key) && x.state === 'fail') || t.stages.find((x) => !['impl', 'func'].includes(x.key) && x.state === 'redo') || t.stages.find((x) => !['impl', 'func'].includes(x.key) && x.state === 'none')) : null;
    const again = !!later && later.state !== 'none'; // 뒤 단계를 처음 요청하는 것인지, 실패·무효 뒤 다시 요청하는 것인지
    // 받아야 할 검증이 남지 않았으면(모두 통과, 또는 완료 조건이 아닌 운영 배포만 남음) 주 버튼의 기본 선택은 인계하지 않음이다.
    if (S.ui.afterAuto && after === 'review' && f3 && f3.state === 'pass' && (!later || (!again && later.key === 'deploy'))) { after = 'keep'; S.ui.after = 'keep'; }
    const reviewStage = later || f3, reviewName = reviewStage ? reviewStage.label : '제3자 검수', reviewKey = reviewStage ? reviewStage.key : 'func';
    const okFor = (u) => (later ? u.kind !== 'ai' : !t.did_work.includes(u.id));
    const canReview = others.some(okFor);
    // 화면에 보였던(ho0) 인계 선택이 더는 나오지 않으면 알리고 푼다. 업무가 완료됐거나, 검증을 맡을 사람이 남지 않은 경우다.
    const choseHo = ['work', 'review'].includes(S.ui.after) && (S.ui.ho0 || S.ui.to);
    const rkLabel = `${(t.stages.find((x) => x.key === (S.ui.rk0 || 'func')) || {}).label || '검증'} 요청`;
    if (choseHo && !canPass) after = dropHandoff(t, S.ui.after === 'work' ? '업무 인계' : rkLabel, '업무가 완료되어');
    else if (choseHo && S.ui.after === 'review' && !needs && !canReview) after = dropHandoff(t, rkLabel, '요청할 수 있는 사람이 없어');
    if (after === 'review' && (needs || !canReview)) after = 'keep';
    // 요청하려던 검증 단계가 그 사이 달라졌으면(예: 제3자 기능 검증이 통과돼 실사용자 검증 차례가 됨) 말없이 다른 단계로 바꿔 보내지 않는다.
    if (after === 'review' && S.ui.rk0 && S.ui.rk0 !== reviewKey) after = dropHandoff(t, rkLabel, '검증 단계가 달라져');
    if (after === 'review' && !S.ui.rk0) S.ui.rk0 = reviewKey;
    if (after !== 'keep') S.ui.ho0 = true;
    // 고른 대상을 더는 지정할 수 없으면 비우고 누구였는지 알린다.
    if (after !== 'keep' && S.ui.to && !others.some((u) => u.id === S.ui.to && (after !== 'review' || okFor(u)))) {
      const u = S.users.find((x) => x.id === S.ui.to), own = t.assignee && t.assignee.id === S.ui.to;
      S.ui.toLost = `처음 선택한 ${after === 'review' ? '요청' : '인계'} 대상 ${u ? `${u.name}(${u.team}) 님은` : '사람은'} ${own ? '이 업무의 담당자가 되어' : t.did_work.includes(S.ui.to) ? '이 업무를 맡았던 사람이어서' : '이 업무를 열람할 수 없어'} 지정할 수 없습니다. 대상을 다시 선택해 주세요.`;
      S.ui.to = '';
    }
    S.ui.reviewKey = reviewKey;
    const will = [];
    const ow = k === 'impl' ? '구현 완료' : stage ? outWord(t, k, oc) : '';
    const noOutcome = !!stage && k !== 'impl' && !oc;
    if (stage) will.push(k === 'impl' ? '구현 완료 보고가 기록됩니다.' : noOutcome ? '결과를 선택해 주세요.' : `${stage.label} 결과가 ‘${ow}’${ro(ow)} 기록됩니다.`);
    const lose = k === 'impl' ? t.stages.filter((x) => x.key !== 'impl' && ['pass', 'fail'].includes(x.state)).map((x) => x.label) : [];
    if (lose.length) will.push(`현행 기준의 ${lose.join(', ')} 결과는 효력을 잃으며, 재검증이 필요합니다.`);
    const implNone = t.track === 'build' && im0 && im0.state !== 'pass';
    let caution = false;
    if (k === 'note' && after === 'review' && !later && implNone) { caution = true; will.push(`현행 기준의 구현 완료 보고가 없습니다. 이대로 요청하면 통과해도 완료 처리할 수 없습니다.${kinds.some((x) => x[0] === 'impl') ? ' 구현을 마쳤다면 종류를 ‘구현 완료 보고’로 선택해 주세요.' : ''}`); }
    if (k === 'func' && implNone) { caution = true; will.push('구현 완료 보고가 없는 상태입니다. 통과로 기록해도 구현 완료 보고 뒤 다시 검증해야 합니다.'); }
    if (k === 'impl' && after === 'keep' && t.status !== 'done') will.push('검증을 맡을 사람이 지정되지 않습니다.');
    const move = (label, a, b) => (a && a.id === b.id ? `${label}: ${nameP(b)} 그대로` : `${label}: ${a ? nameP(a) + ' → ' : ''}${nameP(b)}`);
    // 넘기지 않고 저장했을 때 달라지는 것(상태, 다음 조치와 그 담당자)은 core가 미리 계산해 준 것을 그대로 적는다.
    const eff = after === 'keep' && stage && !noOutcome ? t.after_save[k === 'impl' ? 'impl' : `${k}:${oc}`] : null;
    if (eff && eff.status && t.status === 'done') { will.push('업무가 완료에서 진행 중으로 돌아갑니다.'); if (k === 'impl') caution = true; }
    if (eff && eff.next_owner) will.push(move('다음 조치 담당자', t.next_owner, eff.next_owner));
    if (eff && eff.next_action) will.push(`다음 조치: ‘${eff.next_action}’${ro(eff.next_action)} 변경`);
    const fs = t.stages.find((x) => x.key === 'func'), verifier = fs && fs.current && ['pass', 'fail'].includes(fs.state) ? fs.current.by : null;
    const toSel = S.ui.to;
    if (after === 'work' && k !== 'func' && verifier && toSel === verifier.id) will.push(`${verifier.name}(${verifier.team}) 님이 남긴 ${fs.label} 결과는 효력을 잃으며, 재검증이 필요합니다.`);
    const toU = others.find((u) => u.id === toSel && (after !== 'review' || okFor(u)));
    if (after === 'work') { if (toU) will.push(move('다음 조치 담당자', t.next_owner, toU), move('업무 담당자', t.assignee, toU)); else will.push('업무 담당자와 다음 조치 담당자가 모두 선택한 사람으로 바뀝니다.'); }
    if (after === 'review') will.push(toU ? move('다음 조치 담당자', t.next_owner, toU) : '선택한 사람이 다음 조치 담당자가 됩니다.', t.assignee ? `업무 담당자: ${nameP(t.assignee)} 그대로` : '');
    if (after !== 'keep' && t.status === 'todo') will.push('상태: 시작 전 → 진행 중');
    if (t.later_notice && (after !== 'keep' || (eff && eff.next_owner))) will.push(t.later_notice);
    // 메모만 남기면 넘어가는 것이 없다. 그 사실도 적는다(저장 후 문장과 같다).
    if (k === 'note' && after === 'keep' && t.status !== 'done' && t.next_owner) will.push(`다음 조치와 다음 조치 담당자 ${nameP(t.next_owner)} 님은 그대로입니다.`);
    // 이 종류로는 저장되지 않는 값이 남아 있으면 말없이 빼지 않는다.
    if (!build && proofWords(S.ui)) { caution = true; will.push(`‘${kinds.find((x) => x[0] === k)[1]}’에는 저장되지 않는 값: ${proofWords(S.ui)}`); }
    // 다시 연 양식과, 그 사이 바뀐 선택을 한 자리에서 한 번만 알린다.
    const kl = S.ui.kindLost, lo = S.ui.lost, warnLines = [
      kl ? `${esc(kl.why)} 종류를 ‘메모’로 바꿨습니다.` : '',
      kl && kl.carry ? `메모로 보낼 수 없는 값을 ${kl.moved ? '근거 칸에 옮겼습니다' : '근거 칸이 가득 차 옮기지 못했습니다'}: ${esc(kl.carry)}` : '',
      lo ? `${lo.to ? `${esc(lo.to)} 님에게 보내려던 ` : '선택한 '}‘${esc(lo.label)}’${eun(lo.label)} ${esc(lo.why)} 보낼 수 없습니다. ‘인계하지 않음’으로 바꿨습니다.` : '',
      lo && lo.act ? `작성한 ${lo.after === 'work' ? '인계 후 조치' : '요청 내용'}: ${esc(lo.act)}` : ''].filter(Boolean);
    const proofOpen = S.ui.proofOpen || S.ui.commit || S.ui.tp || S.ui.tt;
    // 순서는 사람이 정하는 순서다: 무엇을 남기나(종류·결과) → 내용과 근거 → 누구에게 넘기나 → 저장하면 무엇이 바뀌나 → 저장.
    // 생략 가능한 재확인 근거(코드 변경 번호, 시험 건수)는 접어 둔다. 값이 들어 있으면 펼친 채로 둔다.
    return `<form id="rec-form" class="form rec-form">
      ${warnLines.length ? `<div class="note err wide" role="alert">${warnLines.map((l) => `<p>${l}</p>`).join('')}</div>` : S.ui.recBack ? '<p class="note wide" role="status">이 업무에서 작성하던 기록입니다. 선택한 항목을 확인한 뒤 저장해 주세요.</p>' : ''}
      <label ${kinds.length > 1 ? '' : 'hidden'}>종류<select id="r-kind" name="kind" data-act="rec-kind">${kinds.map(([v, l]) => `<option value="${v}" ${k === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>${k === 'impl' ? `<small class="hint">${fs0 && ['fail', 'redo'].includes(fs0.state) ? '수정 없이 검증만 다시 요청할 때는 종류를 ‘메모’로 선택해 주세요.' : '아직 구현 중이어서 메모만 남길 때는 종류를 ‘메모’로 선택해 주세요.'}</small>` : k === 'note' && later && kinds.some((x) => x[0] === 'impl') ? `<small class="hint">코드를 고쳤다면 ‘구현 완료 보고’로 선택해 주세요. 이 경우 ${esc(f3.label)}도 다시 받아야 합니다.</small>` : ''}</label>
      <fieldset class="verdict" ${needs ? '' : 'hidden'}><legend>결과</legend>
        <label class="radio"><input type="radio" name="outcome" id="r-pass" value="pass" ${oc === 'pass' ? 'checked' : ''} data-act="rec-outcome">${outWord(t, k, 'pass')}</label>
        <label class="radio"><input type="radio" name="outcome" id="r-fail" value="fail" ${oc === 'fail' ? 'checked' : ''} data-act="rec-outcome">${outWord(t, k, 'fail')}</label></fieldset>
      <label class="wide">내용 <small>(필수)</small><textarea id="r-body" name="body" rows="3" maxlength="2000" required placeholder="수행 내용과 결과를 입력해 주세요">${esc(S.ui.body || '')}</textarea></label>
      <label class="wide">근거 <small>${needs ? '(필수)' : '(생략 가능)'}</small><input id="r-evidence" name="evidence" maxlength="2000" value="${esc(S.ui.evidence || '')}" placeholder="확인한 건수, 화면, 문서 이름 등"></label>
      ${build ? `<details class="wide proof" id="r-proof" ${proofOpen ? 'open' : ''}><summary>코드 변경 번호, 시험 건수 <small>(생략 가능)</small></summary><div class="proof-grid">
      <label>코드 변경 번호 <small>(생략 가능)</small><input id="r-commit" name="commit" maxlength="40" value="${esc(S.ui.commit || '')}" placeholder="예: 2ec355d"></label>
      <div class="pair"><label>시험 통과 건수 <small>(생략 가능)</small><input id="r-tp" name="tp" type="number" min="0" value="${esc(S.ui.tp || '')}"></label>
        <label>시험 전체 건수 <small>(생략 가능)</small><input id="r-tt" name="tt" type="number" min="1" value="${esc(S.ui.tt || '')}"></label></div></div></details>` : ''}
      ${!canPass ? '' : `<fieldset class="wide after"><legend>저장 후 인계</legend>
        <label class="radio"><input type="radio" name="after" id="r-keep" value="keep" ${after === 'keep' ? 'checked' : ''} data-act="rec-after">${(k === 'func' || (stage && k !== 'impl' && t.handoff_kind === 'review' && t.next_owner && t.next_owner.id === S.viewer)) && t.assignee && t.assignee.id !== S.viewer && t.status !== 'done' && !t.decision_open ? '업무 담당자에게 회신' : '인계하지 않음'}</label>
        ${needs ? '' : `<label class="radio ${canReview ? '' : 'off'}"><input type="radio" name="after" id="r-review" value="review" ${after === 'review' ? 'checked' : ''} ${canReview ? '' : 'disabled'} data-act="rec-after">${esc(reviewName)} ${again ? '재요청' : '요청'}</label>`}
        <label class="radio"><input type="radio" name="after" id="r-work" value="work" ${after === 'work' ? 'checked' : ''} data-act="rec-after">업무 인계(업무 담당자 변경)</label>
        ${needs || canReview ? '' : later ? `<p class="note warn">${esc(reviewName)}${eul(reviewName)} 요청할 수 있는 다른 사람이 없습니다. ${esc(reviewName)}${eun(reviewName)} 사람만 맡을 수 있는데, 이 업무를 열람할 수 있는 다른 구성원이 모두 AI입니다.${kinds.some((x) => x[0] === later.key) ? ` 직접 수행했다면 종류를 ‘${esc(reviewName)}’${ro(reviewName)} 선택해 결과를 기록해 주세요.` : ''}</p>` : `<p class="note warn">${esc(reviewName)}${eul(reviewName)} 요청할 수 있는 사람이 없습니다. 열람할 수 있는 사람이 모두 이 업무를 맡았던 사람입니다. 열람자 추가 기능은 준비 중이므로, 상태를 막힘으로 바꾸고 사유를 적어 주세요.</p>`}</fieldset>`}
      ${after === 'keep' ? '' : `<label>${after === 'review' ? (later ? `${esc(reviewName)} 요청 대상` : t.track === 'check' ? '검수 요청 대상' : '검증 요청 대상') : '인계 대상'} <small>(필수)</small><select id="r-to" name="to" data-act="rec-to"><option value="">선택해 주세요</option>${others.filter((u) => after !== 'review' || okFor(u)).map((u) => `<option value="${u.id}" ${S.ui.to === u.id ? 'selected' : ''}>${esc(u.name)} · ${esc(u.team)}</option>`).join('')}</select>${S.ui.toLost ? `<span class="field-err" role="alert">${esc(S.ui.toLost)}</span>` : ''}<span class="field-err" id="r-to-err" hidden>대상을 선택해 주세요.</span></label>
        <label>${after === 'review' ? '요청 내용' : '인계 후 조치'} <small>(필수)</small><input id="r-act" name="act" maxlength="500" required value="${esc(S.ui.act != null ? S.ui.act : after === 'review' && again && later.key === 'deploy' ? '보완 내용을 다시 배포하고 결과를 기록한다' : after === 'review' && again ? `보완 내용을 ${reviewName}${ro(reviewName)} 다시 확인하고 결과를 기록한다` : after === 'review' && later ? `${reviewName}${eul(reviewName)} 수행하고 결과를 기록한다` : after === 'review' ? (t.track === 'check' ? '결과를 검수하고 검수 결과를 기록한다' : '결과를 검증하고 검증 결과를 기록한다') : '')}"></label>`}
      <div class="save-zone wide">${will.length ? `<div class="note will ${lose.length || caution ? 'warn' : ''}"><b>${icon('changes')}저장 시</b><ul>${will.filter(Boolean).map((w) => `<li>${esc(w)}</li>`).join('')}</ul></div>` : ''}
      <div class="form-act"><button class="btn primary" type="submit" ${noOutcome ? 'disabled' : ''}>${stage && k !== 'impl' && oc ? `‘${esc(ow)}’${ro(ow)} 기록 저장` : '기록 저장'}</button><button class="btn ghost" type="button" data-act="rec-close">작성 취소</button></div></div></form>`;
  }
  // 취소된 요구사항의 업무에 보관된 글이 있는가: 지금 화면에서 쓰던 것과, 떠나 있던 동안 보관된 것.
  function keptWords() {
    const d = getDraft(), rk = S.ui.rec ? S.ui : S.ui.recKeep, ed = S.ui.mode && S.ui.draft && S.ui.base && JSON.stringify(S.ui.draft) !== JSON.stringify(shape(S.ui.base));
    const w = [pickRec(rk) || d.rec ? '기록' : '', ed || d.edit ? '수정 내용' : ''].filter(Boolean).join('과 ');
    return w ? w + '은' : '';
  }
  // 업무 상세의 첫 화면은 세 가지만 답한다: 다음에 무슨 일이 일어나나, 누가 하나, 이상이 있나.
  // 근거(검증 단계별 근거, 업무 내용, 기록)는 눌러서 본다.
  function viewTask(t, part) {
    const mine = t.next_owner && t.next_owner.id === S.viewer && t.status !== 'done';
    const editing = t.can_edit && S.ui.mode === 'edit', confirming = t.can_edit && S.ui.mode === 'confirm', recording = t.can_record && S.ui.rec;
    // 위치: 프로젝트 → 요구사항. 사람이 읽는 단위가 요구사항이므로 중간 목표는 뺐다(요구사항 줄을 누르면 프로젝트 화면의 그 자리로 간다).
    const sameReq = t.requirement.title.replace(/\s/g, '') === t.title.replace(/\s/g, '');
    const head = `
      <nav class="crumbs where" aria-label="위치"><a href="#project-${t.project.id}">${esc(t.project.name)}</a>${(() => { const st = stageOf(t); return st ? `<a href="#project-${t.project.id}-${t.requirement.id}" class="wh-stage${st.current ? ' cur' : ''}">${st.n ? `<i>${st.n}</i>` : ''}${esc(st.title)}${st.current ? '<b class="here">현재 위치</b>' : ''}</a>` : ''; })()}<a href="#project-${t.project.id}-${t.requirement.id}" class="req-link"><small>${t.cancelled ? '취소된 요구사항' : t.milestone ? '요구사항' : '후순위 요구사항'}</small>${esc(t.requirement.title)}</a></nav>
      <header class="task-head"><h1 class="${t.title.length > 44 ? 'long' : ''}">${esc(t.title)}${t.restricted ? ` <span class="tag lock">${icon('lock')}열람 제한</span>` : ''}</h1>
        ${editing || confirming || !t.can_edit ? '' : '<button class="btn" data-act="edit">수정</button>'}</header>`;
    // 이상이 있는 것: 막힘·보류 사유, 실패한 검증, 재검증 필요(효력 없음). 한 자리에 모으고 숨기지 않는다.
    const issues = [];
    // 상위 요구사항이 바뀌어 다시 검증해야 하는 업무: 무엇이 어떻게 바뀌었고 왜였는지를 기록을 열지 않고도 보인다.
    const rc = t.requirement_change, redoing = rc && t.status !== 'done' && (t.stages.find((x) => x.key === 'func') || {}).state === 'none';
    const reqDiff = redoing ? `<p class="req-diff">${rc.changes.map((c) => `<span>${esc(c.label)}: ${esc(c.from)} → <b>${esc(c.to)}</b></span>`).join('')}<span>변경 사유: ${esc(rc.reason)}</span></p>` : '';
    if (t.blocked_reason && !t.decision_open && t.status !== 'done') issues.push({ tone: t.status === 'hold' ? 'hold' : 'blocked', ic: t.status === 'hold' ? 'hold' : 'blocked', label: t.status === 'hold' ? '보류 사유' : '막힘 사유', text: esc(t.blocked_reason) });
    t.stages.forEach((s) => {
      const warn = s.key === 'func' && s.state === 'pass' && t.track === 'build' && t.status !== 'done' && t.stages.some((x) => x.key === 'impl' && x.state !== 'pass');
      if (s.state === 'fail') issues.push({ tone: 'blocked', ic: 'fail', label: `${s.label} ${s.text.replace(/^배포 /, '')}`, text: (s.current ? esc(s.current.summary) : '') + (s.previous && !s.previous.void_reason ? ` <small class="was">${s.previous.was_void ? `종전 기준(${s.previous.version}차)의 ‘${esc(s.previous.text)}’ 결과는 효력 없음` : `종전 기준(${s.previous.version}차)에서는 ${esc(s.previous.text)}`}</small>` : ''), rec: s.current && s.current.record_id });
      if (s.state === 'redo') issues.push({ tone: 'hold', ic: 'redo', label: `${s.label} ${s.text}`, text: s.previous && s.previous.void_reason ? `직전 ‘${esc(s.previous.text)}’ 결과는 효력 없음` : '', rec: s.previous && s.previous.record_id });
      const lapsedText = (x) => `${t.criteria_cause === 'requirement' ? '상위 요구사항' : '완료 조건'} 변경 · 종전 기준(${x.previous.version}차)${x.previous.was_void ? `의 ‘${esc(x.previous.text)}’ 결과는 효력 없음` : `에서는 ${esc(x.previous.text)}`}`;
      if (s.lapsed) issues.push({ tone: 'hold', ic: 'redo', label: `${s.label} ${s.text}`, text: lapsedText(s), rec: s.previous.record_id, more: s.key === 'func' ? reqDiff : '' });
      if (warn) issues.push({ tone: 'hold', ic: 'redo', label: `${s.label} ${s.text}`, text: '구현 완료 보고 전의 결과여서 완료 근거로 쓰이지 않음', rec: s.current && s.current.record_id });
      if (s.current && s.current.over_fail && t.status !== 'done') issues.push({ tone: 'hold', ic: 'redo', label: `${s.label} ${s.text}`, text: `같은 구현에 ${esc(nameP(s.current.over_fail.by))} 님의 실패 결과가 있음 · 구현은 다시 보고되지 않음`, rec: s.current.over_fail.record_id });
      if (s.current && s.current.against && s.current.against.mismatch && t.status !== 'done') issues.push({ tone: 'hold', ic: 'redo', label: `${s.label} ${s.text}`, text: `검증한 코드 변경 번호 <code>${esc(s.current.against.commit.slice(0, 10))}</code>가 구현 보고의 <code>${esc(s.current.against.impl_commit.slice(0, 10))}</code>와 다름`, rec: s.current.record_id });
    });
    if (reqDiff && !issues.some((x) => x.more)) issues.push({ tone: 'hold', ic: 'redo', label: '상위 요구사항 변경', text: '', more: reqDiff });
    const issueList = issues.length && !t.cancelled ? `<ul class="issues">${issues.map((x) => `<li class="issue is-${x.tone}"><b>${icon(x.ic)}${esc(x.label)}</b><span>${x.text}</span>${x.rec ? `<button class="link" data-act="goto" data-v="rec-${x.rec}">기록 보기</button>` : ''}${x.more || ''}</li>`).join('')}</ul>` : '';
    const otherAsg = t.assignee && (!t.next_owner || t.assignee.id !== t.next_owner.id);
    const byLine = mine && t.handoff_from && t.handoff_from.id !== S.viewer ? `<p class="by">${nm(t.handoff_from)} ${HAND(t)} · ${when(t.handed_at)}</p>` : '';
    const recOn = S.ui.rec && S.ui.recHero; // 작성 판이 바로 아래 열려 있는 동안에는 같은 이름의 단추를 되풀이하지 않는다
    const acts = mine ? (t.can_complete && t.assignee && t.assignee.id === S.viewer ? `<div class="row start"><button class="btn dark" data-act="complete">완료 처리</button>${recOn ? '' : '<button class="btn" data-act="rec-open" data-v="pass">결과 기록 및 인계</button>'}</div>` : recOn ? '' : '<button class="btn dark" data-act="rec-open" data-v="pass">결과 기록 및 인계</button>') : '';
    const hero = t.cancelled ? `
      <section class="next-box other" aria-label="요구사항 취소">
        <p class="next-act">상위 요구사항이 취소되어 멈춘 업무입니다. 프로젝트의 사람 구성원이 요구사항을 복원하면 계속할 수 있습니다.</p>
        <p>취소 사유: ${esc(t.cancelled.reason)}</p>${keptWords() ? `
        <p class="kept">작성하던 ${keptWords()} 보관되어 있으며, 복원되면 다시 열립니다.</p>` : ''}
        <div class="next-foot"><p class="by">${nm(t.cancelled.by)} 취소 · ${when(t.cancelled.at)}</p></div>
      </section>` : t.status === 'done' ? `<p class="done-line">${icon('done')}<span>완료된 업무입니다. ${(t.redo || []).length ? `${esc(t.redo.join(', '))} 상태는 완료와 별개로 남아 있습니다.` : '남은 조치가 없습니다.'}${t.stages.filter((x) => x.current && x.current.over_fail).map((x) => ` ${esc(x.label)} 통과는 같은 구현에 ${esc(nameP(x.current.over_fail.by))} 님의 실패 결과가 있는 채로 나온 결과입니다.`).join('')}${(() => { const f = t.stages.find((x) => x.key === 'func'), ag = f && f.current && f.current.against; return ag && ag.mismatch ? ` ${esc(f.label)} 통과는 구현 보고(<code>${esc(ag.impl_commit.slice(0, 10))}</code>)와 다른 코드 변경 번호(<code>${esc(ag.commit.slice(0, 10))}</code>)에서 나온 결과입니다.` : ''; })()}</span></p>` : `
      <section class="next-box ${mine && !t.later_notice && !['blocked', 'hold'].includes(t.status) ? 'mine' : 'other'}" aria-label="다음 조치">
        <div class="next-owner">${t.later_notice ? laterChip : ''}${chip(t.status)}<span class="no-who"><small>다음 조치 담당자</small>${who(t.next_owner)}</span>${otherAsg ? `<span class="no-asg"><small>업무 담당자</small>${who(t.assignee, 'mini')}</span>` : ''}</div>
        <p class="next-act"><span class="sr">다음 조치: </span>${esc(t.next_action)}</p>${t.later_notice ? `
        <p class="by">${esc(t.later_notice)}</p>` : ''}
        ${byLine || acts ? `<div class="next-foot">${acts}${byLine}</div>` : ''}
      </section>`;
    const prevCriteria = t.criteria_log.filter((c) => c.version < t.criteria_version);
    // 근거: 다시 확인할 수 있는 것(커밋, 시험 결과)과 글로 적은 것을 나눠 보여 준다.
    const proofTag = (x) => (x.evidence_level === 'none' ? '<span class="ev-tag stated">근거 없음</span>' : x.evidence_level === 'checkable' ? '<span class="ev-tag checkable">재확인 가능 근거</span>' : '<span class="ev-tag stated">서술 근거</span>');
    const proofText = (x) => {
      const parts = [];
      if (x.evidence_level === 'checkable' && x.proof && x.proof.test_total != null) parts.push(`시험 ${x.proof.test_total}건 중 ${x.proof.test_passed}건 통과`);
      if (x.proof && x.proof.basis) parts.push(esc(x.proof.basis));
      if (x.evidence_level === 'checkable' && x.proof && x.proof.commit) parts.push(`코드 변경 번호 <code>${esc(x.proof.commit.slice(0, 10))}</code>`);
      return parts.join(', ');
    };
    // 검증자가 본 코드 변경 번호가 구현 보고의 것과 다르면 접지 않고 보인다.
    const offTag = (x) => (x.against && x.against.mismatch ? `<span class="ev-tag off">${x.void || x.is_current_criteria === false ? '당시 ' : ''}구현 보고의 코드 변경 번호 <code>${esc(x.against.impl_commit.slice(0, 10))}</code>와 다름</span>` : '') + (x.proof && x.proof.dirty ? '<span class="ev-tag off">커밋되지 않은 변경 포함</span>' : x.against && x.against.dirty ? '<span class="ev-tag off">구현 보고에 커밋되지 않은 변경 포함</span>' : '');
    const evFold = (tag, text) => (text ? `<details class="ev"><summary>${tag}</summary><span class="ev-text">${text}</span></details>` : tag);
    const recItem = (r) => `<li id="rec-${r.id}" class="${(r.is_current_criteria || !r.is_stage) && !r.void ? '' : 'old'}">
          <div class="tl-head"><b>${esc(r.kind_label)}</b>${r.outcome && r.kind !== 'impl' ? `<span class="chip sg-${r.void ? 'none' : r.outcome}">${icon(r.void ? 'none' : r.outcome)}${outWord(t, r.kind, r.outcome)}</span>` : ''}
            ${r.void ? '<span class="ver old">효력 없음</span>' : ''}${r.is_current_criteria || !r.is_stage ? '' : `<span class="ver old">종전 기준 ${r.criteria_version}차</span>`}<span class="tl-by"><span title="${esc(r.author.team)}">${nameT(r.author)}</span> <time>${esc(abs(r.at))}</time></span></div>
          <p class="tl-body">${esc(r.body).replace(/\n/g, '<br>')}</p>
          ${['impl', 'func', 'field', 'deploy'].includes(r.kind) ? `<div class="tl-ev">${evFold(proofTag(r), [proofText(r), r.evidence ? esc(r.evidence) : ''].filter(Boolean).join(' '))}${offTag(r)}</div>` : r.evidence ? `<div class="tl-ev">${evFold('<span class="ev-tag stated">근거</span>', esc(r.evidence))}</div>` : ''}</li>`;
    // 검증 단계: 단계마다 구슬 하나. 단계별 근거는 눌러서 본다(실패·재검증 필요·효력 없음은 위의 이상 목록에 이미 나와 있다).
    const stageParts = (s) => {
      const warn = s.key === 'func' && s.state === 'pass' && t.track === 'build' && t.status !== 'done' && t.stages.some((x) => x.key === 'impl' && x.state !== 'pass');
      const lines = [];
      if (warn) lines.push('<p class="sg-by warn">구현 완료 보고 전의 결과여서 완료 근거로 쓰이지 않음</p>');
      if (s.requested_to) lines.push(`<p class="sg-by">${nm(s.requested_to)} 님에게 ${s.state === 'none' ? '' : '다시 '}요청됨</p>`);
      if (s.current && s.state === 'fail') lines.push(`<p class="sg-why">${esc(s.current.summary)}</p>`);
      if (s.current) lines.push(`<div class="sg-ev">${evFold(proofTag(s.current), proofText(s.current))}${offTag(s.current)} <button class="link" data-act="goto" data-v="rec-${s.current.record_id}">기록 보기</button></div>`);
      if (s.previous) lines.push(`<p class="sg-prev">${s.previous.void_reason ? `<b>직전 ‘${esc(s.previous.text)}’ 결과는 효력 없음</b>` : s.previous.was_void ? `종전 기준(${s.previous.version}차)의 ‘${esc(s.previous.text)}’ 결과는 효력 없음` : `종전 기준(${s.previous.version}차)에서는 ${esc(s.previous.text)}`} <button class="link" data-act="goto" data-v="rec-${s.previous.record_id}">기록 보기</button></p>`);
      const open = part === 'verify' || !!(S.ui.stages && S.ui.stages[s.key]);
      return { lines, open };
    };
    const sp = t.stages.map(stageParts);
    const verify = `
      <section class="verify" id="sec-verify" aria-labelledby="vf-h"><h2 id="vf-h">${t.track === 'check' ? '검수' : '검증 단계'}${t.criteria_version > 1 ? ` <span class="ver">현행 기준 ${t.criteria_version}차</span>` : ''}</h2>
        <ol class="stages ${t.stages.length === 1 ? 'single' : ''}">${t.stages.map((s, i) => { const look = s.lapsed ? 'redo' : s.state; const inner = `<i class="bd">${icon(look)}</i><b>${esc(s.label)}</b><span class="sg-t">${esc(s.text)}</span>`; return `<li class="sg sg-${look}" style="--i:${i}">${sp[i].lines.length ? `<button class="sg-btn" data-act="stage" data-v="${s.key}" aria-expanded="${sp[i].open}" aria-controls="sgd-${s.key}">${inner}</button>` : `<div class="sg-btn">${inner}</div>`}</li>`; }).join('')}</ol>
        ${t.stages.map((s, i) => (sp[i].lines.length ? `<div class="sg-detail sg-${s.state}" id="sgd-${s.key}" ${sp[i].open ? '' : 'hidden'}><b class="sg-name">${esc(s.label)}</b><div>${sp[i].lines.join('')}</div></div>` : '')).join('')}
      </section>`;
    // 아래 두 판은 접혀 있다. 접힌 줄에는 안에 무엇이 있는지만 적는다.
    const openOf = (id, dflt) => (S.ui.sect && id in S.ui.sect ? S.ui.sect[id] : dflt);
    const sect = (id, title, sum, extra, inner, open) => `<section class="panel sect ${open ? 'open' : ''}" id="sec-${id}"><header class="row"><h2><button class="sect-tog" data-act="sect" data-v="${id}" aria-expanded="${open}" aria-controls="sect-${id}">${title}</button></h2><span class="sect-sum">${sum}</span>${extra}</header>
          <div class="sect-body" id="sect-${id}" data-sect="${id}" ${open ? '' : 'hidden'}>${inner}</div></section>`;
    const last = t.records[0];
    const specSum = [`완료 조건 ${t.done_criteria.length}개`, t.rationale.length ? `판단 근거 ${t.rationale.length}건` : '', t.materials.length ? `자료 ${t.materials.length}건` : ''].filter(Boolean).map((x) => `<span>${x}</span>`).join('');
    const recSum = last ? `<span>최근</span><span>${esc(last.kind_label)}${last.outcome && last.kind !== 'impl' && !last.void ? ` ${outWord(t, last.kind, last.outcome).replace(/^검수 /, '')}` : ''}</span><span>${nameT(last.author)}</span>${when(last.at)}` : '<span>아직 기록이 없습니다</span>';
    const specBody = `<dl class="spec"><div><dt>목표</dt><dd>${esc(t.goal)}</dd></div>
            <div><dt>완료 조건</dt><dd><ul class="criteria">${t.done_criteria.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
              ${prevCriteria.length ? `<details class="prev"><summary>종전 완료 조건 보기</summary>${prevCriteria.map((c) => `<p><b>${c.version}차</b> ${esc(abs(c.at))}<br>${c.items.map(esc).join(' / ')}</p>`).join('')}</details>` : ''}</dd></div>
            <div><dt>진행 상황</dt><dd>${t.records_after_state ? `<span class="stale-tag">최신 아님 · 이후 기록 ${t.records_after_state}건</span>` : ''}<p class="state-text">${esc(t.current_state) || '<span class="muted">작성된 내용이 없습니다.</span>'}</p>${t.state_at ? `<small class="asof">${esc(abs(t.state_at))} 작성</small>` : ''}</dd></div>
            ${t.cancelled ? `<div><dt>취소 전 상태</dt><dd>${STATUS[t.status]}${t.blocked_reason ? ` · ${esc(t.blocked_reason)}` : ''}</dd></div>` : ''}
            <div><dt>업무 담당자</dt><dd>${who(t.assignee)}</dd></div>
            <div><dt>중간 목표</dt><dd>${t.milestone ? esc(t.milestone.title) : '후순위'}</dd></div>
            <div><dt>최종 변경</dt><dd>${esc(abs(t.updated_at))} <span class="muted">${rel(t.updated_at)}</span></dd></div></dl>
          ${t.rationale.length ? `<details class="fold" id="fold-why"><summary>판단 근거 ${t.rationale.length}건</summary><ul class="why-list">${t.rationale.map((r) => `<li>${esc(r.text)}${r.ref ? ` <button class="link" data-act="goto" data-v="${r.ref.type === 'record' ? 'rec' : 'mat'}-${r.ref.id}">${r.ref.type === 'record' ? '기록 보기' : '자료 보기'}</button>` : ''}</li>`).join('')}</ul></details>` : ''}
          ${t.materials.length ? `<details class="fold"><summary>자료 ${t.materials.length}건</summary><ul class="mats">${t.materials.map((m) => `<li id="mat-${m.id}"><span class="tag">${esc(m.kind)}</span><div><b>${esc(m.title)}</b><p>${esc(m.summary)}</p>
            <small>열람: ${m.readers ? m.readers.map((u) => `${esc(u.name)}(${esc(u.team)})`).join(', ') : '이 업무를 볼 수 있는 구성원 모두'}</small></div></li>`).join('')}</ul></details>` : ''}`;
    const recBody = `${recording && !S.ui.recHero ? recordForm(t) : ''}
          ${t.records.length ? `<ol class="timeline">${t.records.slice(0, 2).map(recItem).join('')}</ol>` : '<p class="muted">아직 기록이 없습니다.</p>'}
          ${t.records.length > 2 ? `<details class="fold"><summary>이전 기록 ${t.records.length - 2}건</summary><ol class="timeline">${t.records.slice(2).map(recItem).join('')}</ol></details>` : ''}`;
    const body = `${verify}
      <div class="task-grid">
        ${sect('spec', '업무 내용', specSum, '', specBody, openOf('spec', false))}
        ${sect('records', `기록 <span class="num">${t.records.length}</span>`, recSum, editing || confirming ? (S.ui.recKeep ? '<span class="aside rec-kept">작성 중인 기록 보관됨</span>' : '') : recording || !t.can_record ? '' : '<button class="btn sm" data-act="rec-open">기록 작성</button>', recBody, openOf('records', !!(recording && !S.ui.recHero)) || !!(recording && !S.ui.recHero))}
      </div>`;
    const lead = editing ? editForm(t) : confirming ? confirmPanel(t)
      : (t.decision_open && !t.cancelled ? '' : (['blocked', 'hold'].includes(t.status) ? issueList + hero : hero + issueList)) + (recording && S.ui.recHero ? `<section class="panel rec-panel" id="rec-here"><h2>결과 기록 및 인계</h2>${recordForm(t)}</section>` : '') + (t.decision ? decisionPanel(t) : '') + (t.decision_open ? issueList : '');
    return head + lead + body;
  }

  /* ───────── 화면: 검색, AI 현황 ───────── */
  function mark(text, q) {
    const low = text.toLowerCase(), k = q.toLowerCase(); let out = '', i = 0;
    for (;;) { const n = k ? low.indexOf(k, i) : -1; if (n < 0) break; out += esc(text.slice(i, n)) + `<b class="found">${esc(text.slice(n, n + k.length))}</b>`; i = n + k.length; }
    return out + esc(text.slice(i));
  }
  function viewSearch(r) {
    if (!r.q) return `<header class="page-head"><h1>검색</h1><p class="lede">위 검색창에 업무 제목, 요구사항, 기록의 검색어를 입력해 주세요.</p></header>`;
    return `<header class="page-head"><h1>‘${esc(r.q)}’ 검색 결과 ${r.results.length + r.requirements.length}건</h1>
      </header>
      ${r.results.length + r.requirements.length ? `<ul class="results">${r.results.map((t) => `<li class="res">
        <div class="res-main"><div class="res-top">${scopeChip(t.requirement)}${t.requirement.cancelled ? '' : chip(t.status)}<h3><a class="ul" href="#task-${t.id}">${esc(t.title)}</a></h3>${t.requirement.cancelled ? '' : flags(t)}</div>
          <ul class="hits">${t.hits.filter((h) => h.where !== '제목').map((h) => `<li><span>${esc(h.where)}</span>${mark(h.text, r.q)}</li>`).join('')}</ul></div>
        <div class="res-side"><span class="crumb">${esc(t.project.name)}</span><a class="link" href="#project-${t.project.id}-${t.requirement.id}">상위 요구사항 보기</a>
          ${t.verify_count ? `<a class="link" href="#task-${t.id}-verify">검증 이력 보기 <span class="sub">${t.verify_count}건</span></a>` : ''}</div></li>`).join('')}${r.requirements.map((q) => `<li class="res">
        <div class="res-main"><div class="res-top">${scopeChip(q) || chip(q.status)}<h3><a class="ul" href="#project-${q.project.id}-${q.id}">${esc(q.title)}</a></h3></div>
          <ul class="hits">${q.hits.filter((h) => h.where !== '제목').map((h) => `<li><span>${esc(h.where)}</span>${mark(h.text, r.q)}</li>`).join('')}</ul></div>
        <div class="res-side"><span class="crumb">${esc(q.project.name)}</span><span class="muted">요구사항</span></div></li>`).join('')}</ul>`
        : empty('검색 결과가 없습니다', '업무, 요구사항, 기록의 내용으로 검색합니다. 열람 권한이 없는 업무는 결과에 나오지 않습니다.')}`;
  }
  function viewAgents(a) {
    return `<header class="page-head"><h1>AI 현황</h1>
      </header>
      ${a.agents.length ? `<div class="agents">${a.agents.map((x) => `<article class="panel agent ${x.connected ? '' : 'off'}">
        <header class="row"><div>${who(x.agent, 'plain')}</div><span class="chip ${x.connected ? 'sg-pass' : 'st-hold'}">${icon(x.connected ? 'pass' : 'unknown')}연결 상태: ${esc(x.state_text)}</span></header>
        <p class="ag-task"><small>담당 업무</small><a href="#task-${x.task.id}">${esc(x.task.title)}</a>${scopeChip(x.task.requirement) ? `<span>${scopeChip(x.task.requirement)}</span>` : ''}</p>
        ${x.connected ? '' : `<p class="note warn">연결이 끊겨 지금 상태를 확인할 수 없습니다. 아래는 끊기기 전에 확인한 결과입니다.</p>`}
        <div class="ag-grid"><div class="box"><small>최종 확인 결과</small><p>${esc(x.last_result)}</p><span>확인 시각 ${esc(abs(x.last_result_at))} · ${when(x.last_result_at)}</span></div>
          <div class="box"><small>최근 조회 시각</small><p>${esc(abs(x.last_polled_at))}</p><span>${when(x.last_polled_at)} · ${x.connected ? '조회됨' : '응답 없음'}</span></div></div>
        <footer class="row"><button class="btn" data-act="poll" data-v="${x.agent.id}">재조회</button>
          <button class="link demo" data-act="link" data-v="${x.agent.id}" data-on="${x.connected ? 0 : 1}">시연용: ${x.connected ? '연결 끊기' : '연결 복구'}</button></footer></article>`).join('')}</div>`
        : empty('볼 수 있는 AI 작업이 없습니다', '내가 볼 수 있는 업무를 AI가 맡으면 여기에 보입니다.')}`;
  }

  /* ───────── 틀과 라우팅 ───────── */
  function parseHash() {
    const h = location.hash.replace(/^#/, '');
    const p = h.split('-');
    if (p[0] === 'task' && p[1]) return { view: 'task', id: p[1], part: p[2] };
    if (p[0] === 'project' && p[1]) return { view: 'project', id: p[1], focus: p[2] };
    if (p[0] === 'search') return { view: 'search' };
    if (p[0] === 'agents') return { view: 'agents' };
    return { view: 'home' };
  }
  function shell(route, inner) {
    const me = S.users.find((u) => u.id === S.viewer);
    const projs = (S.home && S.home.projects) || [];
    const n = S.home ? S.home.decisions.length + S.home.handoffs.length : 0;
    return `<a class="skip" href="#main">본문으로 건너뛰기</a>
    <aside class="side"><a class="logo" href="#home" aria-label="Thread 홈"><svg viewBox="0 0 34 24" aria-hidden="true"><path d="M2 14c5-12 9 10 14 0s9-10 16 0" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><circle cx="2.6" cy="14" r="2.6" fill="currentColor"/></svg>Thread</a>
      <nav aria-label="주 메뉴"><a href="#home" class="${route.view === 'home' ? 'on' : ''}">처리할 업무${n ? `<span class="badge">${n}</span>` : ''}</a>
        <p class="nav-h">내 프로젝트</p>${projs.map((p) => `<a href="#project-${p.id}" class="${route.view === 'project' && route.id === p.id ? 'on' : ''}">${esc(p.name)}<span class="frac">${p.progress.state === 'none' ? '요구사항 없음' : `${p.progress.done}/${p.progress.total}`}</span></a>`).join('') || '<span class="muted small nav-empty">없음</span>'}
        <hr><a href="#agents" class="${route.view === 'agents' ? 'on' : ''}">AI 현황</a></nav></aside>
    <div class="main-wrap"><header class="top">
      <form id="search-form" role="search"><label class="sr" for="q">검색</label><input id="q" name="q" type="search" placeholder="업무, 요구사항, 기록 검색" value="${esc(S.q)}" autocomplete="off"><button class="btn" type="submit">검색</button></form>
      <details class="viewer" id="viewer"><summary><small>시연용 · 보는 사람</small>${me ? `<b>${esc(me.name)}</b> ${esc(me.team)}` : ''}</summary>
        <div class="menu"><p>가상 인물로 바꿔 봅니다.</p>
          ${S.users.map((u) => `<button data-act="viewer" data-v="${u.id}" class="${u.id === S.viewer ? 'on' : ''}">${who(u, 'plain')}</button>`).join('')}
          <hr><label class="check"><input type="checkbox" id="drop-next" data-act="drop" ${S.dropNext ? 'checked' : ''}>다음 저장 한 번은 응답 끊기</label>
          <button data-act="reset" class="plain">가상 데이터를 처음 상태로</button></div></details></header>
      <main id="main" tabindex="-1" class="${S.fresh ? 'fresh' : ''}"><div id="flash"></div>${inner}</main></div>`;
  }
  let seq = 0;
  async function render() {
    const my = ++seq, route = parseHash(), app = document.getElementById('app');
    try {
      if (!S.users.length) S.users = (await api('GET', 'users')).users;
      const homeP = api('GET', 'home');
      homeP.then((hm) => { if (my === seq) S.home = hm; }, () => {});
      const [home, data] = await Promise.all([
        homeP,
        route.view === 'task' ? api('GET', 'tasks/' + route.id) : route.view === 'project' ? api('GET', 'projects/' + route.id)
          : route.view === 'search' ? api('GET', 'search?q=' + encodeURIComponent(S.q)) : route.view === 'agents' ? api('GET', 'agents') : null,
      ]);
      if (my !== seq) return;
      if (route.view === 'home') { const ds = await Promise.all(home.projects.map((p) => api('GET', 'projects/' + p.id).catch(() => null))); if (my !== seq) return; home.projects.forEach((p, i) => { p.detail = ds[i]; }); }
      keepTyped(); // 응답을 기다리는 동안 친 글도 다시 그릴 때 남긴다
      S.home = home; S.data = data;
      if (route.view === 'task') { S.task = data.task; unstash(S.task); if (route.part === 'edit' && !S.ui.mode && S.task.can_edit) startEdit(true); }
      const inner = route.view === 'home' ? viewHome(home) : route.view === 'task' ? viewTask(data.task, route.part)
        : route.view === 'project' ? viewProject(data, route.focus) : route.view === 'search' ? viewSearch(data) : viewAgents(data);
      const open = document.getElementById('viewer') && document.getElementById('viewer').open;
      app.innerHTML = shell(route, inner);
      if (open) document.getElementById('viewer').open = true;
      document.title = (route.view === 'task' ? data.task.title : route.view === 'project' ? data.name : route.view === 'search' ? '검색' : route.view === 'agents' ? 'AI 현황' : '처리할 업무') + ' · Thread';
    } catch (e) {
      if (my !== seq) return;
      const gone = e instanceof ApiError && e.status === 404;
      app.innerHTML = shell(route, `<div class="empty big"><h1>${gone ? '찾을 수 없는 페이지입니다' : '내용을 불러오지 못했습니다'}</h1>
        <p>${gone ? '없는 항목이거나 열람 권한이 없습니다.' : '연결 상태를 확인한 뒤 재시도해 주세요.'}</p>
        <p><a class="btn" href="#home">처리할 업무로 이동</a> ${gone ? '' : '<button class="btn primary" data-act="reload">재시도</button>'}</p></div>`);
    }
    S.fresh = false;
    paintFlash();
    return route;
  }
  function focusPart(route) {
    const id = route.view === 'task' ? ({ verify: 'sec-verify' }[route.part]) : route.view === 'project' && route.focus ? 'req-' + route.focus : null;
    const el = id && document.getElementById(id);
    if (el) { el.scrollIntoView({ block: route.view === 'project' ? 'center' : 'start' }); if (route.view === 'project') el.classList.add('arrived'); } else window.scrollTo(0, 0);
  }
  const DEPTH = { home: 0, project: 1, search: 1, agents: 1, task: 2 };
  let lastDepth = null;
  async function navigate() {
    stash(); S.ui = {}; if (parseHash().view !== 'search') S.q = ''; if (S.pending) await resolvePending(); else if (!S.saving) S.flash = null;
    const d = DEPTH[parseHash().view], root = document.documentElement;
    const run = async () => { S.fresh = true; const r = await render(); if (r) focusPart(r); };
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (document.startViewTransition && lastDepth !== null && !calm) {
      root.dataset.dir = d > lastDepth ? 'in' : d < lastDepth ? 'out' : 'same';
      lastDepth = d;
      const vt = document.startViewTransition(run);
      // 움직임이 끝나기 전에 다음 이동이 시작되면 앞의 것은 건너뛴다. 건너뛰었다는 알림은 오류가 아니다.
      [vt.ready, vt.finished].forEach((p) => p && p.catch(() => {}));
      try { await vt.updateCallbackDone; } catch { /* 넘어가는 움직임이 없어도 화면은 그려진다 */ }
    } else { lastDepth = d; await run(); }
  }
  window.addEventListener('hashchange', navigate);

  function startEdit(fromRoute) {
    const t = S.task;
    if (!fromRoute) keepRec(); // 주소로 들어온 경우 화면에는 아직 이전 업무의 양식이 있다
 const rec = S.ui.rec ? Object.assign({}, S.ui) : null; // 기록을 쓰던 중이면 수정을 마치거나 취소한 뒤 그대로 돌려준다
    S.ui = { mode: 'edit', base: t, draft: shape(t), recKeep: rec };
  }
  function readDraft() {
    const v = (id) => document.getElementById(id).value.trim();
    const st = v('f-status');
    S.ui.draft = { title: v('f-title'), status: st, next_owner_id: v('f-owner'), blocked_reason: ['blocked', 'hold'].includes(st) ? v('f-reason') : '', next_action: v('f-next'), current_state: v('f-state'), done_criteria: v('f-criteria').split('\n').map((s) => s.trim()).filter(Boolean) };
  }
  // 쓰던 기록과 수정 내용은 다른 화면에 다녀오거나 새로 고쳐도 남는다. 보는 사람·업무별로 이 창에만 둔다.
  const draftKey = () => `thread.draft.${S.viewer}.${S.task ? S.task.id : ''}`;
  function getDraft() { try { return JSON.parse(store.getS(draftKey()) || '{}') || {}; } catch { return {}; } }
  function putDraftAt(k, part, val) { let d = {}; try { d = JSON.parse(store.getS(k) || '{}') || {}; } catch { d = {}; } if (val) d[part] = val; else delete d[part]; store.setS(k, d.rec || d.edit ? JSON.stringify(d) : ''); }
  function putDraft(part, val) { if (S.task) putDraftAt(draftKey(), part, val); }
  // 보낸 저장이 어느 보관본에서 나왔는지 기억해 둔다. 반영이 확인되면 어느 화면에서 확인하든 그 보관본을 지워, 저장된 글이 다시 뜨지 않게 한다.
  function markPend(op) { const m = /^tasks\/[^/]+(?:\/(.+))?$/.exec(op.path || ''); S.lastPart = m ? (m[1] === 'records' ? 'rec' : 'edit') : ''; store.setS('thread.pendingDraft', m && S.task ? JSON.stringify({ k: draftKey(), part: S.lastPart }) : ''); }
  function clearPendDraft() { try { const m = JSON.parse(store.getS('thread.pendingDraft') || 'null'); if (m) { S.lastPart = m.part; putDraftAt(m.k, m.part, null); } } catch { /* 없어도 동작한다 */ } store.setS('thread.pendingDraft', ''); }
  // 쓰던 기록은 글뿐 아니라 고른 종류·결과·인계·대상·요청 내용, 글을 쓰기 시작할 때 본 기준까지 그대로 보관한다. 돌아온 양식은 떠나지 않은 것과 같다.
  const REC_KEYS = ['recHero', 'kind', 'outcome', 'after', 'afterAuto', 'to', 'act', 'reviewKey', 'rk0', 'ho0', 'lost', 'toLost', 'kindLost', 'body', 'evidence', 'commit', 'tp', 'tt', 'cv', 'rev', 'seenImpl'];
  function pickRec(r) { if (!r || !(r.body || r.evidence || r.commit || r.tp || r.tt || r.outcome || r.act)) return null; const o = { seen: true }; REC_KEYS.forEach((k) => { if (r[k] !== undefined) o[k] = r[k]; }); return o; }
  function stash() {
    if (!S.task) return;
    if (S.ui.mode && document.getElementById('f-title') && S.ui.mode === 'edit') readDraft();
    if (S.ui.rec) keepRec();
    const r = S.ui.rec ? S.ui : S.ui.recKeep;
    if (r) putDraft('rec', pickRec(r));
    if (S.ui.mode && S.ui.draft && S.ui.base && !S.ui.viaComplete) putDraft('edit', JSON.stringify(S.ui.draft) !== JSON.stringify(shape(S.ui.base)) ? { rev: S.ui.base.rev, draft: S.ui.draft, base: shape(S.ui.base), theirs: S.ui.theirs, others: S.ui.others } : null);
  }
  function settle() {
    if (S.ui.rec) keepRec();
    const rk = S.ui.recKeep || (S.lastPart !== 'rec' && S.ui.rec ? S.ui : null); S.ui = {}; putDraft('edit', null);
    putDraft('rec', pickRec(rk));
  }
  function unstash(t) {
    if (S.ui.rec || S.ui.mode || !t.can_edit) return; // 취소된 요구사항의 업무에서는 쓰던 글을 보관만 한다
    const d = getDraft(); if (!d.rec && !d.edit) return;
    const rec = d.rec ? Object.assign({ recHero: false, kind: 'note', after: 'keep', cv: t.criteria_version, rev: t.rev, seenImpl: t.latest_impl }, d.rec, { rec: true, recBack: 'draft' }) : null;
    if (d.edit && d.edit.rev === t.rev) { S.ui = Object.assign(S.ui, { mode: 'edit', base: t, draft: d.edit.draft, recKeep: rec, editBack: Object.keys(d.edit.theirs || {}).length ? 'stale' : true, theirs: d.edit.theirs, others: d.edit.others }); return; }
    if (d.edit && d.edit.base) { // 그 사이 업무가 바뀌었다. 옛 내용으로 덮어쓰지 않도록, 내가 고친 항목만 최신 내용 위에 다시 얹는다.
      const m = overlay({ base: { shaped: d.edit.base }, draft: d.edit.draft, theirs: d.edit.theirs, others: d.edit.others }, t);
      S.ui = Object.assign(S.ui, { mode: 'edit', base: t, draft: m.draft, recKeep: rec, editBack: Object.keys(m.theirs).length ? 'stale' : true, theirs: m.theirs, others: m.others }); return;
    }
    if (d.edit) putDraft('edit', null);
    if (rec) Object.assign(S.ui, rec);
  }
  window.addEventListener('pagehide', stash);
  // 양식이 처음 보여 준 종류·인계는 그때부터 내가 쓰던 선택이다. 업무 상태가 바뀌어도 기본값을 새로 잡아 바꾸지 않는다.
  function pinRec() { if (!S.ui.rec) return; const k = document.getElementById('r-kind'), a = document.querySelector('#rec-form input[name="after"]:checked'); if (!S.ui.kind) S.ui.kind = k ? k.value : 'note'; if (!S.ui.after) S.ui.after = a ? a.value : 'keep'; S.ui.afterAuto = false; /* 처음 보여 준 기본값은 이제 내 선택이다. 뒤에 상태가 달라져도 말없이 바꾸지 않는다. */ }
  // 메모로 바뀌었던 종류를 다시 고르면 근거 칸에 옮겨 둔 값을 제자리로 돌려놓는다.
  function takeBack() {
    const kl = S.ui.kindLost; if (!kl) return; S.ui.kindLost = null;
    if (S.ui.kind !== kl.kind) return;
    Object.assign(S.ui, { outcome: kl.outcome, commit: kl.commit, tp: kl.tp, tt: kl.tt });
    if (kl.carry && kl.moved) S.ui.evidence = (S.ui.evidence || '').replace(kl.carry, '').replace(/^ · | · $/, '').trim();
  }
  const keepTyped = () => { if (S.ui.rec) keepRec(); };
  // 양식의 선택(종류·결과·인계·대상)을 바꾸면 서버를 다시 읽지 않고 양식만 그 자리에서 다시 그린다. 응답을 기다리는 틈이 없어 치던 글과 초점이 끊기지 않는다.
  function paintRec() { const f = document.getElementById('rec-form'); if (f && S.task) { f.outerHTML = recordForm(S.task); return Promise.resolve(); } return render(); }
  // 화면에 있는 칸만 읽는다. 지금 종류에 없는 칸(코드 변경 번호, 시험 건수)에 적어 둔 값은 지우지 않는다.
  function keepRec() { if (!document.getElementById('r-body')) return; const v = (id, k, raw) => { const el = document.getElementById(id); if (el) S.ui[k] = raw ? el.value : el.value.trim(); }; v('r-body', 'body', true); v('r-evidence', 'evidence'); v('r-commit', 'commit'); v('r-tp', 'tp'); v('r-tt', 'tt'); v('r-to', 'to'); v('r-act', 'act'); }
  // 접힌 곳 안에 있는 것을 찾아갈 때는 그 위의 접힌 것들을 모두 연다.
  function setSect(id, on) { const body = document.getElementById('sect-' + id); if (!body) return; body.hidden = !on; body.parentElement.classList.toggle('open', on); const tg = body.parentElement.querySelector('.sect-tog'); if (tg) tg.setAttribute('aria-expanded', String(on)); (S.ui.sect = S.ui.sect || {})[id] = on; }
  function setMile(id, on) { const sec = document.getElementById('mile-' + id); if (!sec) return; sec.classList.toggle('closed', !on); const tg = sec.querySelector('.mile-tog'); if (tg) tg.setAttribute('aria-expanded', String(on)); (S.ui.miles = S.ui.miles || {})[id] = on; }
  function setReq(id, on) { const m = document.getElementById('reqm-' + id); if (!m) return; m.hidden = !on; const li = m.closest('.req'); li.classList.toggle('open', on); li.querySelector('.req-tog').setAttribute('aria-expanded', String(on)); (S.ui.reqs = S.ui.reqs || {})[id] = on; }
  function reveal(el) {
    for (let e = el; e && e.id !== 'main'; e = e.parentElement) {
      if (e.tagName === 'DETAILS') e.open = true;
      if (e.dataset && e.dataset.sect && e.hidden) setSect(e.dataset.sect, true);
      if (e.classList.contains('mile') && e.classList.contains('closed')) setMile(e.id.slice(5), true);
    }
  }
  function goto(id) { const el = document.getElementById(id); if (!el) return; reveal(el); el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); el.classList.remove('flashit'); void el.offsetWidth; el.classList.add('flashit'); }

  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || b.tagName === 'SELECT' || b.type === 'radio' || b.type === 'checkbox') return;
    const act = b.dataset.act, v = b.dataset.v;
    if ((S.pending || S.saving) && !['retry', 'check', 'goto', 'stage', 'sect', 'mile', 'req'].includes(act)) { if (S.saving) S.flash = { type: 'busy', title: '저장하는 중입니다', lines: ['저장이 끝난 뒤 다시 눌러 주세요.'] }; paintFlash(); return; }
    if (act === 'viewer') { stash(); S.viewer = v; store.set('thread.viewer', v); S.ui = {}; S.flash = null; document.getElementById('viewer').open = false; if (location.hash && location.hash !== '#home') location.hash = 'home'; else navigate(); }
    else if (act === 'reset') { await api('POST', 'demo/reset', {}, newKey()); document.getElementById('viewer').open = false; navigate(); }
    else if (act === 'reload') navigate();
    else if (act === 'seen') { try { await api('POST', 'home/seen', { until: S.home.since.until }, newKey()); } catch { /* 다음에 다시 누를 수 있다 */ } render(); }
    else if (act === 'filter') { const was = S.ui.filter; S.ui.filter = v; render().then(() => { const b = document.querySelector(v === 'all' ? (was && was !== 'all' ? `.dc-leg .fbtn[data-v="${was}"]` : '.dc-leg .fbtn') : `.dc-leg .fbtn[aria-pressed="true"]`); if (b) b.focus({ preventScroll: true }); }); } // 다시 그린 뒤에도 초점을 상태 단추에 둔다
    else if (act === 'edit') { startEdit(); S.flash = null; await render(); document.getElementById('f-title').focus(); }
    else if (act === 'edit-cancel') { putDraft('edit', null); S.ui = S.ui.recKeep || {}; render(); }
    else if (act === 'complete') { startEdit(); S.ui.viaComplete = true; S.ui.draft.status = 'done'; S.ui.mode = 'confirm'; S.flash = null; await render(); window.scrollTo(0, 0); }
    else if (act === 'edit-back') { S.ui.mode = 'edit'; S.ui.viaComplete = false; render(); }
    else if (act === 'edit-save') { const { fields } = draftDiff(S.ui.base, S.ui.draft); save({ method: 'PATCH', path: 'tasks/' + S.ui.base.id, body: { rev: S.ui.base.rev, fields } }); }
    else if (act === 'decide') save({ method: 'POST', path: `tasks/${S.task.id}/decision`, body: { option: S.ui.option, rev: S.task.rev } });
    else if (act === 'rec-open') { if (S.ui.mode) return; /* 수정·확인 중에는 기록 양식을 열지 않는다 */ if (S.ui.rec) { keepRec(); S.ui.recHero = v === 'pass'; await render(); const f = document.getElementById('rec-form'); if (f) f.scrollIntoView({ block: 'center' }); const rb = document.getElementById('r-body'); if (rb) rb.focus(); return; } /* 이미 쓰고 있으면 자리만 옮긴다. 선택과 글을 쓰기 시작한 기준은 건드리지 않는다. */ S.ui.rec = true; S.ui.recHero = v === 'pass'; S.ui.cv = S.task.criteria_version; S.ui.rev = S.task.rev; S.ui.seenImpl = S.task.latest_impl; if (v === 'pass') S.ui.afterAuto = true; if (v === 'pass') S.ui.after = S.task.status !== 'doing' ? 'keep' : S.task.assignee && S.task.assignee.id === S.viewer ? 'review' : S.task.did_work.includes(S.viewer) ? 'work' : 'keep'; await render(); const el = document.getElementById('rec-form'); pinRec(); el.scrollIntoView({ block: 'center' }); document.getElementById('r-body').focus(); }
    else if (act === 'rec-close') { putDraft('rec', null); S.ui = {}; render(); }
    else if (act === 'brk') { S.ui.brk = S.ui.brk === v ? null : v; render().then(() => { const el = document.getElementById('brk'); const b = document.querySelector(`.ring-b[data-v="${v}"], .brk-open[data-v="${v}"]`); if (b) b.focus({ preventScroll: true }); if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }); }
    else if (act === 'goto') { if (!document.getElementById(v) && S.ui.filter && S.ui.filter !== 'all') { S.ui.filter = 'all'; render().then(() => goto(v)); } else goto(v); } // 걸러 보는 중이라 그 중간 목표가 안 보이면 걸러 보기를 풀고 간다
    else if (act === 'stage') { const d = document.getElementById('sgd-' + v); if (d) { d.hidden = !d.hidden; b.setAttribute('aria-expanded', String(!d.hidden)); (S.ui.stages = S.ui.stages || {})[v] = !d.hidden; } }
    else if (act === 'sect') setSect(v, document.getElementById('sect-' + v).hidden);
    else if (act === 'mile') { const sec = document.getElementById('mile-' + v), on = sec.classList.contains('closed'); setMile(v, on); if (b.closest('.rest')) { const tg = sec.querySelector('.mile-tog'); if (tg) tg.focus(); } }
    else if (act === 'req') setReq(v, document.getElementById('reqm-' + v).hidden);
    else if (act === 'retry' && S.pending) { if (S.pending.op) save(S.pending.op); else { await resolvePending(); render(); } }
    else if (act === 'check') { const applied = await resolvePending(); if (applied) settle(); if (applied !== null) { await render(); window.scrollTo(0, 0); } else paintFlash(); }
    else if (act === 'flash-close') { S.flash = null; S.pending = null; paintFlash(); }
    else if (act === 'poll') { try { await api('POST', `agents/${v}/poll`, {}, newKey()); S.flash = null; } catch { S.flash = { type: 'err', title: '조회 요청을 보내지 못했습니다', lines: ['연결 상태를 확인한 뒤 다시 조회해 주세요.'] }; } render(); }
    else if (act === 'link') { await api('POST', 'demo/agent-link', { id: v, reachable: b.dataset.on === '1' }, newKey()); await api('POST', `agents/${v}/poll`, {}, newKey()); render(); }
  });
  document.addEventListener('change', (e) => {
    const act = e.target.dataset.act;
    if ((S.pending || S.saving) && act) { paintFlash(); return; }
    if (act === 'pick') { S.ui.option = e.target.value; render().then(() => { const el = document.getElementById('opt-' + S.ui.option); if (el) el.focus({ preventScroll: true }); const w = document.getElementById('will'); if (w) w.scrollIntoView({ block: 'nearest' }); }); }
    else if (act === 'rec-kind') { keepRec(); S.ui.rk0 = null; S.ui.ho0 = false; S.ui.toLost = null; if (S.ui.act && DEFAULT_ACT.test(S.ui.act)) S.ui.act = null; /* 손대지 않은 기본 요청 문구는 종류에 맞게 다시 채운다 */ S.ui.kind = e.target.value; S.ui.outcome = ''; takeBack(); if (e.target.value === 'impl' && (!S.ui.after || S.ui.after === 'keep')) { S.ui.after = 'review'; S.ui.to = ''; S.ui.act = null; } else if (!['note', 'impl'].includes(e.target.value) && S.ui.after === 'review') { S.ui.after = 'keep'; S.ui.to = ''; S.ui.act = null; } paintRec().then(() => document.getElementById('r-kind').focus()); }
    else if (act === 'rec-outcome') { const fid = e.target.id; keepRec(); S.ui.outcome = e.target.value; paintRec().then(() => { const el = document.getElementById(fid); if (el) el.focus({ preventScroll: true }); }); }
    else if (act === 'drop') S.dropNext = e.target.checked;
    else if (e.target.id === 'f-status') { document.getElementById('f-reason-wrap').hidden = !['blocked', 'hold'].includes(e.target.value); document.getElementById('f-reason-l').textContent = e.target.value === 'hold' ? '보류 사유' : '막힘 사유'; }
    else if (act === 'rec-to') { keepRec(); S.ui.toLost = null; paintRec().then(() => { const el = document.getElementById('r-to'); if (el) el.focus(); }); }
    else if (act === 'rec-after') { const fid = e.target.id; keepRec(); S.ui.after = e.target.value; S.ui.afterAuto = false; S.ui.rk0 = null; S.ui.ho0 = false; S.ui.toLost = null; S.ui.act = null; S.ui.to = ''; if (S.ui.lost && S.ui.lost.after === S.ui.after) { S.ui.act = S.ui.lost.act || null; S.ui.lost = null; } /* 풀렸던 인계를 다시 고르면 직접 쓴 글을 돌려준다 */ paintRec().then(() => { const el = document.getElementById(fid); if (el) el.focus({ preventScroll: true }); }); }
  });
  document.addEventListener('toggle', (e) => { if (e.target.id === 'r-proof') S.ui.proofOpen = e.target.open; }, true);
  document.addEventListener('submit', (e) => {
    e.preventDefault();
    if (e.target.id === 'search-form') { S.q = document.getElementById('q').value.trim(); if (location.hash === '#search') navigate(); else location.hash = 'search'; }
    else if (e.target.id === 'edit-form') {
      readDraft();
      const d = S.ui.draft;
      if (['blocked', 'hold'].includes(d.status) && !d.blocked_reason) { const el = document.getElementById('f-reason'); document.getElementById('f-reason-err').hidden = false; el.classList.add('invalid'); el.focus({ preventScroll: true }); el.scrollIntoView({ block: 'center' }); return; }
      S.ui.mode = 'confirm'; S.flash = null; render().then(() => window.scrollTo(0, 0));
    }
    else if (e.target.id === 'rec-form') {
      keepRec();
      const kEl = document.getElementById('r-kind'), kv = kEl ? kEl.value : 'note'; // 화면에 보이는 종류만 보낸다
      const t = S.task, k = t.stages.some((x) => x.key === kv) ? kv : 'note', stage = k !== 'note';
      const num = (x) => (x === '' || x == null ? null : Number(x));
      if (stage && k !== 'impl' && !S.ui.outcome) { S.flash = { type: 'err', title: '결과를 선택해 주세요', lines: ['통과 여부를 고른 뒤 저장할 수 있습니다.'] }; paintFlash(); return; }
      const body = { kind: k, outcome: stage && k !== 'impl' ? S.ui.outcome : null, body: S.ui.body, evidence: S.ui.evidence, criteria_version: S.ui.cv, seen_impl: S.ui.seenImpl || null, rev: S.ui.rev }; // rev: 이 글을 쓰며 보던 업무의 수정 번호
      if (stage && t.track === 'build' && (S.ui.commit || S.ui.tp || S.ui.tt) && ['impl', 'func'].includes(k)) body.proof = { commit: S.ui.commit, test_passed: num(S.ui.tp), test_total: num(S.ui.tt) };
      const shown = e.target.querySelector('input[name="after"]:checked'), toEl = document.getElementById('r-to');
      const after = shown ? shown.value : 'keep'; // 화면에 보이는 선택만 보낸다
      if (['work', 'review'].includes(after) && toEl && t.status !== 'done' && !toEl.value) { document.getElementById('r-to-err').hidden = false; toEl.classList.add('invalid'); toEl.focus({ preventScroll: true }); toEl.scrollIntoView({ block: 'center' }); return; }
      if (['work', 'review'].includes(after) && toEl && t.status !== 'done') { body.handoff = { next_owner_id: toEl.value, next_action: document.getElementById('r-act').value.trim(), purpose: after }; if (after === 'review' && S.ui.reviewKey && S.ui.reviewKey !== 'func') body.handoff.stage = S.ui.reviewKey; }
      save({ method: 'POST', path: `tasks/${t.id}/records`, body });
    }
  });
  document.addEventListener('click', (e) => { document.querySelectorAll('details.viewer[open], details.pop[open]').forEach((v) => { if (!v.contains(e.target)) v.open = false; }); });
  document.addEventListener('keydown', (e) => { if (e.key !== 'Escape') return; document.querySelectorAll('details.viewer[open], details.pop[open]').forEach((v) => { v.open = false; const sm = v.querySelector('summary'); if (sm) sm.focus(); }); });

  // 새로 고쳐도 응답을 못 받은 저장이 있었는지 잊지 않는다.
  if (!DEMO && store.getS('thread.pending')) S.pending = { key: store.getS('thread.pending'), sig: null, op: null };
  navigate();
})();
