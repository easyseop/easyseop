// 원장이 앞뒤가 맞는지 본다. 뜻이 맞는지는 볼 수 없다.
'use strict';
const { compute, isCancelled, KINDS, TYPES, CHECKERS, STAGE_RULES, PLACES } = require('./compute');

const VERDICTS = ['통과', '실패', '확인 못 함'];
const LONG = 300;
const SHORT = 60;

function check(ledger) {
  const errors = [];
  const bad = (ok, text) => { if (!ok) errors.push(text); };
  const unique = (list, key, name) => {
    const seen = new Set();
    for (const x of list) { bad(!seen.has(x[key]), `${name} ${x[key]} 이(가) 두 번 나옵니다.`); seen.add(x[key]); }
    return seen;
  };
  const lines = unique(ledger.messages, 'line', '하신 말');
  const reqs = unique(ledger.requirements, 'id', '요구');
  const choices = unique(ledger.decisions, 'id', '결정');
  const reportLines = new Set(ledger.agents.flatMap((a) => a.reports.map((r) => r.line)));
  const said = (line, where) => bad(lines.has(line), `${where}: ${line}번째 줄은 직접 하신 말이 아닙니다.`);
  const time = (t, where) => bad(!Number.isNaN(Date.parse(t)), `${where}: 시각이 없거나 읽을 수 없습니다.`);

  for (const m of ledger.messages) {
    bad(m.kind === null || KINDS.includes(m.kind), `${m.line}번째 줄: 모르는 갈래입니다(${m.kind}).`);
    // 원문이 섞여 들어오지 않게 한다.
    bad(!('text' in m) && JSON.stringify(m).length < LONG, `${m.line}번째 줄: 말의 원문은 원장에 넣지 않습니다.`);
  }

  // 요청 하나하나와 요구의 출처가 양쪽에서 같아야 한다.
  const linked = new Set();
  for (const a of ledger.asks || []) {
    const where = `${a.line}번째 줄의 요청 "${a.what}"`;
    said(a.line, where);
    bad(a.what && a.what.length <= SHORT, `${where}: 요지가 없거나 ${SHORT}자를 넘습니다.`);
    bad(!a.decision || choices.has(a.decision), `${where}: 결정 ${a.decision} 이(가) 없습니다.`);
    for (const id of a.reqs || []) {
      linked.add(`${id}/${a.line}`);
      const r = ledger.requirements.find((q) => q.id === id);
      bad(r, `${where}: 요구 ${id} 이(가) 없습니다.`);
      if (r) bad(r.versions.some((v) => v.lines.includes(a.line)), `${where}: 요구 ${id}의 출처에 이 줄이 없습니다.`);
    }
  }

  for (const r of ledger.requirements) {
    bad(r.versions?.length, `${r.id}: 문장이 없습니다.`);
    bad(!r.type || TYPES.includes(r.type), `${r.id}: 모르는 종류입니다(${r.type}).`);
    (r.versions || []).forEach((v, i) => {
      bad(v.n === i + 1, `${r.id}: 판 번호가 차례대로가 아닙니다.`);
      bad(v.text && v.lines?.length, `${r.id} ${v.n}판: 문장이나 출처가 없습니다.`);
      (v.lines || []).forEach((l) => {
        said(l, r.id);
        bad(linked.has(`${r.id}/${l}`), `${r.id} ${v.n}판: ${l}번째 줄의 어느 요청에서 왔는지 없습니다.`);
      });
      time(v.at, `${r.id} ${v.n}판`);
      bad(i === 0 || v.at > r.versions[i - 1].at, `${r.id} ${v.n}판: 앞 판보다 이릅니다.`);
      bad(i === 0 || ['바꿈', '더함'].includes(v.change), `${r.id} ${v.n}판: 앞 조건을 거두신 것인지(바꿈), 앞 조건에 더하신 것인지(더함) 적어 주세요.`);
    });
    for (const key of ['cancelled', 'restored', 'previous']) if (r[key]) { said(r[key].line, r.id); time(r[key].at, r.id); }
    bad(!r.restored || r.cancelled, `${r.id}: 거두신 적이 없는데 되살렸다고 적혀 있습니다.`);
    bad(!isCancelled(r) || r.versions.every((v) => v.at <= r.cancelled.at), `${r.id}: 거두신 요구에 새 판이 있습니다. 되살리신 것이면 restored 를 적어 주세요.`);
    bad(!(r.broken || []).length || r.rule, `${r.id}: 어긴 기록은 계속 지킬 것에만 적습니다.`);
    (r.broken || []).forEach((b) => { time(b.at, `${r.id}의 어긴 기록`); bad(b.what && b.found, `${r.id}: 무엇을 어겼는지, 어떻게 드러났는지 없습니다.`); bad(!b.decision || choices.has(b.decision), `${r.id}: 결정 ${b.decision} 이(가) 없습니다.`); });
    (r.reports || []).forEach((x) => { time(x.at, `${r.id}의 보고`); bad(x.text, `${r.id}: 무엇이 됐다고 했는지 없습니다.`); });
    bad(!r.deferred || r.deferred.at, `${r.id}: 언제 미뤘는지 없습니다.`);
    (r.continues || []).forEach((id) => {
      const old = ledger.requirements.find((x) => x.id === id);
      bad(old && old.previous, `${r.id}: 이어 온 요구 ${id} 이(가) 이전 방향에 없습니다.`);
    });
    (r.pending || []).forEach((p) => {
      bad((r.continues || []).includes(p.id), `${r.id}: 아직 조건에 넣지 못한 요구 ${p.id} 이(가) 이어 온 요구에 없습니다.`);
      bad(p.what, `${r.id}: ${p.id}의 무엇을 조건에 넣지 못했는지 없습니다.`);
    });
    // 뺀 요구에는 하나하나 까닭이 있어야 하고, 남긴 요구는 지금의 요구로 이어져야 한다.
    if (r.kept) bad(ledger.requirements.some((x) => !x.previous && (x.continues || []).includes(r.id)), `${r.id}: 남기기로 한 요구가 지금의 요구로 이어지지 않았습니다.`);
    else if (r.previous) bad(r.dropped || ledger.requirements.some((x) => (x.continues || []).includes(r.id)), `${r.id}: 이전 요구를 뺀 까닭(dropped)이 없습니다.`);
    bad(!r.looked || (r.rule && r.looked.who && r.looked.what && r.looked.at), `${r.id}: 어긴 기록을 누가, 언제, 무엇에서 찾아봤는지 적어 주세요.`);
  }

  for (const r of ledger.results) {
    const where = `결과물 ${r.commit || r.name}`;
    bad(r.at, `${where}: 변경본이 저장소에 없거나 시각이 없습니다.`);
    bad(r.name && ['문서', '변경'].includes(r.kind), `${where}: 이름이나 종류가 없습니다.`);
    r.reqs.forEach((id) => bad(reqs.has(id), `${where}: 요구 ${id} 이(가) 없습니다.`));
    bad(r.commit || !r.saved_as, `${where}: 이미 변경본 ${r.saved_as}(으)로 저장됐는데 적혀 있지 않습니다. at 대신 commit 을 적어 주세요.`);
    (r.partial || []).forEach((id) => bad(r.reqs.includes(id), `${where}: 일부만 된 요구 ${id} 이(가) 결과물의 요구에 없습니다.`));
  }

  // 새로 시작한 때는 직접 하신 말에서만 나온다. 아니면 실패가 말없이 옛것이 된다.
  for (const m of ledger.project?.marks || []) {
    const from = ledger.messages.find((x) => x.line === m.line);
    bad(from, `새로 시작한 때(${m.at || '시각 없음'}): 새로 시작하라고 직접 하신 말의 줄(line)이 없습니다.`);
    if (from) bad(Date.parse(m.at) === Date.parse(from.at), `새로 시작한 때: 시각이 ${m.line}번째 줄의 말씀과 다릅니다.`);
  }
  const goal = ledger.project?.goal;
  if (goal) { time(goal.at, '목표'); bad(goal.text, '목표: 문장이 없습니다.'); }
  // 단계의 상태는 계산한다. 원장에는 이름, 끝나는 기준, 속한 요구만 적는다.
  const stages = ledger.project?.stages || [];
  unique(stages, 'id', '단계');
  for (const s of stages) {
    const where = `단계 ${s.name || s.id}`;
    time(s.at, where);
    bad(s.name && STAGE_RULES.includes(s.by), `${where}: 이름이나 끝나는 기준(${STAGE_RULES.join(', ')})이 없습니다.`);
    bad(!('state' in s), `${where}: 상태는 적지 않습니다. 계산합니다.`);
    (s.reqs || []).forEach((id) => bad(reqs.has(id), `${where}: 요구 ${id} 이(가) 없습니다.`));
    bad(s.by === '결정' ? choices.has(s.decision) : s.reqs?.length, `${where}: 기준이 되는 결정이나 요구가 없습니다.`);
  }
  if (stages.length) {
    const placed = new Set(stages.flatMap((s) => s.reqs || []));
    for (const r of ledger.requirements) bad(r.rule || r.previous || isCancelled(r) || placed.has(r.id), `${r.id}: 어느 단계에도 속하지 않았습니다.`);
  }
  const mark = [...(ledger.project?.marks || [])].map((m) => m.at).sort().pop();
  for (const c of ledger.checks) {
    const where = `확인 기록 ${c.name}`;
    time(c.at, where);
    bad(CHECKERS.includes(c.who), `${where}: 확인한 쪽을 알 수 없습니다.`);
    bad(VERDICTS.includes(c.verdict), `${where}: 판정이 없습니다.`);
    bad(c.commit ? c.commit_at : c.no_commit || c.who === '소유자', `${where}: 확인한 변경본이 없습니다.`);
    bad(!c.commit_at || c.commit_at <= c.at, `${where}: 변경본이 확인보다 늦습니다.`);
    // 직접 확인하신 것은 직접 하신 말에서만 나온다. AI의 보고를 직접 확인으로 적지 못한다.
    if (c.who === '소유자') bad(c.source && lines.has(c.source.line), `${where}: 직접 하신 말에서 나온 것이 아닙니다.`);
    else bad(c.source && (c.source.document || reportLines.has(c.source.line)), `${where}: 판정이 적힌 곳을 찾을 수 없습니다.`);
    bad(c.covers?.length, `${where}: 어느 요구를 확인했는지 없습니다.`);
    (c.covers || []).forEach((x) => {
      const r = ledger.requirements.find((q) => q.id === x.req);
      const v = r && r.versions.find((q) => q.n === x.v);
      bad(v, `${where}: 요구 ${x.req}의 ${x.v}판이 없습니다.`);
      // 통과는 무엇을 보지 않았는지와 함께 적는다. 이 규칙이 생기기 전의 기록은 화면이 "적혀 있지 않음"이라고 말한다.
      const passes = (x.verdict || c.verdict) === '통과' && c.who !== '소유자';
      bad(!passes || !mark || c.at <= mark || (x.not_seen || []).length, `${where}: 요구 ${x.req}의 통과에 보지 않은 것이 적혀 있지 않습니다(not_seen).`);
      if (v) bad(v.at <= c.at, `${where}: 요구 ${x.req}의 ${x.v}판보다 먼저 확인했습니다.`);
    });
  }

  for (const d of ledger.decisions) {
    const where = `결정 ${d.id}`;
    time(d.at, where);
    bad(d.question, `${where}: 질문이 없습니다.`);
    bad((d.options || []).length >= 2 && d.options.every((o) => o.name && o.effect), `${where}: 고르실 답과 각각의 결과가 없습니다.`);
    bad((d.options || []).some((o) => o.name === d.recommended) && d.why, `${where}: 권하는 답이나 까닭이 없습니다.`);
    bad(d.name, `${where}: 답하실 때 부를 짧은 이름이 없습니다.`);
    bad(!d.answer || (d.options || []).some((o) => o.name === d.answer.choice), `${where}: 답(${d.answer?.choice || '없음'})이 고르실 답 가운데 없습니다. answer.choice 에 선택지의 이름을 적어 주세요.`);
    bad(!d.proceeded || (d.proceeded.at && d.proceeded.text), `${where}: 답 없이 언제 무엇을 했는지 없습니다.`);
    if (d.answer) { said(d.answer.line, where); bad(d.answer.at > d.at, `${where}: 답이 질문보다 이릅니다.`); }
    (d.later || []).forEach((a) => said(a.line, where));
    bad(!d.status || (d.answer && d.status.at && d.status.text), `${where}: 진행 상황에는 답과 시각, 문장이 있어야 합니다.`);
  }
  const guesses = unique(ledger.guesses || [], 'id', '짐작한 것');
  for (const g of ledger.guesses || []) {
    time(g.at, '짐작한 것');
    bad(g.id && g.text, '짐작한 것에 id 나 문장이 없습니다.');
    if (g.ended) said(g.ended.line, '짐작한 것');
    if (g.answer) { said(g.answer.line, '짐작한 것'); time(g.answer.at, '짐작한 것의 답'); bad(['맞다', '아니다'].includes(g.answer.choice), `짐작한 것 "${g.text}": 답은 맞다, 아니다 가운데 하나입니다.`); }
  }
  for (const s of ledger.shown || []) bad(guesses.has(s.id), `여쭌 짐작 "${s.text}"이(가) 답 기록 없이 사라졌습니다. guesses.jsonl 에 되돌리고 answer 를 적어 주세요.`);

  const standing = ledger.project?.standing;
  if (standing) bad(standing.text && !ledger.checks.some((c) => c.target === ledger.project.page && c.at > standing.at), '이 페이지를 확인한 기록이 더 생겼습니다. project.json 의 standing 을 고쳐 주세요.');

  for (const x of ledger.comparisons || []) {
    time(x.at, '원문과 견준 결과');
    bad(CHECKERS.includes(x.who) && x.asks > 0 && x.missing >= 0 && x.source, '원문과 견준 결과에 견준 쪽, 견준 수, 빠진 수, 출처가 있어야 합니다.');
  }

  const out = [];
  if (!errors.length) {
    const m = compute(ledger);
    const pairs = (o) => Object.entries(o).filter(([, n]) => n).map(([k, n]) => `${k} ${n}건`).join(', ');
    const byType = (list) => TYPES.map((t) => `${t} ${list.filter((r) => r.type === t).length}건`).join(', ');
    out.push(
      `하신 말 ${m.messages}건: ${pairs(m.kinds)}, 갈래 없음 ${m.unclassified.length}건`,
      `뽑은 요청 ${m.asks}건, 어디에도 이어지지 않은 요청 ${m.unlinked.asks.length}건, 요청을 뽑지 않았거나 답이 없는 말 ${m.unlinked.messages.length}건`,
      '  (AI가 요청으로 알아본 것만 센 수입니다. 알아보지 못한 요청은 나오지 않습니다.)',
      `지금의 요구 ${m.requirements.length}건(${byType(m.requirements)}): ${pairs(m.counts)}`,
      `화면의 묶음: ${PLACES.map((p) => `${p} ${m.places[p].length}건`).join(', ')}`,
      ...(m.stages.list.length ? [`단계: ${m.stages.list.map((x) => `${x.name} ${x.state}`).join(', ')}`] : []),
      `이전 방향의 요구 ${m.previous.all.length}건: 새 요구에 합친 것 ${m.previous.joined.length}건, 합쳤으나 확인할 기준을 정하지 못한 것 ${m.previous.pending.length}건, 따로 남긴 것 ${m.previous.kept.length}건, 뺀 것 ${m.previous.left.length}건`,
      `결과물 ${ledger.results.length}건, 확인 기록 ${ledger.checks.length}건, 결정 ${ledger.decisions.length}건(답 없이 열린 것 ${m.decisions.length}건, 답 없이 AI가 진행한 것 ${m.proceeded.length}건), AI가 짐작한 것 ${m.guesses.length}가지`,
    );
  }
  return { errors, lines: out };
}

module.exports = { check };
