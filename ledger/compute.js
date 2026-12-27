// 상태 계산. 파일도 시계도 읽지 않는 순수 함수만 둔다. 상태는 어디에도 저장하지 않는다.
'use strict';

const STATES = ['확인됨', '재확인 필요', '확인 실패', '보고만 있음', '시작 전', '뒤로 미룸', '지키는 중', '어긴 기록 있음', '취소됨'];
const VALIDITY = { valid: '유효', changed: '이후 변경 있음', old: '이전 기준', unable: '확인 못 함', outrun: '더 새것의 판정이 있음' };
const KINDS = ['요구', '변경', '결정', '질문', '진행 신호', '참고 자료'];
const TYPES = ['제품', '문서', '방식'];
const NEEDS_OUTCOME = new Set(['결정', '질문']);
const NEEDS_ASKS = new Set(['요구', '변경']);
// 만든 쪽의 확인은 확인으로 세지 않는다.
const CHECKERS = ['다른 AI', '소유자', '실제 사용자'];
const VISIT_GAP_HOURS = 3;

const ms = (t) => Date.parse(t);
const byTime = (a, b) => ms(a.at) - ms(b.at);
const last = (list) => list[list.length - 1];
// 확인이 무엇을 보았는지의 시각. 변경본이 없으면 확인한 시각으로 본다.
const seenAt = (c) => ms(c.commit_at || c.at);
const byTarget = (a, b) => seenAt(a) - seenAt(b) || byTime(a, b);

// until 이후의 기록을 없던 것으로 한다.
function cut(ledger, until) {
  if (!until) return ledger;
  const limit = ms(until);
  const seen = (x) => Boolean(x && x.at) && ms(x.at) <= limit;
  const only = (list) => (list || []).filter(seen);
  const drop = (o, ...keys) => { const c = { ...o }; for (const k of keys) if (c[k] && !seen(c[k])) delete c[k]; return c; };
  const messages = ledger.messages.filter(seen).map((m) => drop(m, 'outcome'));
  const lines = new Set(messages.map((m) => m.line));
  return {
    ...ledger,
    project: { ...ledger.project, marks: only(ledger.project?.marks) },
    messages,
    asks: (ledger.asks || []).filter((a) => lines.has(a.line)),
    requirements: ledger.requirements
      .map((r) => ({
        ...drop(r, 'cancelled', 'restored', 'previous', 'deferred'),
        versions: r.versions.filter(seen).map((v) => ({ ...v, wording: only(v.wording) })),
        reports: only(r.reports), notes: only(r.notes), broken: only(r.broken),
      }))
      .filter((r) => r.versions.length),
    results: ledger.results.filter(seen),
    checks: ledger.checks.filter(seen),
    decisions: ledger.decisions.filter(seen).map((d) => ({ ...drop(d, 'answer', 'previous', 'acted'), later: only(d.later) })),
    guesses: only(ledger.guesses).map((g) => drop(g, 'answer')),
  };
}

// 한 판에 대한 확인을 확인한 쪽과 방법마다 따로 본다.
// 더 새로운 변경본의 판정이 이기고, 같은 변경본이면 나중 판정이 이긴다.
// 확인한 쪽이 다르면 서로의 판정을 덮지 않는다. 직접 하신 "아니다"는 직접 푸실 때까지 남는다.
function standing(checks) {
  const tracks = new Map();
  for (const c of [...checks].sort(byTarget)) {
    const key = `${c.who}/${c.aspect}`;
    tracks.set(key, [...(tracks.get(key) || []), c]);
  }
  const latest = [...tracks.values()].map(last);
  const failed = latest.filter((c) => c.verdict === '실패').sort(byTime);
  const passed = latest.filter((c) => c.verdict === '통과').sort(byTime);
  let streak = 0;
  for (const list of tracks.values()) {
    let n = 0;
    for (const c of [...list].reverse()) { if (c.verdict !== '실패') break; n += 1; }
    streak = Math.max(streak, n);
  }
  const passedBy = CHECKERS.filter((w) => passed.some((c) => c.who === w) && !failed.some((c) => c.who === w));
  const failedBy = CHECKERS.filter((w) => failed.some((c) => c.who === w));
  return { latest, failed, passed, streak, passedBy, failedBy, split: passedBy.length > 0 && failedBy.length > 0, failures: checks.filter((c) => c.verdict === '실패').length };
}

const isCancelled = (r) => Boolean(r.cancelled && !(r.restored && ms(r.restored.at) > ms(r.cancelled.at)));

function requirementState(req, results, checks) {
  const version = last(req.versions);
  const mine = results.filter((r) => r.reqs.includes(req.id)).sort(byTime);
  const all = checks
    .filter((c) => CHECKERS.includes(c.who))
    .flatMap((c) => c.covers.filter((x) => x.req === req.id).map((x) => ({ ...c, version: x.v, verdict: x.verdict || c.verdict, reason: x.reason || c.reason })))
    .sort(byTime);
  const judged = all.filter((c) => c.verdict !== '확인 못 함');
  const now = standing(judged.filter((c) => c.version === version.n));
  const history = all.map((c) => {
    // 무엇을 보고 확인했는지가 기준이다. 확인하는 도중에 바뀐 것도 "이후 변경"이다.
    const after = mine.filter((r) => ms(r.at) > seenAt(c) && !(r.commit && r.commit === c.commit));
    let validity = VALIDITY.valid;
    if (c.verdict === '확인 못 함') validity = VALIDITY.unable;
    else if (c.version !== version.n) validity = VALIDITY.old;
    else if (now.latest.some((l) => l.who === c.who && l.aspect === c.aspect && seenAt(l) > seenAt(c) && ms(l.at) < ms(c.at))) validity = VALIDITY.outrun;
    else if (after.length) validity = VALIDITY.changed;
    return { ...c, validity, after };
  });
  const rich = (c) => c && history.find((h) => h.at === c.at && h.aspect === c.aspect && h.who === c.who);

  // 판정이 있었던 가장 가까운 앞 판. 그 판이 전체로 통과였는지 실패였는지를 본다.
  const beforeN = last(judged.filter((c) => c.version !== version.n).map((c) => c.version).sort((a, b) => a - b));
  const before = beforeN === undefined ? null : standing(judged.filter((c) => c.version === beforeN));
  const untouched = !now.latest.length;
  const wasPassed = untouched && before && before.passed.length > 0 && !before.failed.length;
  // 뜻이 바뀌어도 앞 판의 실패를 지우지 않는다.
  const carried = untouched && before && before.failed.length ? { failures: before.failures, streak: before.streak, by: before.failedBy, check: rich(last(before.failed)) } : null;

  const finished = mine.filter((r) => !(r.partial || []).includes(req.id));
  let state;
  if (isCancelled(req)) state = '취소됨';
  else if (req.rule) state = (req.broken || []).length ? '어긴 기록 있음' : '지키는 중';
  else if (now.failed.length) state = '확인 실패';
  else if (now.passed.length) state = '확인됨';
  else if (wasPassed) state = '재확인 필요';
  else if (req.deferred) state = '뒤로 미룸';
  else if (finished.length || (req.reports || []).length) state = '보고만 있음';
  else state = '시작 전';

  const decisive = rich(last(now.failed) || last(now.passed) || (state === '재확인 필요' ? last(before.passed) : null)) || null;
  return {
    ...req,
    type: req.type || '제품',
    version,
    text: (last(version.wording || []) || version).text,
    older: req.versions.slice(0, -1).reverse(),
    state,
    results: mine,
    partialOnly: mine.length > 0 && !finished.length,
    checks: history,
    decisive,
    passes: now.passed.map(rich),
    fails: now.failed.map(rich),
    changedAfter: decisive ? decisive.after : [],
    fixedAfterFailure: state === '확인 실패' && now.failed.every((c) => rich(c).after.length > 0),
    failures: now.failed.length ? now.streak : 0,
    carried,
    split: now.split,
    checkedBy: now.passedBy,
    rejectedBy: now.failedBy,
    // 기능만 통과한 것을 화면까지 본 것처럼 말하지 않는다.
    screenUnseen: now.passed.length > 0 && !now.latest.some((c) => c.aspect === '화면'),
  };
}

const lastMark = (ledger) => last([...(ledger.project?.marks || [])].sort(byTime)) || null;

// 새로 시작한 뒤에는 이전 것의 결과물과 확인을 지금 요구의 근거로 세지 않는다. 판정이 있던 기록은 이전 방향의 요구에 남는다.
function states(ledger) {
  const mark = lastMark(ledger);
  const fresh = (list) => (mark ? list.filter((x) => ms(x.at) > ms(mark.at)) : list);
  const results = fresh(ledger.results);
  const checks = fresh(ledger.checks);
  return ledger.requirements.map((r) => (r.previous ? requirementState(r, ledger.results, ledger.checks) : requirementState(r, results, checks)));
}

// 요청 하나하나가 어디에 이어졌는지 본다. 말 한 건에 요청이 여럿이면 따로 센다.
const askLinked = (a) => Boolean((a.reqs && a.reqs.length) || a.decision || a.outcome);
function unlinked(ledger) {
  const asks = ledger.asks || [];
  const withAsks = new Set(asks.map((a) => a.line));
  const answered = new Set(ledger.decisions.flatMap((d) => [d.answer, ...(d.later || [])].filter(Boolean).map((a) => a.line)));
  const at = new Map(ledger.messages.map((m) => [m.line, m]));
  return {
    asks: asks.filter((a) => !askLinked(a)).map((a) => ({ ...a, at: at.get(a.line)?.at })),
    // 요구라고 나눴으나 요청을 하나도 뽑지 않은 말, 답이나 반영이 없는 질문과 결정
    messages: ledger.messages.filter((m) => (NEEDS_ASKS.has(m.kind) && !withAsks.has(m.line)) || (NEEDS_OUTCOME.has(m.kind) && !withAsks.has(m.line) && !answered.has(m.line) && !m.outcome)),
  };
}

// 바로 전 방문의 마지막 말. 몇 분 간격으로 이어 보낸 말은 한 번의 방문이다.
function previousVisit(messages, gapHours = VISIT_GAP_HOURS) {
  const list = [...messages].sort(byTime);
  for (let i = list.length - 1; i > 0; i -= 1) {
    if (ms(list[i].at) - ms(list[i - 1].at) >= gapHours * 3600e3) return list[i - 1].at;
  }
  return null;
}

// since 뒤에 AI 쪽에서 달라진 것. 직접 하신 말과 답은 달라진 것에 넣지 않고 따로 돌려준다.
function changesSince(ledger, active, since) {
  const later = (x) => Boolean(x) && ms(x.at) > ms(since);
  const ids = new Set(active.map((r) => r.id));
  const results = ledger.results.filter((r) => later(r) && r.reqs.some((id) => ids.has(id))).sort(byTime).reverse();
  const isSeen = (r) => ledger.checks.some((c) => CHECKERS.includes(c.who) && seenAt(c) >= ms(r.at) && c.covers.some((x) => r.reqs.includes(x.req)));
  return {
    checks: ledger.checks.filter((c) => later(c) && CHECKERS.includes(c.who)).sort(byTime).reverse(),
    results: results.map((r) => ({ ...r, unseen: !isSeen(r) })),
    answers: ledger.decisions.filter((d) => later(d.answer)),
    requirements: active.filter((r) => later(r.version)),
  };
}

function compute(full, options = {}) {
  const ledger = cut(full, options.until);
  const all = states(ledger);
  const active = all.filter((r) => !r.previous && r.state !== '취소됨');
  const previous = all.filter((r) => r.previous && r.state !== '취소됨');
  const continued = new Set(active.flatMap((r) => r.continues || []));

  // 같은 방법의 확인에서 거듭 통과하지 못하면 방식을 바꿀지 묻는다. 여럿이면 한 번에 묻는다.
  const repeated = active.filter((r) => r.failures >= 2 || (r.carried && r.carried.streak >= 2));
  const again = repeated.length ? [{ type: '거듭 실패', id: 'repeated', at: repeated.map((r) => (r.decisive || r.carried.check).at).sort()[0], requirements: repeated }] : [];
  const open = ledger.decisions.filter((d) => !d.answer && !d.previous).sort(byTime).map((d) => ({ type: '결정', ...d }));
  // 답이 없으면 멈추는 것, 거듭 통과하지 못한 것, 답이 없어도 정해진 대로 가는 것 순서
  const waits = (d) => Boolean(d.blocks && !d.if_none);
  const decisions = [...open.filter(waits), ...again, ...open.filter((d) => !waits(d))];

  const messages = [...ledger.messages].sort(byTime);
  const since = messages.length ? last(messages).at : null;
  const mark = lastMark(ledger);
  const wide = mark || (previousVisit(messages, options.gapHours) ? { at: previousVisit(messages, options.gapHours) } : null);

  return {
    asOf: options.until || full.source?.read_at || null,
    since,
    changes: since ? changesSince(ledger, active, since) : { checks: [], results: [], answers: [], requirements: [] },
    wide: wide && ms(wide.at) < ms(since) ? { ...wide, ...changesSince(ledger, active, wide.at) } : null,
    mark,
    requirements: active,
    counts: Object.fromEntries(STATES.map((s) => [s, (s === '취소됨' ? all : active).filter((r) => r.state === s).length])),
    cancelled: all.filter((r) => r.state === '취소됨'),
    previous: { all: previous, continued: previous.filter((r) => continued.has(r.id)), left: previous.filter((r) => !continued.has(r.id)) },
    byId: new Map(all.map((r) => [r.id, r])),
    decisions,
    guesses: (ledger.guesses || []).filter((g) => !g.answer),
    messages: ledger.messages.length,
    asks: (ledger.asks || []).length,
    kinds: Object.fromEntries(KINDS.map((k) => [k, ledger.messages.filter((m) => m.kind === k).length])),
    unclassified: ledger.messages.filter((m) => !m.kind),
    unlinked: unlinked(ledger),
  };
}

module.exports = { compute, cut, previousVisit, isCancelled, STATES, VALIDITY, KINDS, TYPES, CHECKERS };
