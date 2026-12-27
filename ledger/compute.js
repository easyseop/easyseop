// 상태 계산. 파일도 시계도 읽지 않는 순수 함수만 둔다. 상태는 어디에도 저장하지 않는다.
'use strict';

const STATES = ['확인됨', '재확인 필요', '확인 실패', '보고만 있음', '시작 전', '뒤로 미룸', '어긴 기록 있음', '찾지 못함', '확인하지 않음', '취소됨'];
const VALIDITY = { valid: '유효', changed: '이후 변경 있음', old: '이전 기준', unable: '확인 못 함', outrun: '더 새것의 판정이 있음' };
const KINDS = ['요구', '변경', '결정', '질문', '진행 신호', '참고 자료'];
const TYPES = ['제품', '문서', '방식'];
const NEEDS_OUTCOME = new Set(['결정', '질문']);
const NEEDS_ASKS = new Set(['요구', '변경']);
// 만든 쪽의 확인은 확인으로 세지 않는다.
const CHECKERS = ['다른 AI', '소유자', '실제 사용자'];
const VISIT_GAP_HOURS = 3;
// 화면의 두 묶음과 그 안의 구분. 상태를 새로 정하지 않고 STATES를 옮겨 묶기만 한다.
const PLACES = ['완료', '확인 불합격', '확인 전', '미착수', '재확인 필요', '후순위', '규칙'];
const OPEN = ['확인 불합격', '확인 전', '미착수', '재확인 필요'];
// 단계가 끝났다고 보는 기준
const STAGE_RULES = ['결과물', '결정', '완료'];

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
    project: drop({ ...ledger.project, marks: only(ledger.project?.marks), stages: only(ledger.project?.stages) }, 'standing', 'goal'),
    messages,
    asks: (ledger.asks || []).filter((a) => lines.has(a.line)),
    requirements: ledger.requirements
      .map((r) => ({
        ...drop(r, 'cancelled', 'restored', 'previous', 'deferred', 'looked', 'kept'),
        versions: r.versions.filter(seen).map((v) => ({ ...v, // 문체만 고친 것은 뜻이 그대로이므로 어느 때로 보아도 쓴다.
          wording: (v.wording || []).filter((w) => w.style || seen(w)) })),
        reports: only(r.reports), notes: only(r.notes), broken: only(r.broken),
      }))
      .filter((r) => r.versions.length)
      // 그때 아직 이전 것이 아니던 요구를 이어 온 것처럼 보이지 않는다.
      .map((r, _, list) => {
        const past = (id) => list.some((x) => x.id === id && x.previous);
        return { ...r, continues: (r.continues || []).filter(past), pending: (r.pending || []).filter((p) => past(p.id)) };
      }),
    results: ledger.results.filter(seen),
    checks: ledger.checks.filter(seen).map((c) => drop(c, 'now')),
    decisions: ledger.decisions.filter(seen).map((d) => ({ ...drop(d, 'answer', 'previous', 'acted', 'proceeded', 'status'), later: only(d.later) })),
    guesses: only(ledger.guesses).map((g) => drop(g, 'answer')),
    comparisons: only(ledger.comparisons),
    commits: only(ledger.commits),
    past: true,
  };
}

// 확인을 확인한 쪽과 방법마다 한 줄로 세운다. 판이 바뀌어도 줄은 이어진다.
// 뒤 판의 판정이 이기고, 같은 판이면 더 새로운 변경본의 판정이 이긴다.
// 같은 변경본을 두고 판정이 갈리면 나중 것이 이기지 않는다. 엇갈린 채로 둔다.
function standing(checks) {
  const lanes = new Map();
  for (const c of [...checks].sort((a, b) => a.version - b.version || byTarget(a, b))) {
    const key = `${c.who}/${c.aspect}`;
    lanes.set(key, [...(lanes.get(key) || []), c]);
  }
  const heads = [...lanes.values()].map((list) => {
    const end = last(list);
    const same = list.filter((c) => c.commit && c.commit === end.commit && c.version === end.version);
    const torn = same.some((c) => c.verdict !== end.verdict);
    const head = torn ? last(same.filter((c) => c.verdict === '실패')) : end;
    let streak = 0;
    for (const c of [...list].reverse()) { if (c.verdict !== '실패' && !(torn && same.includes(c))) break; if (c.verdict === '실패') streak += 1; }
    return { ...head, streak, torn };
  });
  const pick = (verdict) => heads.filter((c) => c.verdict === verdict).sort(byTime);
  return { heads, failed: pick('실패'), passed: pick('통과') };
}

// 요구 하나가 화면의 어느 묶음에 드는지. 결과물이 있고, 다른 쪽이 확인해 통과했고, 그 뒤 바뀐 것이 없어야 완료다.
function place(r) {
  if (r.rule) return '규칙';
  if (r.state === '뒤로 미룸') return '후순위';
  if (r.state === '확인 실패') return '확인 불합격';
  if (r.state === '재확인 필요' || (r.state === '확인됨' && (r.changedAfter.length || r.fileChanges))) return '재확인 필요';
  if (r.state === '확인됨' && r.built) return '완료';
  return r.state === '보고만 있음' ? '확인 전' : '미착수';
}

const isCancelled = (r) => Boolean(r.cancelled && !(r.restored && ms(r.restored.at) > ms(r.cancelled.at)));

// 이 요구의 결과물이 건드린 파일이 그 확인 뒤에 몇 번 바뀌었는가. 문서도 결과물이므로 파일의 종류를 가리지 않는다.
function laterChanges(mine, commits, check) {
  const files = new Set(commits.filter((c) => mine.some((r) => r.commit === c.commit)).flatMap((c) => c.files));
  return commits.filter((c) => c.commit !== check.commit && ms(c.at) > seenAt(check) && c.files.some((f) => files.has(f))).length;
}

function requirementState(req, results, checks, commits = []) {
  const version = last(req.versions);
  const mine = results.filter((r) => r.reqs.includes(req.id)).sort(byTime);
  const all = checks
    .filter((c) => CHECKERS.includes(c.who))
    .flatMap((c) => c.covers.filter((x) => x.req === req.id).map((x) => ({ ...c, version: x.v, verdict: x.verdict || c.verdict, reason: x.reason || (x.verdict && x.verdict !== c.verdict ? undefined : c.reason), not_seen: x.not_seen || c.not_seen })))
    .sort(byTime);
  const judged = all.filter((c) => c.verdict !== '확인 못 함');
  const { heads, failed, passed } = standing(judged);
  const current = (c) => c.version === version.n;
  // 직접 하신 "아니다"는 판이 바뀌어도 직접 푸실 때까지 실패다. AI의 실패는 앞 판의 것으로 따로 남는다.
  const now = { failed: failed.filter((c) => current(c) || c.who === '소유자'), passed: passed.filter(current) };
  const carried = failed.filter((c) => !now.failed.includes(c));
  const history = all.map((c) => {
    // 무엇을 보고 확인했는지가 기준이다. 확인하는 도중에 바뀐 것도 "이후 변경"이다.
    const after = mine.filter((r) => ms(r.at) > seenAt(c) && !(r.commit && r.commit === c.commit));
    let validity = VALIDITY.valid;
    if (c.verdict === '확인 못 함') validity = VALIDITY.unable;
    else if (c.version !== version.n) validity = VALIDITY.old;
    else if (heads.some((l) => current(l) && l.who === c.who && l.aspect === c.aspect && seenAt(l) > seenAt(c) && ms(l.at) < ms(c.at))) validity = VALIDITY.outrun;
    else if (after.length) validity = VALIDITY.changed;
    return { ...c, validity, after };
  });
  const rich = (c) => c && { ...history.find((h) => h.at === c.at && h.aspect === c.aspect && h.who === c.who && h.verdict === c.verdict), streak: c.streak, torn: c.torn };
  // 앞 판에서 전부 통과했고 새 판은 아무도 보지 않았을 때만 "다시 확인"이다.
  const wasPassed = !now.failed.length && !now.passed.length && !carried.length && passed.length > 0;

  const finished = mine.filter((r) => !(r.partial || []).includes(req.id));
  // 늘 지킬 규칙: 다른 쪽의 확인에서 통과하지 못했으면 그것도 어긴 기록이다. 아무도 찾아보지 않았으면 그렇게 말한다.
  const broken = req.rule ? [...(req.broken || []), ...judged.filter((c) => c.verdict === '실패').map((c) => ({ at: c.at, what: c.reason || '확인에서 통과하지 못했습니다.', by: c.who }))].sort(byTime) : [];
  const clean = req.rule ? last(judged.filter((c) => c.verdict === '통과')) : null;
  const looked = req.looked || (clean ? { at: clean.at, who: clean.who, what: clean.name } : null);
  let state;
  if (isCancelled(req)) state = '취소됨';
  else if (req.rule) state = broken.length ? '어긴 기록 있음' : looked ? '찾지 못함' : '확인하지 않음';
  else if (now.failed.length) state = '확인 실패';
  else if (now.passed.length && !carried.length) state = '확인됨';
  else if (wasPassed) state = '재확인 필요';
  else if (req.deferred) state = '뒤로 미룸';
  else if (finished.length || (req.reports || []).length) state = '보고만 있음';
  else state = '시작 전';

  const decisive = rich(last(now.failed) || last(now.passed) || (state === '재확인 필요' ? last(passed) : null)) || null;
  const since = passed.length ? [...passed].sort(byTarget).pop() : null;
  const between = decisive ? req.versions.filter((v) => v.n > decisive.version) : [];
  return {
    ...req,
    type: req.type || '제품',
    version,
    text: (last(version.wording || []) || version).text,
    older: req.versions.slice(0, -1).reverse(),
    state,
    results: mine,
    built: finished.length > 0 || (req.reports || []).length > 0,
    partialOnly: mine.length > 0 && !finished.length,
    checks: history,
    decisive,
    passes: now.passed.map(rich),
    fails: now.failed.map(rich),
    changedAfter: decisive ? decisive.after : [],
    // 이어 적지 않은 변경도 있다. 같은 파일이 뒤에 바뀐 횟수는 git에서 센다. 파일 단위의 신호일 뿐이다.
    fileChanges: since && ['확인됨', '재확인 필요'].includes(state) ? laterChanges(mine, commits, since) : 0,
    fixedAfterFailure: state === '확인 실패' && now.failed.every((c) => rich(c).after.length > 0),
    streak: Math.max(0, ...now.failed.map((c) => c.streak)),
    carried: carried.map(rich),
    broken,
    looked,
    // 확인이 엇갈리는 두 가지: 확인한 쪽이 다르거나, 같은 변경본을 두고 판정이 다르다.
    split: now.failed.some((c) => c.torn) || (now.failed.length > 0 && now.passed.some((p) => now.failed.every((f) => f.who !== p.who))),
    checkedBy: CHECKERS.filter((w) => now.passed.some((c) => c.who === w) && !now.failed.some((c) => c.who === w)),
    rejectedBy: CHECKERS.filter((w) => now.failed.some((c) => c.who === w)),
    // 통과했어도 그 전에 몇 번 통과하지 못했는지를 지우지 않는다.
    // 순서를 뒤집지 않게, 마지막 통과의 앞에 있던 것만 "그 전까지"로 센다. 직접 하신 "아니다"는 여기에 섞지 않는다.
    failures: judged.filter((c) => c.verdict === '실패' && c.who !== '소유자').length,
    failuresBeforePass: now.passed.length ? judged.filter((c) => c.verdict === '실패' && c.who !== '소유자' && ms(c.at) < ms(last(now.passed).at)).length : 0,
    ownNo: judged.filter((c) => c.verdict === '실패' && c.who === '소유자').length,
    meaningChanged: between.some((v) => v.change === '바꿈'),
    // 기능만 통과한 것을 화면까지 본 것처럼 말하지 않는다.
    screenUnseen: now.passed.length > 0 && !heads.some((c) => current(c) && c.aspect === '화면'),
  };
}

// 시작에서 목표까지의 단계. 원장에는 이름과 기준만 있고 상태는 여기서 계산한다. 끝나지 않은 첫 단계가 현재 단계다.
function stagesOf(ledger, byId) {
  const list = (ledger.project?.stages || []).map((s) => {
    const reqs = (s.reqs || []).map((id) => byId.get(id)).filter((r) => r && r.state !== '취소됨');
    const decision = s.decision ? ledger.decisions.find((d) => d.id === s.decision) : null;
    const all = (ok) => reqs.length > 0 && reqs.every(ok);
    const complete = s.by === '결정' ? Boolean(decision && decision.answer) : s.by === '결과물' ? all((r) => r.built) : all((r) => place(r) === '완료');
    // 앞 단계가 다시 열려도, 이미 시작한 뒤 단계를 예정이라고 하지 않는다.
    const begun = s.by === '결과물' ? reqs.some((r) => r.built) : s.by === '완료' && reqs.some((r) => r.checks.length > 0);
    return { ...s, reqs, decision, complete, begun };
  });
  const current = list.findIndex((s) => !s.complete);
  return { list: list.map((s, i) => ({ ...s, n: i + 1, state: s.complete ? '완료' : i === current || s.begun ? '진행 중' : '예정' })), current: current < 0 ? null : current + 1 };
}

const lastMark = (ledger) => last([...(ledger.project?.marks || [])].sort(byTime)) || null;

// 새로 시작한 뒤에는 이전 것의 결과물과 확인을 지금 요구의 근거로 세지 않는다. 판정이 있던 기록은 이전 방향의 요구에 남는다.
function states(ledger) {
  const mark = lastMark(ledger);
  const fresh = (list) => (mark ? list.filter((x) => ms(x.at) > ms(mark.at)) : list);
  const results = fresh(ledger.results);
  const checks = fresh(ledger.checks);
  return ledger.requirements.map((r) => {
    if (r.previous) return requirementState(r, ledger.results, ledger.checks, ledger.commits);
    const now = requirementState(r, results, checks, ledger.commits);
    // 새로 시작해도 그 전의 실패는 보인다. 지금 상태의 근거로만 쓰지 않는다.
    const all = mark ? requirementState(r, ledger.results, ledger.checks, ledger.commits) : now;
    return { ...now, before: { failures: all.failures - now.failures, ownNo: all.ownNo - now.ownNo } };
  });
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
function changesSince(ledger, active, since, until) {
  const later = (x) => Boolean(x) && ms(x.at) > ms(since) && (!until || ms(x.at) <= ms(until));
  const ids = new Set(active.map((r) => r.id));
  const results = ledger.results.filter((r) => later(r) && r.reqs.some((id) => ids.has(id))).sort(byTime).reverse();
  const isSeen = (r) => ledger.checks.some((c) => CHECKERS.includes(c.who) && seenAt(c) >= ms(r.at) && c.covers.some((x) => r.reqs.includes(x.req)));
  return {
    checks: ledger.checks.filter((c) => later(c) && CHECKERS.includes(c.who)).sort(byTime).reverse(),
    results: results.map((r) => ({ ...r, unseen: !isSeen(r) })),
    answers: ledger.decisions.filter((d) => later(d.answer)),
    // 마지막 말씀으로 더하거나 바꾼 요구도 넣는다.
    requirements: active.filter((r) => ms(r.version.at) >= ms(since) && (!until || ms(r.version.at) <= ms(until))),
  };
}

function compute(full, options = {}) {
  const ledger = cut(full, options.until);
  const all = states(ledger).map((r) => ({ ...r, place: place(r) }));
  const byId = new Map(all.map((r) => [r.id, r]));
  const active = all.filter((r) => !r.previous && r.state !== '취소됨');
  const previous = all.filter((r) => r.previous && r.state !== '취소됨');
  const kept = previous.filter((r) => r.kept);
  const joined = new Set(active.flatMap((r) => r.continues || []).filter((id) => !kept.some((r) => r.id === id)));
  // 이어 가기로 했으나 새 요구의 통과 기준에 다 들어가지 않은 것. 새 요구가 통과해도 이것까지 됐다는 뜻이 아니다.
  const pending = new Set(active.flatMap((r) => (r.pending || []).map((p) => p.id)));

  // 같은 방법의 확인에서 거듭 통과하지 못하면 방식을 바꿀지 묻는다. 여럿이면 한 번에 묻는다.
  const repeated = active.filter((r) => !r.rule && (r.streak >= 2 || r.carried.some((c) => c.streak >= 2)));
  // 이미 여쭌 적이 있으면, 답이 다룬 때보다 뒤에 또 통과하지 못했을 때만 다시 여쭌다.
  const asked = last(ledger.decisions.filter((d) => d.repeated).sort(byTime));
  const settled = asked && (asked.answer ? asked.settled_at || asked.answer.at : null);
  const fresh = repeated.filter((r) => !asked || (settled && [...r.fails, ...r.carried].some((c) => c.streak >= 2 && ms(c.at) > ms(settled))));
  const again = fresh.length ? [{ type: '거듭 실패', id: 'repeated', at: fresh.map((r) => (r.decisive || r.carried[0]).at).sort()[0], requirements: fresh }] : [];
  const open = ledger.decisions.filter((d) => !d.answer && !d.previous && !d.proceeded).sort(byTime).map((d) => ({ type: '결정', ...d }));
  // 순위를 적은 것이 맨 앞이다. 그다음은 답이 없으면 멈추는 것, 거듭 통과하지 못한 것, 답이 없어도 정해진 대로 가는 것 순서
  const waits = (d) => Boolean(d.blocks && !d.if_none);
  const ranked = open.filter((d) => d.rank).sort((a, b) => a.rank - b.rank);
  const others = open.filter((d) => !d.rank);
  const decisions = [...ranked, ...others.filter(waits), ...again, ...others.filter((d) => !waits(d))];

  const messages = [...ledger.messages].sort(byTime);
  const since = messages.length ? last(messages).at : null;
  const mark = lastMark(ledger);
  const wide = mark || (previousVisit(messages, options.gapHours) ? { at: previousVisit(messages, options.gapHours) } : null);

  // 화면에 나오는 어떤 것보다도 이른 기준 시각을 적지 않는다.
  const newest = [full.source?.read_at, ...[...ledger.results, ...ledger.checks, ...ledger.messages].map((x) => x.at)].filter(Boolean).sort((a, b) => ms(a) - ms(b));

  return {
    asOf: options.until || last(newest) || null,
    past: Boolean(ledger.past),
    // 지금 보고 계신 페이지는 하나뿐이다.
    here: last(ledger.results.filter((r) => r.here).sort(byTime)) || null,
    // 직접 "아니다"라고 하신 것 모두. 새로 시작해도, 그 뒤 고쳐도 사라지지 않는다.
    refused: ledger.checks.filter((c) => c.who === '소유자' && c.covers.some((x) => (x.verdict || c.verdict) === '실패')).sort(byTime).reverse(),
    since,
    sinceSaid: last(messages)?.gist || '',
    changes: since ? changesSince(ledger, active, since) : { checks: [], results: [], answers: [], requirements: [] },
    wide: wide && ms(wide.at) < ms(since) ? { ...wide, ...changesSince(ledger, active, wide.at, since) } : null,
    mark,
    requirements: active,
    counts: Object.fromEntries(STATES.map((s) => [s, (s === '취소됨' ? all : active).filter((r) => r.state === s).length])),
    cancelled: all.filter((r) => r.state === '취소됨'),
    previous: {
      all: previous,
      joined: previous.filter((r) => joined.has(r.id) && !pending.has(r.id)),
      pending: previous.filter((r) => pending.has(r.id)),
      kept,
      left: previous.filter((r) => !joined.has(r.id) && !pending.has(r.id) && !r.kept),
    },
    byId,
    places: Object.fromEntries(PLACES.map((p) => [p, active.filter((r) => r.place === p)])),
    goal: ledger.project?.goal || null,
    stages: stagesOf(ledger, byId),
    decisions,
    // 답하신 뒤 어디까지 했는지
    carriedOut: ledger.decisions.filter((d) => d.answer && d.status),
    // 답을 받지 못한 채 AI가 진행한 것
    proceeded: ledger.decisions.filter((d) => d.proceeded && !d.answer),
    // 만들지 않은 쪽이 원문과 견준 가장 최근의 결과. 없으면 견준 적이 없는 것이다.
    comparison: last([...(ledger.comparisons || [])].sort(byTime)) || null,
    // 올리지 못한 변경본의 수. 거슬러 볼 때는 알 수 없다.
    unpushed: ledger.past ? 0 : ledger.unpushed || 0,
    guesses: (ledger.guesses || []).filter((g) => !g.answer),
    // "맞습니까?"에 주신 답. "아니다"도 사라지지 않는다.
    guessAnswers: (ledger.guesses || []).filter((g) => g.answer),
    messages: ledger.messages.length,
    asks: (ledger.asks || []).length,
    kinds: Object.fromEntries(KINDS.map((k) => [k, ledger.messages.filter((m) => m.kind === k).length])),
    unclassified: ledger.messages.filter((m) => !m.kind),
    unlinked: unlinked(ledger),
  };
}

module.exports = { compute, cut, previousVisit, isCancelled, STATES, PLACES, OPEN, STAGE_RULES, VALIDITY, KINDS, TYPES, CHECKERS };
