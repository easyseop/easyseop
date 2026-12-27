// 원장이 앞뒤가 맞는지 본다. 뜻이 맞는지는 볼 수 없다.
'use strict';
const { compute, isCancelled, KINDS, TYPES, CHECKERS } = require('./compute');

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
  }

  for (const r of ledger.results) {
    const where = `결과물 ${r.commit || r.name}`;
    bad(r.at, `${where}: 변경본이 저장소에 없거나 시각이 없습니다.`);
    bad(r.name && ['문서', '변경'].includes(r.kind), `${where}: 이름이나 종류가 없습니다.`);
    r.reqs.forEach((id) => bad(reqs.has(id), `${where}: 요구 ${id} 이(가) 없습니다.`));
    (r.partial || []).forEach((id) => bad(r.reqs.includes(id), `${where}: 일부만 된 요구 ${id} 이(가) 결과물의 요구에 없습니다.`));
  }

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
      if (v) bad(v.at <= c.at, `${where}: 요구 ${x.req}의 ${x.v}판보다 먼저 확인했습니다.`);
    });
  }

  for (const d of ledger.decisions) {
    const where = `결정 ${d.id}`;
    time(d.at, where);
    bad(d.question, `${where}: 질문이 없습니다.`);
    bad((d.options || []).length >= 2 && d.options.every((o) => o.name && o.effect), `${where}: 고르실 답과 각각의 결과가 없습니다.`);
    bad((d.options || []).some((o) => o.name === d.recommended) && d.why, `${where}: 권하는 답이나 까닭이 없습니다.`);
    if (d.answer) { said(d.answer.line, where); bad(d.answer.at > d.at, `${where}: 답이 질문보다 이릅니다.`); }
    (d.later || []).forEach((a) => said(a.line, where));
  }
  for (const g of ledger.guesses || []) { time(g.at, '짐작한 것'); bad(g.text, '짐작한 것에 문장이 없습니다.'); if (g.answer) said(g.answer.line, '짐작한 것'); }

  const out = [];
  if (!errors.length) {
    const m = compute(ledger);
    const pairs = (o) => Object.entries(o).filter(([, n]) => n).map(([k, n]) => `${k} ${n}건`).join(', ');
    const byType = (list) => TYPES.map((t) => `${t} ${list.filter((r) => r.type === t).length}건`).join(', ');
    out.push(
      `하신 말 ${m.messages}건: ${pairs(m.kinds)}, 갈래 없음 ${m.unclassified.length}건`,
      `뽑은 요청 ${m.asks}개, 어디에도 이어지지 않은 요청 ${m.unlinked.asks.length}개, 요청을 뽑지 않았거나 답이 없는 말 ${m.unlinked.messages.length}건`,
      '  (AI가 요청으로 알아본 것만 센 수입니다. 알아보지 못한 요청은 나오지 않습니다.)',
      `지금의 요구 ${m.requirements.length}건(${byType(m.requirements)}): ${pairs(m.counts)}`,
      `이전 방향의 요구 ${m.previous.all.length}건: 이어 간 것 ${m.previous.continued.length}건, 더 하지 않기로 한 것 ${m.previous.left.length}건`,
      `결과물 ${ledger.results.length}건, 확인 기록 ${ledger.checks.length}건, 결정 ${ledger.decisions.length}건(답 없이 열린 것 ${m.decisions.length}건), AI가 짐작한 것 ${m.guesses.length}가지`,
    );
  }
  return { errors, lines: out };
}

module.exports = { check };
