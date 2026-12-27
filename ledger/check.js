// 원장이 앞뒤가 맞는지 본다. 뜻이 맞는지는 볼 수 없다.
'use strict';
const { compute, KINDS, CHECKERS } = require('./compute');

const VERDICTS = ['통과', '실패', '확인 못 함'];
const LONG = 300;

function check(ledger) {
  const errors = [];
  const bad = (ok, text) => { if (!ok) errors.push(text); };
  const unique = (list, key, name) => {
    const seen = new Set();
    for (const x of list) { bad(!seen.has(x[key]), `${name} ${x[key]} 이(가) 두 번 나옵니다.`); seen.add(x[key]); }
    return seen;
  };
  const lines = unique(ledger.messages, 'line', '소유자의 말');
  const reqs = unique(ledger.requirements, 'id', '요구');
  unique(ledger.decisions, 'id', '결정');
  const reportLines = new Set(ledger.agents.flatMap((a) => a.reports.map((r) => r.line)));
  const said = (line, where) => bad(lines.has(line), `${where}: ${line}번째 줄은 소유자의 말이 아닙니다.`);
  const time = (t, where) => bad(!Number.isNaN(Date.parse(t)), `${where}: 시각이 없거나 읽을 수 없습니다.`);

  for (const m of ledger.messages) {
    bad(m.kind === null || KINDS.includes(m.kind), `${m.line}번째 줄: 모르는 갈래입니다(${m.kind}).`);
    // 원문이 섞여 들어오지 않게 한다.
    bad(!('text' in m) && JSON.stringify(m).length < LONG, `${m.line}번째 줄: 말의 원문은 원장에 넣지 않습니다.`);
  }
  for (const r of ledger.requirements) {
    bad(r.versions?.length, `${r.id}: 문장이 없습니다.`);
    (r.versions || []).forEach((v, i) => {
      bad(v.n === i + 1, `${r.id}: 판 번호가 차례대로가 아닙니다.`);
      bad(v.text && v.lines?.length, `${r.id} ${v.n}판: 문장이나 출처가 없습니다.`);
      (v.lines || []).forEach((l) => said(l, r.id));
      time(v.at, `${r.id} ${v.n}판`);
      bad(i === 0 || v.at > r.versions[i - 1].at, `${r.id} ${v.n}판: 앞 판보다 이릅니다.`);
    });
    for (const key of ['cancelled', 'previous']) if (r[key]) { said(r[key].line, r.id); time(r[key].at, r.id); }
    (r.continues || []).forEach((id) => {
      const old = ledger.requirements.find((x) => x.id === id);
      bad(old && old.previous, `${r.id}: 이어 온 요구 ${id} 이(가) 이전 방향에 없습니다.`);
    });
  }
  for (const r of ledger.results) {
    bad(r.at, `결과물 ${r.commit || r.name}: 변경본이 저장소에 없거나 시각이 없습니다.`);
    bad(r.name && ['문서', '변경'].includes(r.kind), `결과물 ${r.commit || r.name}: 이름이나 종류가 없습니다.`);
    r.reqs.forEach((id) => bad(reqs.has(id), `결과물 ${r.commit || r.name}: 요구 ${id} 이(가) 없습니다.`));
  }
  for (const c of ledger.checks) {
    const where = `확인 기록 ${c.name}`;
    time(c.at, where);
    bad(CHECKERS.includes(c.who), `${where}: 확인한 쪽을 알 수 없습니다.`);
    bad(VERDICTS.includes(c.verdict), `${where}: 판정이 없습니다.`);
    bad(c.commit ? c.commit_at : c.no_commit, `${where}: 확인한 변경본이 없습니다.`);
    bad(!c.commit_at || c.commit_at <= c.at, `${where}: 변경본이 확인보다 늦습니다.`);
    bad(c.source && (c.source.document || reportLines.has(c.source.line)), `${where}: 판정이 적힌 곳을 찾을 수 없습니다.`);
    bad(c.covers?.length, `${where}: 어느 요구를 확인했는지 없습니다.`);
    (c.covers || []).forEach((x) => {
      const r = ledger.requirements.find((q) => q.id === x.req);
      const v = r && r.versions.find((q) => q.n === x.v);
      bad(v, `${where}: 요구 ${x.req}의 ${x.v}판이 없습니다.`);
      if (v) bad(v.at <= c.at, `${where}: 요구 ${x.req}의 ${x.v}판보다 먼저 확인했습니다.`);
    });
  }
  for (const d of ledger.decisions) {
    time(d.at, `결정 ${d.id}`);
    bad(d.question, `결정 ${d.id}: 질문이 없습니다.`);
    if (d.answer) { said(d.answer.line, `결정 ${d.id}`); bad(d.answer.at > d.at, `결정 ${d.id}: 답이 질문보다 이릅니다.`); }
  }

  const out = [];
  if (!errors.length) {
    const m = compute(ledger);
    const pairs = (o) => Object.entries(o).map(([k, n]) => `${k} ${n}건`).join(', ');
    out.push(
      `소유자의 말 ${m.messages}건: ${pairs(m.kinds)}, 갈래 없음 ${m.unclassified.length}건`,
      `지금 방향의 요구 ${m.requirements.length}건: ${pairs(m.counts)}`,
      `이전 방향의 요구 ${m.previous.all.length}건: 이어 간 것 ${m.previous.continued.length}건, 놓아둔 것 ${m.previous.left.length}건`,
      `결과물 ${ledger.results.length}건, 확인 기록 ${ledger.checks.length}건, 결정 ${ledger.decisions.length}건(답 없이 열린 것 ${m.decisions.length}건)`,
      `처리 결과가 없는 말 ${m.unhandled.length}건`,
    );
  }
  return { errors, lines: out };
}

module.exports = { check };
