// 계산 결과를 화면의 문구로 옮긴다. 페이지와 짧은 보고가 같은 값을 쓰도록 여기서만 만든다.
// 문구는 문어체로 통일한다. 이름은 명사로, 사실은 "~함, ~임"으로 끝낸다.
'use strict';
const { OPEN } = require('./compute');

const WHO = { '다른 AI': '다른 AI', 소유자: '사용자', '실제 사용자': '처음 사용하는 사람' };
const LETTERS = ['가', '나', '다'];
const OPEN_NAMES = { '확인 불합격': '확인 불합격', '확인 전': '구현됨·확인 전', 미착수: '미착수·일부 구현', '재확인 필요': '통과 후 변경으로 재확인 필요' };
const VERDICT = { 통과: '통과', 실패: '불합격', '확인 못 함': '확인 불가' };
const RULE_KINDS = [
  { name: '위반 기록 있음', of: (r) => r.broken.length > 0 },
  { name: '점검 결과 위반 미발견', of: (r) => !r.broken.length && r.looked },
  { name: '준수 여부 미확인', of: (r) => !r.broken.length && !r.looked },
];
const AGAIN = [
  { name: '1회 추가 수정 후 재확인', effect: '통과 가능성이 있으나 다시 불합격할 수 있음' },
  { name: '추가 수정 없이 사용', effect: '남은 문제를 둔 채 사용하고, 실제로 불편한 사항만 수정함' },
  { name: '중단', effect: '남은 문제를 기록하고 다른 업무를 먼저 진행함' },
];

const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
const split = (t) => Object.fromEntries(parts.formatToParts(new Date(t)).map((p) => [p.type, Number(p.value)]));
const day = (t) => { const d = split(t); return `${d.month}월 ${d.day}일`; };
function when(t) {
  const d = split(t);
  return `${d.month}월 ${d.day}일 ${d.hour < 12 ? '오전' : '오후'} ${d.hour % 12 || 12}시${d.minute ? ` ${d.minute}분` : ''}`;
}
const count = (n) => `${n}건`;
const lastOf = (list) => list[list.length - 1];
const join = (...list) => list.flat().filter(Boolean).join(' · ');
const byTime = (a, b) => Date.parse(a.at) - Date.parse(b.at);

// 페이지에 구어체 문장이 남았는지 본다. 문장 끝의 존대와 물음만 찾는다.
function spokenLines(html) {
  return html.replace(/<style>[^]*?<\/style>/g, '').split(/<[^>]*>/).filter((t) => /((?<!아)니다|니까|세요|까요|어요|아요|해요|예요|이에요|네요|죠)(?![가-힣])/.test(t));
}

// 변경 번호와 위치는 화면에 글로 쓰지 않고 말풍선에만 둔다.
const resultLine = (r) => ({ name: r.name, detail: when(r.at), title: [r.path, r.commit].filter(Boolean).join(' ') });
const checkLine = (c, note) => `${WHO[c.who]}(${c.aspect}) · ${day(c.at)} · ${VERDICT[c.verdict]}${note ? ` (${note})` : ''}`;
const OLD_TEXT = '변경 전 문장 기준';

const onlyOwn = (r) => r.fails.length > 0 && !r.carried.length && r.fails.every((c) => c.who === '소유자');

// 누가, 언제, 어떤 판정을 했는지 한 줄씩. 까닭과 횟수는 이력에 둔다.
function confirmation(r) {
  const now = [...r.fails, ...r.passes].map((c) => ({ at: c.at, text: checkLine(c, c.version !== r.version.n && OLD_TEXT) }));
  const old = [...r.carried, ...(r.state === '재확인 필요' ? [r.decisive] : [])].map((c) => ({ at: c.at, text: checkLine(c, OLD_TEXT) }));
  const list = [...now, ...old].sort(byTime).map((x) => x.text);
  if (list.length) return list;
  const tried = lastOf(r.checks.filter((c) => c.verdict === '확인 못 함' && c.version === r.version.n));
  return [tried ? checkLine(tried) : '확인 기록 없음'];
}

function stateWord(r) {
  const base = { '확인 불합격': '확인 불합격', '확인 전': '구현됨 · 확인 전', 미착수: r.partialOnly ? '일부 구현' : '미착수', '재확인 필요': '재확인 필요', 완료: '완료', 후순위: '후순위' }[r.place];
  return join(base, r.split && '판정 엇갈림', r.rejectedBy.includes('소유자') && '사용자 불합격', r.place === '확인 불합격' && !r.fixedAfterFailure && '수정 기록 없음');
}

// 아직 확인되지 않은 것 한 줄. 적힌 것이 없으면 다 보았다고 하지 않고 기록이 없다고 한다.
function unconfirmed(r) {
  const list = [];
  if (!r.built && !r.passes.length) return r.partialOnly ? '나머지 구현과 전체 확인' : '결과물 없음';
  if (r.place === '확인 불합격') list.push(!r.fixedAfterFailure ? '불합격 사항의 수정' : onlyOwn(r) ? '수정본에 대한 사용자 확인' : r.rejectedBy.includes('소유자') ? '수정본에 대한 독립 확인과 사용자 확인' : '수정본에 대한 독립 확인');
  else if (r.place === '재확인 필요') list.push(r.state === '재확인 필요' ? (r.version.change === '더함' ? '통과 후 추가된 조건' : '통과 후 변경된 요구') : r.changedAfter.length ? '통과 후 수정분' : `통과 후 관련 파일 변경 ${r.fileChanges}회의 영향`);
  else if (r.place === '확인 전') list.push('독립 확인 전체');
  if (r.screenUnseen) list.push('화면 모양');
  list.push(...new Set(r.passes.flatMap((c) => c.not_seen || [])));
  return list.length ? list.join(', ') : '확인 범위 기록 없음';
}

// 지금 상태에 넣지 않은 이전의 실패. 넣지 않았다는 까닭으로 사라지게 하지 않는다.
const pastFailures = ({ failures, ownNo }) => join(ownNo && `사용자 불합격 ${ownNo}회`, failures && `독립 확인 불합격 ${failures}회`);
const past = (r) => join(pastFailures(r), r.broken.length && `위반 기록 ${count(r.broken.length)}`);
const oldItem = (r) => ({ name: r.text, detail: past(r) && `이전 제품: ${past(r)}` });

function historyOf(r, model) {
  const rows = [];
  const add = (term, list) => { const items = [].concat(list).filter(Boolean); if (items.length) rows.push({ term, items }); };
  const judged = r.checks.filter((c) => c.verdict !== '통과' && c.reason);
  add('불합격·확인 불가 사유', judged.reverse().map((c) => ({ name: c.reason, detail: checkLine(c, c.version !== r.version.n && OLD_TEXT) })));
  add('불합격 횟수', [r.failuresBeforePass > 0 && `통과 전 독립 확인 불합격 ${r.failuresBeforePass}회`, ...r.fails.filter((c) => c.streak >= 2).map((c) => `${WHO[c.who]}(${c.aspect}) 연속 불합격 ${c.streak}회`), r.before && pastFailures(r.before) && `새 제품 착수 전 ${pastFailures(r.before)}`, ...(r.continues || []).map((id) => model.byId.get(id)).filter((c) => c && c.kept && past(c)).map((c) => `이전 제품: ${past(c)}`)]);
  add('통과 확인의 제한', r.passes.map((c) => c.caveat));
  add('결과물', r.results.length > 1 ? [...r.results].reverse().map(resultLine) : []);
  add('제작 AI 보고', (r.reports || []).map((x) => ({ name: x.text, detail: day(x.at) })));
  add('통과 기준(AI 작성)', r.version.done_when);
  add('요청 시각', [r.version.said || `${when(r.version.at)}${r.version.read_by_ai ? ' (발언에 대한 AI의 추정)' : ''}`]);
  add('AI가 추가한 조건', r.version.ai_added || []);
  add('참고', [...(r.notes || []).map((n) => n.text), ...(r.unverified || [])]);
  add('변경 전 문장', r.older.map((v) => ({ name: lastOf(v.wording || [])?.text || v.text, detail: when(v.at) })));
  add('통합했으나 확인 기준이 없는 이전 요구', (r.pending || []).map((p) => p.what));
  add('통합한 이전 요구(별도 집계 안 함)', (r.continues || []).filter((id) => !(r.pending || []).some((p) => p.id === id)).map((id) => model.byId.get(id)).filter(Boolean).map(oldItem));
  return rows;
}

function requirementView(r, model) {
  const latest = lastOf(r.results);
  const view = { id: r.id, place: r.place, text: r.text, state: stateWord(r), history: historyOf(r, model) };
  if (r.rule) {
    return { ...view, rule: true, state: RULE_KINDS.find((k) => k.of(r)).name,
      broken: r.broken.length ? r.broken.map((b) => ({ name: b.what, detail: join(day(b.at), b.found || `${WHO[b.by]}의 확인에서 발견`, b.now) })) : r.looked ? [{ name: r.looked.what, detail: join(WHO[r.looked.who] || r.looked.who, day(r.looked.at)) }] : [] };
  }
  return { ...view, result: latest ? `${latest.name}${r.partialOnly ? ' (일부)' : ''}${r.results.length > 1 ? ` 외 ${count(r.results.length - 1)}` : ''}` : r.built ? '제작 AI 보고만 있음' : '없음', confirm: confirmation(r), unconfirmed: unconfirmed(r) };
}

const fill = (text, model) => (text || '').replace(/\{(\w+)\}/g, (all, key) => ({
  deferred: model.places['후순위'].length, joined: model.previous.joined.length + model.previous.pending.length, joinedAll: model.previous.joined.length + model.previous.pending.length, pending: model.previous.pending.length, left: model.previous.left.length,
}[key] ?? all));

function decisionView(d, model) {
  let base = d;
  if (d.type === '거듭 실패') {
    const lanes = d.requirements.flatMap((r) => [...r.fails, ...r.carried]);
    const most = Math.max(...lanes.map((c) => c.streak));
    const stop = most >= 3;
    base = {
      name: '반복 불합격 처리 방법', question: '같은 확인에서 연속 불합격한 요구의 처리 방법',
      list: { title: `연속 불합격 요구 ${count(d.requirements.length)}`, items: d.requirements.map((r) => { const c = [...r.fails, ...r.carried].sort((a, b) => b.streak - a.streak)[0]; return { name: r.text, detail: `${WHO[c.who]}(${c.aspect}) 연속 불합격 ${c.streak}회` }; }) },
      options: AGAIN, recommended: AGAIN[stop ? 1 : 0].name, if_none: '추가 수정 없이 남은 문제를 계속 표시함',
      why: stop ? `수정 후에도 최대 ${most}회 연속 불합격. 사용을 통해 실제 불편 사항을 먼저 확인할 필요가 있음` : '지적 사항이 명확해 수정이 가능함',
    };
  }
  const options = base.options.map((o, i) => ({ number: `${i + 1}번`, name: fill(o.name, model), effect: fill(o.effect, model), recommended: o.name === base.recommended }));
  const recommended = options.find((o) => o.recommended);
  let list = null;
  if (base.list) {
    const items = base.list.from === 'left' ? model.previous.left.map((r) => ({ name: r.short || r.text, detail: r.dropped && r.dropped.why })) : base.list.items;
    list = { title: fill(base.list.title, model), items, note: base.list.note };
  }
  return {
    name: base.name, question: fill(base.question, model), about: fill(base.about, model), list, options, recommended,
    why: join(base.why, base.options_by && '권고안은 기록 정리 시 AI가 추가함'),
    reply: base.reply || `${base.name} ${recommended.number}`,
    late: base.if_none || base.blocks || '',
  };
}

const answerItem = (d) => ({ name: d.question, detail: join(`답변: ${d.answer.text}`, (d.later || []).map((x) => x.text), (d.acted || d.status) && `현재: ${(d.acted || d.status).text}`) });

// 달라진 것은 셋을 넘지 않는다: 확인, 결과물, 요구
function changeLines({ checks, results, answers, requirements }) {
  const lines = [];
  const other = checks.filter((c) => c.who !== '소유자');
  if (other.length) {
    const n = (v) => other.filter((c) => c.verdict === v).length;
    lines.push({ text: `독립 확인 ${count(other.length)}: ${['통과', '실패', '확인 못 함'].filter(n).map((v) => `${VERDICT[v]} ${count(n(v))}`).join(', ')}`, items: other.map((c) => ({ name: c.name, detail: join(when(c.at), VERDICT[c.verdict]), more: c.reason })) });
  }
  if (results.length) {
    const unseen = results.filter((r) => r.unseen).length;
    lines.push({ text: results.length === 1 ? `${results[0].name}${unseen ? ' (독립 확인 전)' : ''}` : `결과물 ${count(results.length)} 작성 또는 수정${unseen ? ` (그중 독립 확인 전 ${count(unseen)})` : ''}`, items: results.length > 1 ? results.map(resultLine) : [] });
  }
  const added = requirements.filter((r) => !r.older.length);
  const changed = requirements.filter((r) => r.older.length);
  if (requirements.length) lines.push({ text: `요구 ${[added.length && `${count(added.length)} 추가`, changed.length && `${count(changed.length)} 변경`].filter(Boolean).join(', ')}`, items: [...added, ...changed].map((r) => ({ name: r.text, detail: r.older.length ? `변경 전: ${lastOf(r.older[0].wording || [])?.text || r.older[0].text}` : '추가' })) });
  if (answers.length) lines.push({ text: `사용자 답변 ${count(answers.length)} 기록`, items: answers.map(answerItem) });
  return lines.length ? lines : [{ text: '변경 없음', items: [] }];
}

// 단계마다 사실 하나만 적는다. 확인되지 않은 완료는 그렇게 적는다.
function stageFact(s) {
  if (s.by === '결정') return s.decision && s.decision.answer ? `${day(s.decision.answer.at)} 결정` : '';
  if (s.state === '예정') return '';
  if (s.by === '완료') return `요구 ${count(s.reqs.length)} 중 완료 ${count(s.reqs.filter((r) => r.place === '완료').length)}`;
  if (!s.complete) return `요구 ${count(s.reqs.length)} 중 작성 ${count(s.reqs.filter((r) => r.built).length)}`;
  const docs = new Set(s.reqs.flatMap((r) => r.results).filter((r) => r.kind === '문서').map((r) => r.path || r.name));
  const what = docs.size ? `문서 ${count(docs.size)}` : `요구 ${count(s.reqs.length)} 구현`;
  return `${what}${!s.reqs.some((r) => r.checks.length) ? ', 확인 전' : ''}`;
}

// 기준이 같은 단계끼리 묶어 한 번만 설명한다.
function stageNote(list) {
  const words = { 결과물: '결과물 작성', 결정: '사용자 결정', 완료: '소속 요구 전부 완료' };
  return Object.keys(words).map((by) => [list.filter((s) => s.by === by).map((s) => s.n), words[by]]).filter(([n]) => n.length).map(([n, word]) => `${n.length > 2 && n.every((x, i) => !i || x === n[i - 1] + 1) ? `${n[0]}~${lastOf(n)}` : n.join('·')}단계 ${word}`).join(', ');
}

// 믿기 쉬운 숫자 옆에 한 번만 적는다. 견준 적이 없으면 그렇게 말한다.
function comparisonLine(c) {
  if (!c) return '원문 대조 기록 없음';
  return `${WHO[c.who]}의 원문 대조 결과(${day(c.at)}): 요청 약 ${c.asks}건 중 누락 약 ${c.missing}건${c.sentences ? `, ${c.scope ? `${c.scope} ` : ''}요구 ${c.sentences}건 중 뜻이 다른 문장 약 ${c.bent}건` : ''}. ${c.now || '추가 누락 가능성 있음'}`;
}

function recordsOf(model, ledger) {
  const prev = model.previous;
  const guess = (g) => ({ name: fill(g.text, model), detail: fill(g.about, model) });
  const answered = (choice) => model.guessAnswers.filter((g) => g.answer.choice === choice);
  const asked = guessTop(model);
  const missed = [
    ...model.unlinked.asks.map((a) => ({ name: a.what, detail: when(a.at) })),
    ...model.unlinked.messages.map((m) => ({ name: `${when(m.at)} 발언`, detail: m.kind === '질문' ? '답변 기록 없음' : '연결된 요구 없음' })),
    ...model.unclassified.map((m) => ({ name: `${when(m.at)} 발언`, detail: '미분류' })),
  ];
  const confirmedBy = (who) => model.requirements.filter((r) => r.checkedBy.includes(who)).length;
  const records = [
    { name: '사용자 불합격 판정', n: model.refused.length, note: 'AI가 발언을 불합격으로 해석한 기록', items: model.refused.map((c) => ({ name: c.reason, detail: join(day(c.at), c.now ? c.now.text : '이후 재확인 기록 없음') })) },
    { name: '연결되지 않은 요청', n: missed.length, note: 'AI가 요청으로 인식하지 못한 발언은 제외된 수', items: missed },
    { name: '사용자가 아니라고 한 추정', n: answered('아니다').length, items: answered('아니다').map((g) => ({ name: fill(g.text, model), detail: join(day(g.answer.at), g.answer.fixed ? `수정 내용: ${g.answer.fixed}` : '미수정') })) },
    { name: '사용자가 맞다고 한 추정', n: answered('맞다').length, items: answered('맞다').map((g) => ({ name: fill(g.text, model), detail: day(g.answer.at) })) },
    { name: '확인받지 않은 AI의 추정', n: model.guesses.filter((g) => !asked.includes(g)).length, items: model.guesses.filter((g) => !asked.includes(g)).map(guess) },
    { name: '결정 사항의 이행 결과', n: model.carriedOut.length, items: model.carriedOut.map((d) => ({ name: `${d.name}: ${d.status.choice || d.answer.choice}`, detail: d.status.text, lines: d.status.detail, list: d.status.list })) },
    { name: '답변 없이 AI가 진행한 결정', n: model.proceeded.length, items: model.proceeded.map((d) => ({ name: d.question, detail: join(day(d.proceeded.at), d.proceeded.text) })) },
    { name: '취소된 요구', n: model.cancelled.length, items: model.cancelled.map((r) => ({ name: r.text, detail: `${when(r.cancelled.at)} 취소` })) },
    { name: '이전 제품의 요구', n: prev.all.length, note: '현재 요구와 별도 집계. 이전 제품에서 받은 확인은 현재 건수에 미포함', groups: [
      { name: '새 요구에 통합', items: prev.joined.map(oldItem) },
      { name: '통합했으나 확인 기준 미정', items: prev.pending.map((r) => { const p = model.requirements.flatMap((x) => x.pending || []).find((x) => x.id === r.id); return { ...oldItem(r), more: p && `기준 미정 내용: ${p.what}` }; }) },
      { name: '현재 요구로 유지', items: prev.kept.map(oldItem) },
      { name: '제외', items: prev.left.map((r) => ({ name: r.text, detail: join(r.dropped && r.dropped.why, past(r) && `이전 제품: ${past(r)}`) })) },
    ] },
    model.wide ? { name: `${day(model.wide.at)} ${model.wide.text || '발언 이후'}의 경과`, n: 0, items: changeLines(model.wide).map((l) => l.text) } : null,
  ];
  const risk = model.past ? '' : (model.unpushed && ledger.project.local_only) || ledger.project.local_records || '';
  return {
    lines: [comparisonLine(model.comparison), `사용자가 통과로 확인한 요구 ${count(confirmedBy('소유자'))}, 처음 사용하는 사람이 통과로 확인한 요구 ${count(confirmedBy('실제 사용자'))}`, risk].filter(Boolean),
    list: records.filter((r) => r && (r.n || (r.items && r.items.length))),
  };
}

// 답을 기다리는 이해 확인. 앞선 셋만 묻는다.
const guessTop = (model) => model.guesses.filter((g) => g.rank && !(g.ended && model.mark)).sort((a, b) => a.rank - b.rank).slice(0, LETTERS.length);

function buildView(model, ledger) {
  const view = (r) => requirementView(r, model);
  const of = (place) => model.places[place].map(view);
  const open = OPEN.map((key) => ({ key, name: OPEN_NAMES[key], items: of(key) })).filter((g) => g.items.length);
  const { list, current } = model.stages;
  const now = list.find((s) => s.n === current);
  const standing = ledger.project.standing;
  const done = of('완료');
  const openCount = open.reduce((n, g) => n + g.items.length, 0);
  return {
    project: ledger.project.name,
    page: ledger.project.page || ledger.project.name,
    asOf: when(model.asOf),
    standing: join('AI 정리본', '사용자 확인 전', standing && Date.parse(standing.at) <= Date.parse(model.asOf) && standing.text),
    goal: model.goal ? model.goal.text : '',
    stages: list.map((s) => ({ n: s.n, name: s.name, state: s.state, fact: stageFact(s), current: s.n === current })),
    stage: !list.length ? '해당 시점의 단계 기록 없음' : now ? `${now.n}단계 ${now.name} (전체 ${list.length}단계)` : `전체 ${list.length}단계 완료`,
    stageNote: stageNote(list),
    decisions: model.decisions.map((d) => decisionView(d, model)),
    guesses: guessTop(model).map((g, i) => ({ letter: LETTERS[i], name: fill(g.text, model), detail: fill(g.about, model), items: g.list === 'deferred' ? model.places['후순위'].map((r) => r.text) : g.list === 'joined' ? [...model.previous.joined, ...model.previous.pending].map((r) => r.text) : [] })),
    total: done.length + openCount,
    done,
    open,
    openCount,
    later: of('후순위'),
    rules: { n: model.places['규칙'].length, groups: RULE_KINDS.map((k) => ({ name: k.name, items: model.places['규칙'].filter(k.of).map(view) })).filter((g) => g.items.length) },
    since: model.since ? `${when(model.since)} 사용자 발언 이후` : '',
    changes: changeLines(model.changes).slice(0, 3),
    records: recordsOf(model, ledger),
  };
}

// 네 문장 이하의 짧은 보고. 이름과 숫자는 페이지와 같다.
function briefing(view) {
  const named = view.decisions.slice(0, 2).map((d) => `${d.name}(권고안: ${d.recommended.name})`).join(', ');
  const asked = view.guesses.length ? `, 이해 확인 요청 ${count(view.guesses.length)}` : '';
  return [
    `현재 단계: ${view.stage}.`,
    `결정 필요: ${count(view.decisions.length)}${named ? ` — ${named}${view.decisions.length > 2 ? ` 외 ${count(view.decisions.length - 2)}` : ''}` : ''}${asked}.`,
    `요구: 전체 ${count(view.total)} 중 완료 ${count(view.done.length)}, 미완료 ${count(view.openCount)}(AI 정리본, 사용자 확인 전).`,
    `변경 사항: ${view.changes.map((c) => c.text).join(', ')}.`,
  ];
}

module.exports = { buildView, briefing, spokenLines, when, day };
