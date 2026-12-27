// 상태 계산. 파일도 시계도 읽지 않는 순수 함수만 둔다. 상태는 어디에도 저장하지 않는다.
'use strict';

const STATES = ['확인 실패', '재확인 필요', '보고만 있음', '시작 전', '확인됨', '취소됨'];
const VALIDITY = { valid: '유효', changed: '이후 변경 있음', old: '이전 기준', unable: '확인 못 함' };
const KINDS = ['요구', '변경', '결정', '질문', '진행 신호', '참고 자료'];
const NEEDS_OUTCOME = new Set(['요구', '변경', '결정', '질문']);
// 만든 쪽의 확인은 확인으로 세지 않는다.
const CHECKERS = ['다른 AI', '소유자', '실제 사용자'];
const VISIT_GAP_HOURS = 3;

const ms = (t) => Date.parse(t);
const byTime = (a, b) => ms(a.at) - ms(b.at);
const last = (list) => list[list.length - 1];

// until 이후의 기록을 없던 것으로 한다.
function cut(ledger, until) {
  if (!until) return ledger;
  const limit = ms(until);
  const seen = (x) => Boolean(x && x.at) && ms(x.at) <= limit;
  const drop = (o, key) => { const c = { ...o }; if (c[key] && !seen(c[key])) delete c[key]; return c; };
  return {
    ...ledger,
    messages: ledger.messages.filter(seen).map((m) => drop(m, 'outcome')),
    requirements: ledger.requirements
      .map((r) => ({ ...drop(drop(r, 'cancelled'), 'previous'), versions: r.versions.filter(seen).map((v) => ({ ...v, wording: (v.wording || []).filter(seen) })), reports: (r.reports || []).filter(seen), notes: (r.notes || []).filter(seen) }))
      .filter((r) => r.versions.length),
    results: ledger.results.filter(seen),
    checks: ledger.checks.filter(seen),
    decisions: ledger.decisions.filter(seen).map((d) => drop(drop(d, 'answer'), 'previous')),
  };
}

function requirementState(req, results, checks) {
  const version = last(req.versions);
  const mine = results.filter((r) => r.reqs.includes(req.id)).sort(byTime);
  const history = checks
    .filter((c) => CHECKERS.includes(c.who))
    .flatMap((c) => c.covers.filter((x) => x.req === req.id).map((x) => ({ ...c, version: x.v, verdict: x.verdict || c.verdict, reason: x.reason || c.reason })))
    .sort(byTime)
    .map((c) => {
      // 무엇을 보고 확인했는지가 기준이다. 확인하는 도중에 바뀐 것도 "이후 변경"이다.
      const base = ms(c.commit_at || c.at);
      const after = mine.filter((r) => ms(r.at) > base && !(r.commit && r.commit === c.commit));
      let validity = VALIDITY.valid;
      if (c.verdict === '확인 못 함') validity = VALIDITY.unable;
      else if (c.version !== version.n) validity = VALIDITY.old;
      else if (after.length) validity = VALIDITY.changed;
      return { ...c, validity, after };
    });

  const judged = history.filter((c) => c.verdict !== '확인 못 함');
  const current = judged.filter((c) => c.version === version.n);
  // 확인 방법(기능, 화면)마다 마지막 판정을 본다. 화면 확인의 통과가 기능 확인의 실패를 덮지 않게 한다.
  const latest = [...new Map(current.map((c) => [c.aspect, c])).values()];
  const failed = latest.filter((c) => c.verdict === '실패').sort(byTime);
  const passed = latest.filter((c) => c.verdict === '통과').sort(byTime);
  const older = last(judged.filter((c) => c.version !== version.n));

  let state;
  if (req.cancelled) state = '취소됨';
  else if (failed.length) state = '확인 실패';
  else if (passed.length) state = '확인됨';
  else if (older && older.verdict === '통과') state = '재확인 필요';
  else if (mine.length || (req.reports || []).length) state = '보고만 있음';
  else state = '시작 전';

  let failures = 0;
  for (const f of failed) {
    let n = 0;
    for (const c of current.filter((x) => x.aspect === f.aspect).reverse()) { if (c.verdict !== '실패') break; n += 1; }
    failures = Math.max(failures, n);
  }
  const decisive = last(failed) || last(passed) || (state === '재확인 필요' ? older : null);
  return {
    ...req,
    version,
    text: (last(version.wording || []) || version).text,
    older: req.versions.slice(0, -1).reverse(),
    state,
    results: mine,
    checks: history,
    decisive,
    changedAfter: decisive ? decisive.after : [],
    fixedAfterFailure: state === '확인 실패' && last(failed).after.length > 0,
    failures,
    resultAfterVersion: mine.some((r) => ms(r.at) >= ms(version.at)),
    checkedBy: CHECKERS.filter((w) => current.some((c) => c.who === w && c.verdict !== '확인 못 함')),
  };
}

const states = (ledger) => ledger.requirements.map((r) => requirementState(r, ledger.results, ledger.checks));

// 갈래가 있는 말 가운데, 요구·결정·답 어디에도 이어지지 않은 것
function unhandled(ledger) {
  const linked = new Set([
    ...ledger.requirements.flatMap((r) => r.versions.flatMap((v) => v.lines)),
    ...ledger.requirements.flatMap((r) => [r.cancelled, r.previous].filter(Boolean).map((x) => x.line)),
    ...ledger.decisions.filter((d) => d.answer).map((d) => d.answer.line),
  ]);
  return ledger.messages.filter((m) => NEEDS_OUTCOME.has(m.kind) && !linked.has(m.line) && !m.outcome);
}

// 마지막 방문의 첫 말보다 앞선, 바로 전 방문의 마지막 말. 몇 분 간격으로 이어 보낸 말은 한 번의 방문이다.
function previousVisit(messages, gapHours = VISIT_GAP_HOURS) {
  const list = [...messages].sort(byTime);
  for (let i = list.length - 1; i > 0; i -= 1) {
    if (ms(list[i].at) - ms(list[i - 1].at) >= gapHours * 3600e3) return list[i - 1].at;
  }
  return null;
}

function compute(full, options = {}) {
  const ledger = cut(full, options.until);
  const all = states(ledger);
  const active = all.filter((r) => !r.previous && r.state !== '취소됨');
  const previous = all.filter((r) => r.previous);
  const continued = new Set(active.flatMap((r) => r.continues || []));

  // 같은 요구가 같은 방법의 확인에서 거듭 실패하면 방식을 바꿀지 묻는다.
  const repeated = active.filter((r) => r.failures >= 2).map((r) => ({ type: '거듭 실패', id: `fail:${r.id}`, at: r.decisive.at, requirement: r }));
  const open = ledger.decisions.filter((d) => !d.answer && !d.previous).sort(byTime).map((d) => ({ type: '결정', ...d }));
  // 답이 없으면 멈추는 것, 거듭 실패한 것, 답이 없어도 정해진 대로 가는 것 순서
  const decisions = [...open.filter((d) => d.blocks && !d.if_none), ...repeated, ...open.filter((d) => !(d.blocks && !d.if_none))];

  const since = previousVisit(ledger.messages, options.gapHours);
  const later = (x) => since && ms(x.at) > ms(since);
  const before = since ? new Map(states(cut(ledger, since)).map((r) => [r.id, r])) : new Map();
  const ids = new Set(active.map((r) => r.id));
  const changes = {
    checks: ledger.checks.filter((c) => later(c) && CHECKERS.includes(c.who)),
    results: ledger.results.filter((r) => later(r) && r.reqs.some((id) => ids.has(id))).sort(byTime).reverse(),
    answers: ledger.decisions.filter((d) => d.answer && later(d.answer)),
    requirements: active.filter((r) => later(r.version)),
    states: active.filter((r) => before.has(r.id) && before.get(r.id).state !== r.state).map((r) => ({ requirement: r, from: before.get(r.id).state, to: r.state })),
  };

  // 소유자가 직접 볼 것은 하나만 고른다.
  const newest = (list) => [...list].sort((a, b) => ms(last(b.results).at) - ms(last(a.results).at))[0];
  const unchecked = active.filter((r) => r.fixedAfterFailure);
  const offered = active.filter((r) => r.owner_look && r.results.length && !r.checkedBy.includes('소유자'));
  let look = null;
  if (unchecked.length) look = { why: '고친 뒤 미확인', requirement: newest(unchecked) };
  else if (offered.length) look = { why: '직접 볼 결과', requirement: newest(offered) };

  return {
    asOf: options.until || full.source?.read_at || null,
    since,
    requirements: active,
    counts: Object.fromEntries(STATES.map((s) => [s, (s === '취소됨' ? all.filter((r) => !r.previous) : active).filter((r) => r.state === s).length])),
    cancelled: all.filter((r) => !r.previous && r.state === '취소됨'),
    previous: { all: previous, continued: previous.filter((r) => continued.has(r.id)), left: previous.filter((r) => !continued.has(r.id)) },
    byId: new Map(all.map((r) => [r.id, r])),
    decisions,
    changes,
    look,
    messages: ledger.messages.length,
    kinds: Object.fromEntries(KINDS.map((k) => [k, ledger.messages.filter((m) => m.kind === k).length])),
    unclassified: ledger.messages.filter((m) => !m.kind),
    unhandled: unhandled(ledger),
  };
}

module.exports = { compute, cut, previousVisit, STATES, VALIDITY, KINDS, CHECKERS };
