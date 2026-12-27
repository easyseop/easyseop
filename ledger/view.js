// 계산 결과를 문장으로 옮긴다. 페이지와 짧은 보고가 같은 값을 쓰도록 여기서만 만든다.
'use strict';

const ORDER = ['확인됨', '재확인 필요', '확인 실패', '보고만 있음', '시작 전'];
// 이름만으로 두 가지 뜻으로 읽힐 수 있는 상태에만 붙인다.
const GLOSS = { '보고만 있음': '됐다고 했으나 확인되지 않음' };
const WHO = { '다른 AI': '다른 AI가', 소유자: '본인이 직접', '실제 사용자': '실제 사용자가' };

const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
function split(t) {
  return Object.fromEntries(parts.formatToParts(new Date(t)).map((p) => [p.type, Number(p.value)]));
}
const day = (t) => { const d = split(t); return `${d.month}월 ${d.day}일`; };
function when(t) {
  const d = split(t);
  return `${d.month}월 ${d.day}일 ${d.hour < 12 ? '오전' : '오후'} ${d.hour % 12 || 12}시${d.minute ? ` ${d.minute}분` : ''}`;
}
const count = (n) => `${n}건`;
const lastOf = (list) => list[list.length - 1];

// 앞에 오는 글자의 받침에 따라 조사를 고른다.
function josa(word, withFinal, without) {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  return word + (code >= 0 && code < 11172 && code % 28 ? withFinal : without);
}

const place = (r) => (r.commit ? `변경본 ${r.commit}, ${when(r.at)}` : `${when(r.at)}, 저장소에는 올리지 않음`);
const resultLine = (r) => ({ name: r.name, detail: place(r) });

function checkLine(c) {
  const target = c.commit ? `변경본 ${c.commit}의 ` : '';
  const what = `${when(c.at)}에 ${WHO[c.who]} ${target}${josa(c.aspect, '을', '를')}`;
  if (c.verdict === '확인 못 함') return `${what} 확인하려 했으나 하지 못했습니다.`;
  return `${what} 확인했고, ${c.verdict === '통과' ? '통과했습니다' : '통과하지 못했습니다'}.`;
}

// 목록에서 문장 아래에 붙는 한 줄. 상태 이름만으로는 알 수 없는 것이 있을 때만 쓴다.
function stateNote(r) {
  if (r.state === '확인됨') {
    const who = r.checkedBy.map((w) => ({ '다른 AI': '다른 AI가 확인', 소유자: '직접 확인', '실제 사용자': '실제 사용자가 확인' }[w])).join(', ');
    return r.changedAfter.length ? `${who}, 이후 변경 있음` : who;
  }
  if (r.state === '확인 실패') return r.fixedAfterFailure ? '고쳤으나 다시 확인하지 않음' : '아직 고친 기록이 없음';
  if (r.state === '재확인 필요') return '확인한 뒤 요구의 뜻이 바뀜';
  if (r.state === '보고만 있음' && r.older.length && !r.resultAfterVersion) return '요구가 바뀐 뒤 나온 결과물이 없음';
  return '';
}

function notVerified(r) {
  const list = [];
  const missing = ['다른 AI', '소유자', '실제 사용자'].filter((w) => !r.checkedBy.includes(w));
  if (r.state !== '시작 전') {
    if (missing.length === 3) list.push('다른 AI, 본인, 실제 사용자 모두 아직 확인하지 않았습니다.');
    else if (missing.length) list.push(`${missing.map((w) => (w === '소유자' ? '본인' : w)).join(', ')}의 확인 기록은 없습니다.`);
  }
  if (r.decisive && r.decisive.not_seen) list.push(r.decisive.not_seen);
  return list.concat(r.unverified || []);
}

function requirementView(r, model) {
  const conclusive = r.decisive;
  const latest = lastOf(r.checks);
  const continues = (r.continues || []).map((id) => model.byId.get(id)).filter(Boolean);
  return {
    id: r.id,
    text: r.text,
    state: r.state,
    note: stateNote(r),
    since: `${when(r.version.at)}에 하신 말씀${r.older.length ? '으로 바뀌었습니다' : '입니다'}.`,
    done: r.version.done_when,
    results: [...r.results].reverse().map(resultLine),
    check: conclusive ? [checkLine(conclusive), conclusive.reason].filter(Boolean) : latest ? [checkLine(latest), latest.reason].filter(Boolean) : [],
    failures: r.failures >= 2 ? `같은 방법의 확인에서 ${r.failures}번 잇달아 통과하지 못했습니다.` : '',
    after: [...r.changedAfter].reverse().map(resultLine),
    notVerified: notVerified(r),
    notes: (r.notes || []).map((n) => n.text),
    older: r.older.map((v) => ({ text: v.text, at: `${when(v.at)}부터` })),
    continues: continues.map((c) => c.text),
  };
}

function decisionView(d) {
  if (d.type === '거듭 실패') {
    const r = d.requirement;
    return {
      question: '계속 고칠까요, 방식을 바꿀까요?',
      about: `“${r.text}”라는 요구가 ${r.decisive.aspect} 확인에서 ${r.failures}번 잇달아 통과하지 못했습니다.`,
      asked: '', options: [], late: '', undo: '',
    };
  }
  return {
    question: d.question,
    about: d.about || '',
    asked: `${when(d.at)}에 여쭈었습니다.`,
    options: (d.options || []).map((o) => ({ ...o, recommended: o.name === d.recommended })),
    late: d.if_none ? `답이 없으면 ${d.if_none}` : d.blocks || '',
    undo: d.undo || '',
  };
}

function changeLines(model) {
  const { checks, results, answers, requirements } = model.changes;
  const lines = [];
  if (checks.length) {
    const passed = checks.filter((c) => c.verdict === '통과').length;
    const failed = checks.filter((c) => c.verdict === '실패').length;
    lines.push({
      text: `다른 AI가 ${checks.length}번 확인해 ${passed}번 통과하고 ${failed}번 통과하지 못했습니다.`,
      items: [...checks].reverse().map((c) => ({ name: c.name, detail: `${c.verdict}, ${when(c.at)}` })),
    });
  }
  if (results.length) {
    const docs = results.filter((r) => r.kind === '문서');
    const code = results.filter((r) => r.kind !== '문서');
    const words = [docs.length && `문서 ${count(docs.length)}`, code.length && `만들거나 고친 것 ${count(code.length)}`].filter(Boolean).join('과 ');
    lines.push({ text: `${josa(words, '이', '가')} 나왔습니다.`, items: results.map(resultLine) });
  }
  if (!checks.length) lines.push({ text: '다른 AI가 확인한 기록은 없습니다.', items: [] });
  if (answers.length) lines.push({ text: `답을 주신 것 ${count(answers.length)}을 접수했습니다.`, items: answers.map((d) => ({ name: d.question, detail: `답: ${d.answer.text}` })) });
  if (requirements.length) {
    const changed = requirements.filter((r) => r.older.length);
    const fresh = requirements.length - changed.length;
    const words = [fresh && `새 요구 ${count(fresh)}`, changed.length && `뜻이 바뀐 요구 ${count(changed.length)}`].filter(Boolean).join('과 ');
    lines.push({ text: `${josa(words, '이', '가')} 있습니다.`, items: requirements.map((r) => ({ name: r.text, detail: r.older.length ? '바뀜' : '새 요구' })) });
  }
  return lines;
}

function lookView(model) {
  if (!model.look) return null;
  const { why, requirement: r } = model.look;
  const newest = lastOf(r.results);
  if (why === '고친 뒤 미확인') {
    return { title: newest.name, line: `${when(newest.at)}에 고친 뒤 다시 확인한 적이 없습니다.`, requirement: requirementView(r, model) };
  }
  return { title: newest.name, line: r.owner_look, requirement: requirementView(r, model) };
}

function buildView(model, ledger) {
  const views = model.requirements.map((r) => requirementView(r, model));
  return {
    project: ledger.project.name,
    asOf: `${when(model.asOf)}까지의 기록`,
    decisions: model.decisions.map(decisionView),
    since: model.since ? when(model.since) : null,
    changes: changeLines(model),
    total: views.length,
    groups: ORDER.map((state) => ({ state, gloss: GLOSS[state] || '', items: views.filter((v) => v.state === state) })).filter((g) => g.items.length || g.state === '확인됨'),
    look: lookView(model),
    cancelled: model.cancelled.map((r) => ({ name: r.text, detail: `${when(r.cancelled.at)}에 거두셨습니다.` })),
    unclassified: model.unclassified.length,
    unhandled: model.unhandled.map((m) => ({ name: `${when(m.at)}에 하신 말씀`, detail: m.kind })),
    previous: { total: model.previous.all.length, continued: model.previous.continued.map((r) => r.text), left: model.previous.left.map((r) => r.text) },
    messages: model.messages,
    adjusted: ledger.project.adjusted || 0,
  };
}

// 다섯 문장을 넘기지 않는다.
function briefing(view) {
  const s = [];
  if (view.decisions.length) s.push(`정하실 것이 ${count(view.decisions.length)} 있습니다.`, view.decisions[0].question);
  else s.push('지금 정하실 것이 없습니다.');
  if (view.since) {
    const strip = (t) => t.replace(/나왔습니다\.$/, '나왔고').replace(/못했습니다\.$/, '못했고').replace(/접수했습니다\.$/, '접수했고');
    const two = view.changes.slice(0, 2).map((c) => c.text);
    s.push(`지난번 말씀하신 뒤 ${two.length === 2 ? `${strip(two[0])}, ${two[1]}` : two[0] || '달라진 것은 없습니다.'}`);
  }
  s.push(`말씀하신 요구 ${count(view.total)} 가운데 ${view.groups.map((g) => `${josa(g.state, '이', '가')} ${count(g.items.length)}`).join(', ')}입니다.`);
  if (view.look) s.push(`직접 봐 주실 것은 “${view.look.title}”입니다.`);
  return s;
}

module.exports = { buildView, briefing, when, day, josa };
