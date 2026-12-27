// 계산 결과를 문장으로 옮긴다. 페이지와 짧은 보고가 같은 값을 쓰도록 여기서만 만든다.
// 읽는 사람을 직접 부른다. "소유자", "본인" 같은 말은 쓰지 않는다.
'use strict';

const WHO = { '다른 AI': '확인만 맡은 다른 AI가', 소유자: '직접', '실제 사용자': '처음 써 보는 다른 사람이' };
const TYPE_NAMES = { 제품: '제품에 관한 것', 문서: '조사와 설계 문서', 방식: '일하는 방식' };
const MARKS = ['①', '②', '③', '④', '⑤', '⑥'];
const LETTERS = ['가', '나', '다'];
const AGAIN = [
  { name: '한 번 더 고쳐 확인받는다', effect: '통과할 수도 있지만, 또 통과하지 못할 수도 있습니다.' },
  { name: '더 고치지 않고 써 본다', effect: '남은 문제를 아는 채로 쓰시고, 실제로 불편한 것만 고칩니다.' },
  { name: '멈춘다', effect: '남은 문제를 적어 두고 다른 일을 먼저 합니다.' },
];

const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
const split = (t) => Object.fromEntries(parts.formatToParts(new Date(t)).map((p) => [p.type, Number(p.value)]));
const day = (t) => { const d = split(t); return `${d.month}월 ${d.day}일`; };
function when(t) {
  const d = split(t);
  return `${d.month}월 ${d.day}일 ${d.hour < 12 ? '오전' : '오후'} ${d.hour % 12 || 12}시${d.minute ? ` ${d.minute}분` : ''}`;
}
const count = (n) => `${n}건`;
// "2번"은 고르실 답의 번호로만 쓴다. 되풀이한 수는 "두 차례"로 적는다.
const TIMES = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열'];
const times = (n) => (TIMES[n] ? `${TIMES[n]} 차례` : `${n}차례`);
const lastOf = (list) => list[list.length - 1];

// 앞에 오는 글자의 받침에 따라 조사를 고른다.
function josa(word, withFinal, without) {
  const plain = word.replace(/[’”)\s]+$/, '');
  const code = plain.charCodeAt(plain.length - 1) - 0xac00;
  return word + (code >= 0 && code < 11172 && code % 28 ? withFinal : without);
}
const quote = (s) => `‘${s}’`;

// 변경 번호와 위치는 화면에 글로 쓰지 않고 말풍선에만 둔다.
const resultLine = (r, here) => ({ name: r.name, here: Boolean(r.here), detail: [when(r.at), here && r === here && '지금 보고 계신 것입니다'].filter(Boolean).join(' · '), title: [r.path, r.commit].filter(Boolean).join(' ') });

const VERDICT = { 통과: '통과', 실패: '통과하지 못함', '확인 못 함': '확인하지 못함' };
const checkItem = (c) => ({ name: c.name, detail: [VERDICT[c.verdict], when(c.at)].join(' · '), more: c.reason });

function verdictLine(c) {
  if (c.who === '소유자') return `${when(c.at)}에 직접 보시고 ${c.verdict === '통과' ? '됐다고 하셨습니다' : '아니라고 하셨습니다'}.${c.verdict === '실패' && c.streak >= 2 ? ` 직접 아니라고 하신 것이 ${times(c.streak)} 연속입니다.` : ''}`;
  const again = c.verdict === '실패' && c.streak >= 2 ? ` ${c.aspect} 확인에서 ${times(c.streak)} 연속입니다.` : '';
  return `${WHO[c.who]} ${when(c.at)}에 ${josa(c.aspect, '을', '를')} 확인했고, ${c.verdict === '통과' ? '통과했습니다' : '통과하지 못했습니다'}.${again}`;
}

const carriedLine = (c) => (c.who === '소유자' ? '앞 문장일 때 직접 보시고 아니라고 하셨습니다.' : `앞 문장일 때 ${c.aspect} 확인에서 ${times(c.streak)} 통과하지 못했고, 그 뒤 ${josa(c.aspect, '을', '를')} 다시 확인한 기록이 없습니다.`);
const changedLine = (r) => (r.meaningChanged ? '통과한 뒤 요구의 뜻이 바뀜' : '통과한 뒤 조건이 더해짐');

// 남은 것이 직접 하신 "아니다"뿐이면, 다른 AI의 확인이 아니라 직접 다시 보시는 일이 남은 것이다.
const onlyOwn = (r) => r.fails.length > 0 && r.fails.every((c) => c.who === '소유자');

// 확인에 관한 말은 여기서 한 번만 만든다. 아무도 확인하지 않은 것은 묶음 이름이 이미 말하므로 적지 않는다.
function confirmation(r) {
  const out = [];
  if (r.split) out.push('확인이 엇갈립니다.');
  // 일어난 차례대로 적는다. "그 전까지"는 마지막 통과 바로 뒤에만 붙는다.
  const line = [...r.fails, ...r.passes].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const lastPass = lastOf(line.filter((c) => c.verdict === '통과'));
  for (const c of line) {
    out.push(verdictLine(c), c.reason, c.caveat);
    if (c === lastPass && r.failuresBeforePass) out.push(`그 전까지 다른 AI의 확인에서 모두 ${times(r.failuresBeforePass)} 통과하지 못했습니다.`);
  }
  if (r.fails.some((c) => c.version !== r.version.n)) out.push('그 뒤 문장이 바뀌었으나, 직접 다시 보신 기록은 없습니다.');
  if (r.state === '재확인 필요') out.push(`바뀌기 전에는 ${verdictLine(r.decisive)}`, '바뀐 뒤에는 확인한 기록이 없습니다.');
  for (const c of r.carried) out.push(carriedLine(c), c.reason);
  if (r.screenUnseen) out.push('화면의 모양은 따로 보지 않았습니다.');
  if (r.state === '확인됨' && r.changedAfter.length) out.push('통과한 뒤 고쳤고, 다시 확인하지 않았습니다.');
  else if (r.fileChanges) out.push(`그 뒤 같은 파일이 ${times(r.fileChanges)} 바뀌었고, 다시 확인하지 않았습니다.`);
  if (r.state === '확인 실패') out.push(r.fixedAfterFailure ? `만든 AI가 그 뒤 고쳤다고 합니다. ${onlyOwn(r) ? '고친 뒤 직접 다시 보신 기록은 없습니다.' : '다시 확인 전입니다.'}` : '그 뒤 고친 기록이 없습니다.');
  for (const c of r.checks) if (c.validity === '확인 못 함' && c.version === r.version.n) out.push(`${WHO[c.who]} ${when(c.at)}에 확인하려 했으나 하지 못했습니다.`, c.reason);
  return out.filter(Boolean);
}

// 통과가 말해 주지 않는 것. 적혀 있지 않은 것은 묶음 위에서 한 번에 모른다고 말한다.
function unseen(r) {
  if (!r.passes.length) return [];
  const list = [...new Set(r.passes.flatMap((c) => c.not_seen || []))];
  return list.length ? [`${list.join(', ')}.`] : [];
}

// 지금 상태에 넣지 않은 이전의 실패. 넣지 않았다는 까닭으로 사라지게 하지 않는다.
const pastFailures = ({ failures, ownNo, state }) => [ownNo && '직접 보시고 아니라고 하심', failures && `${times(failures)} 통과하지 못함${state === '확인 실패' && failures > 1 ? '(마지막에도)' : ''}`].filter(Boolean).join(' · ');
const history = (r) => [pastFailures(r), r.broken.length && '어긴 기록 있음'].filter(Boolean).join(' · ');
const oldItem = (r) => ({ name: r.text, detail: history(r) && `이전 제품에서 ${history(r)}` });

// 목록에서 문장 아래에 붙는 한 줄. 묶음 이름만으로는 알 수 없는 것이 있을 때만 쓴다.
function stateNote(r, keptHistory) {
  const n = [];
  const torn = r.fails.find((c) => c.torn);
  if (torn) n.push(`확인이 엇갈림: 같은 것을 두고 ${torn.aspect} 확인에서 통과와 통과하지 못함이 갈림`);
  else if (r.split) n.push(`확인이 엇갈림: ${r.checkedBy.map((w) => (w === '소유자' ? '직접 보시고 됐다고 하심' : `${WHO[w]} 확인해 통과`)).join(', ')}, ${r.rejectedBy.map((w) => (w === '소유자' ? '직접 보시고는 아니라고 하심' : `${WHO[w]} 확인해 통과하지 못함`)).join(', ')}`);
  else if (r.rejectedBy.includes('소유자')) n.push('직접 보시고 아니라고 하심');
  if (r.state === '확인됨') {
    if (r.checkedBy.includes('소유자')) n.push('직접 확인하심');
    else if (r.checkedBy.includes('실제 사용자')) n.push('처음 써 보는 다른 사람이 확인');
    if (r.failuresBeforePass) n.push(`${times(r.failuresBeforePass)} 통과하지 못한 뒤 통과`);
    if (r.screenUnseen) n.push('모양은 따로 보지 않음');
    if (!r.changedAfter.length && r.fileChanges) n.push(`그 뒤 같은 파일이 ${times(r.fileChanges)} 바뀜`);
  }
  if (r.state === '확인 실패') n.push(r.fixedAfterFailure ? `만든 AI가 고쳤다고 함 · ${onlyOwn(r) ? '고친 뒤 직접 다시 보신 기록 없음' : '다시 확인 전'}` : '고친 기록이 없음');
  if (r.state === '재확인 필요') n.push(changedLine(r));
  for (const c of r.carried) n.push(`앞 문장일 때 ${c.aspect} 확인에서 ${times(c.streak)} 통과하지 못함`);
  const before = r.before && pastFailures(r.before);
  if (before) n.push(`새로 시작하기 전 ${before}`);
  if (keptHistory) n.push(`이전 제품에서 ${keptHistory}`);
  if (r.partialOnly) n.push('일부만 됨');
  return n.join(' · ');
}

function doneLine(r) {
  if (r.rule) return '';
  const report = lastOf(r.reports || []);
  if (report) return report.text;
  if (!r.results.length) return '아직 없습니다.';
  if (r.partialOnly) return '일부만 됐습니다.';
  return r.results.length === 1 ? '' : `${times(r.results.length)} 만들거나 고쳤고, 마지막은 ${quote(lastOf(r.results).name)}입니다.`;
}

function saidLine(r) {
  if (r.version.said) return r.version.said;
  if (r.version.read_by_ai) return `${when(r.version.at)}의 말씀을 AI가 이렇게 짐작했습니다. 이 문장대로 말씀하신 것은 아닙니다.`;
  if (!r.older.length) return when(r.version.at);
  return `${when(r.version.at)}${r.version.change === '바꿈' ? '에 바꾸신 말씀에 따랐습니다.' : '에 더하신 말씀까지 담았습니다.'}`;
}

// 어긴 기록은 세 가지로만 말한다: 있음, 찾아봤으나 찾지 못함, 확인하지 않음.
function brokenLines(r) {
  if (r.broken.length) return r.broken.map((b) => ({ name: b.what, detail: [`${when(b.at)}.`, b.found ? `${b.found}.` : `${WHO[b.by]} 확인해 드러났습니다.`, b.now].filter(Boolean).join(' ') }));
  if (r.looked) return [{ name: `찾아봤으나 찾지 못했습니다. ${r.looked.what}`, detail: `${r.looked.who === '다른 AI' ? '확인만 맡은 다른 AI' : r.looked.who} · ${when(r.looked.at)}` }];
  return [{ name: '지켰는지 확인하지 않았습니다.' }];
}

const keptOf = (r, model) => (r.continues || []).map((id) => model.byId.get(id)).filter((c) => c && c.kept);

const requirementView = (r, model) => ({
  id: r.id,
  type: r.type,
  rule: Boolean(r.rule),
  text: r.text,
  state: r.state,
  by: r.checkedBy,
  note: stateNote(r, keptOf(r, model).map(history).filter(Boolean).join(' · ')),
  failedBefore: Boolean(r.before && (r.before.failures || r.before.ownNo)) || r.carried.length > 0,
  moved: r.state === '재확인 필요',
  linked: r.changedAfter.length > 0,
  here: r.changedAfter.some((x) => x.here),
  changed: r.changedAfter.length > 0 || r.fileChanges > 0,
  fixed: r.fixedAfterFailure,
  onlyOwn: onlyOwn(r),
  screenUnseen: r.screenUnseen,
  partial: r.partialOnly,
  said: saidLine(r),
  added: r.version.ai_added || [],
  goal: r.version.done_when,
  done: doneLine(r),
  results: [...r.results].reverse().map((x) => resultLine(x, model.here)),
  confirm: r.rule ? [] : confirmation(r),
  unseen: r.rule ? [] : unseen(r),
  broken: r.rule ? brokenLines(r) : [],
  violations: r.broken.length,
  looked: Boolean(r.looked),
  notes: [...(r.notes || []).map((n) => n.text), ...(r.unverified || [])],
  older: r.older.map((v) => ({ name: v.text, detail: when(v.at) })),
  joined: (r.continues || []).filter((id) => !(r.pending || []).some((p) => p.id === id)).map((id) => model.byId.get(id)).filter(Boolean).map(oldItem),
  pending: (r.pending || []).map((p) => p.what),
});

const fill = (text, model) => (text || '').replace(/\{(\w+)\}/g, (all, key) => ({
  deferred: model.requirements.filter((r) => r.state === '뒤로 미룸').length, joined: model.previous.joined.length + model.previous.pending.length, pending: model.previous.pending.length, left: model.previous.left.length, joinedAll: model.previous.joined.length + model.previous.pending.length,
}[key] ?? all));

// 여러 가지를 여쭐 때 "2번"만으로는 무엇의 답인지 모른다. 이름을 붙인 예를 결정마다 보인다.
function decisionView(d, model, project) {
  let base = d;
  if (d.type === '거듭 실패') {
    const most = Math.max(...d.requirements.flatMap((r) => [...r.fails, ...r.carried].map((c) => c.streak)));
    const stop = most >= 3;
    base = {
      name: '고치는 방법', question: '거듭 통과하지 못한 것을 한 번 더 고쳐 확인받을까요?', about: '',
      list: { title: `거듭 통과하지 못한 요구 ${count(d.requirements.length)} 보기`, items: d.requirements.map((r) => { const c = [...r.fails, ...r.carried].sort((a, b) => b.streak - a.streak)[0]; return { name: r.text, detail: c.who === '소유자' ? `직접 보시고 ${times(c.streak)} 아니라고 하심` : `${c.aspect} 확인에서 ${times(c.streak)} 연속 통과하지 못함` }; }) },
      options: AGAIN, recommended: AGAIN[stop ? 1 : 0].name, if_none: '더 고치지 않고, 남은 문제를 여기에 계속 보입니다.',
      why: stop ? `많게는 ${times(most)} 고쳐도 통과하지 못했습니다. 써 보시면 무엇이 실제로 불편한지 먼저 알 수 있습니다.` : '지적된 것이 분명해 고칠 수 있습니다.',
    };
  }
  const options = base.options.map((o, i) => ({ mark: MARKS[i], number: `${i + 1}번`, name: fill(o.name, model), effect: fill(o.effect, model), recommended: o.name === base.recommended }));
  const recommended = options.find((o) => o.recommended);
  let list = base.list || null;
  if (list && list.from === 'left') {
    const items = model.previous.left.map((r) => ({ name: r.short || r.text, detail: [r.dropped && r.dropped.why, history(r) && `이전 제품에서 ${history(r)}.`].filter(Boolean).join(' ') }));
    list = { title: fill(list.title, model), groups: [{ name: '', items }], note: list.note };
  } else if (list) list = { title: list.title, groups: [{ name: '', items: list.items }], note: list.note };
  return {
    name: base.name,
    ranked: Boolean(base.rank),
    question: fill(base.question, model),
    about: fill(base.about, model),
    list, options, recommended,
    why: [base.why, base.options_by && '권하는 답은 이 기록을 정리하며 AI가 나중에 적었습니다.'].filter(Boolean).join(' '),
    reply: base.reply || `${josa(base.name, '은', '는')} ${recommended.number}`,
    late: base.if_none ? `답이 없으면 ${base.if_none}` : base.blocks || '',
    undo: base.undo || '',
  };
}

const answerItem = (d) => ({
  name: d.question,
  detail: [`답: ${d.answer.text}`, (d.later || []).length && `그 뒤: ${d.later.map((x) => x.text).join(', ')}`, (d.acted || d.status) && `지금: ${(d.acted || d.status).text}`].filter(Boolean).join('. ').replace(/\.\. /g, '. '),
});

// 앞이 AI가 한 일이고, 뒤에 주신 답과 바뀐 요구가 온다.
function changeLines(change, page, here) {
  const item = (r) => resultLine(r, here);
  const { checks, results, answers, requirements } = change;
  const lines = [];
  const own = checks.filter((c) => c.who !== '소유자');
  if (own.length) {
    const n = own.length;
    const passed = own.filter((c) => c.verdict === '통과').length;
    const failed = own.filter((c) => c.verdict === '실패').length;
    const each = n === 1 ? '' : '모두 ';
    const verdict = !passed && failed === n ? `${each}통과하지 못했습니다` : !failed && passed === n ? `${each}통과했습니다` : `통과가 ${times(passed) || '없고'}, 통과하지 못한 것이 ${times(failed) || '없습니다'}${failed ? '입니다' : ''}`;
    const targets = [...new Set(own.map((c) => c.target || ''))];
    const target = targets.length === 1 && targets[0] ? `${targets[0] === page ? '이 페이지를' : josa(quote(targets[0]), '을', '를')} ` : '';
    // 한 가지를 되풀이한 것인지, 여러 곳이 잘못된 것인지 알 수 있게 한다.
    const subjects = new Map();
    for (const c of own.filter((x) => x.verdict === '실패')) { const k = c.name.replace(/의 (기능|화면|내용) 확인$/, ''); subjects.set(k, (subjects.get(k) || 0) + 1); }
    const [top, most] = [...subjects].sort((a, b) => b[1] - a[1])[0] || ['', 0];
    lines.push({
      text: `확인만 맡은 다른 AI가 ${target}${n === 1 ? '' : `${times(n)} `}확인했고, ${verdict}.${failed >= 5 && most > failed / 2 ? ` 그 가운데 ${times(most)}는 ${quote(top)} 하나를 되풀이한 것입니다.` : ''}`,
      items: own.map(checkItem),
    });
  }
  if (results.length) {
    const docs = results.filter((r) => r.kind === '문서');
    const code = results.filter((r) => r.kind !== '문서');
    const fresh = code.filter((r) => !r.fix);
    let text;
    if (results.every((r) => r.fix)) text = `만든 AI가 지적받은 곳을 고쳤다고 합니다. ${results[0].unseen ? `${results.length > 1 ? '마지막 고침은 ' : ''}다시 확인 전입니다.` : ''}`.trim();
    else {
      const words = [docs.length && `문서 ${count(docs.length)}`, code.length && ((fresh.length || code.length) === 1 ? quote((fresh[0] || code[0]).name) : `새로 만들거나 고친 것 ${count(code.length)}`)].filter(Boolean).join(docs.length ? '과 ' : '');
      text = results.length === 1 && results[0].unseen ? `${josa(words, '이', '가')} 나왔고, 그 뒤 확인한 기록은 없습니다.` : `${josa(words, '이', '가')} 나왔습니다.`;
    }
    lines.push({ text, items: results.length > 1 ? results.map(item) : [] });
  }
  if (!own.length && !results.length) lines.push({ text: '달라진 것이 없습니다.', items: [] });
  // 확인에서 통과하지 못해 고친 것뿐이면 한 줄로 말한다.
  if (own.length && results.length && results.every((r) => r.fix) && results[0].unseen && own.every((c) => c.verdict === '실패')) {
    const [seen, fixes] = lines.splice(-2);
    lines.push({ text: `${seen.text.replace('확인했고, ', '확인해 ').replace(/못했습니다\./, '못했습니다.')} 만든 AI가 고쳤다고 하나 다시 확인 전입니다.`, items: [...(fixes.items.length ? fixes.items : results.map(item)), ...seen.items] });
  }
  if (answers.length) lines.push({ text: `주신 답 ${count(answers.length)}을 기록했습니다.`, items: answers.map(answerItem) });
  const changed = requirements.filter((r) => r.older.length);
  if (changed.length) lines.push({ text: `말씀에 따라 요구 ${count(changed.length)}을 바꿨습니다.`, items: changed.map((r) => ({ name: r.text, detail: `이전: ${r.older[0].text}` })) });
  return lines;
}

const passed = (v) => v.state === '확인됨';
const GROUPS = [
  { key: 'now', name: (items) => (items.some((v) => !v.by.includes('다른 AI')) ? '마지막으로 고친 뒤 확인을 통과한 것' : '마지막으로 고친 뒤 다른 AI가 확인해 통과한 것'), of: (v) => passed(v) && !v.changed, always: true },
  { key: 'stale', name: '통과한 뒤 바뀌어 다시 확인할 것', of: (v) => (passed(v) && v.changed) || v.moved },
  { key: 'failed', name: '통과하지 못한 것', of: (v) => v.state === '확인 실패' },
  { key: 'claimed', name: '만든 AI만 됐다고 함 · 다른 AI는 확인 전', of: (v) => v.state === '보고만 있음' },
  { key: 'none', name: '아직 안 됨', of: (v) => v.state === '시작 전' },
  { key: 'later', name: 'AI가 나중으로 미룸', of: (v) => v.state === '뒤로 미룸' },
  { key: 'rules', name: 'AI가 일할 때 늘 지킬 규칙', of: (v) => v.rule },
];
const RULE_KINDS = [
  { name: '어긴 기록 있음', of: (v) => v.violations > 0 },
  { name: '찾아봤으나 어긴 기록을 찾지 못함', of: (v) => !v.violations && v.looked },
  { name: '지켰는지 확인하지 않음', of: (v) => !v.violations && !v.looked },
];

function groupGloss(key, items) {
  const some = (f, words) => { const n = items.filter(f).length; return n ? (n === items.length ? words : `${count(n)}은 ${words}`) : ''; };
  const join = (...list) => list.filter(Boolean).join(' · ');
  const before = some((v) => v.failedBefore, '전에 통과하지 못함');
  if (key === 'stale') return join(some((v) => v.moved, '요구가 바뀜'), some((v) => !v.linked && !v.moved, '관련 파일이 바뀌어 지금도 맞는지 모름. 틀렸다는 뜻은 아님'), some((v) => v.screenUnseen, '모양은 따로 보지 않음'));
  if (key === 'now') return some((v) => v.screenUnseen, '모양은 따로 보지 않음');
  if (key === 'claimed') return before;
  if (key === 'failed') return items.some((v) => v.fixed && v.onlyOwn) ? some((v) => v.fixed, '만든 AI가 고쳤다고 함') : some((v) => v.fixed, '만든 AI가 고쳤다고 함 · 다시 확인 전');
  if (key === 'none') return join(join(some((v) => !v.partial, '시작 전'), some((v) => v.partial, '일부만 됨')).replace(' · ', ', '), before);
  if (key === 'rules') { const n = items.filter((v) => v.violations).length; const u = items.filter((v) => !v.violations && !v.looked).length; const f = items.length - n - u; return join(n && `AI가 ${count(n)}을 어긴 적 있음`, f && `${count(f)}은 찾지 못함`, u && `${count(u)}은 확인하지 않음`); }
  return '';
}

function groupsOf(views) {
  return GROUPS.map((g) => {
    let items = views.filter(g.of);
    const gloss = groupGloss(g.key, items);
    const same = (pick) => items.length > 1 && items.every((v) => pick(v) === pick(items[0]));
    // 묶음 이름 아래에 적은 것과 모두에게 같은 것은 항목마다 되풀이하지 않는다.
    if (gloss && same((v) => v.note)) items = items.map((v) => ({ ...v, note: '' }));
    let shared = null;
    if (same((v) => JSON.stringify(v.results)) && items[0].results.length) {
      const common = items.map((v) => v.done).sort((a, b) => items.filter((v) => v.done === b).length - items.filter((v) => v.done === a).length)[0];
      shared = { done: common, results: items[0].results };
      items = items.map((v) => ({ ...v, done: v.done === common ? '' : v.done, results: [] }));
    } else if (same((v) => v.done + v.results.length)) items = items.map((v) => ({ ...v, done: '' }));
    const silent = items.filter((v) => passed(v) && !v.unseen.length).length;
    const caution = silent ? `${count(silent)}은 확인한 AI가 무엇을 보지 않았는지를 이 기록에 옮겨 적지 않았습니다. 모두 보았다는 뜻은 아닙니다.` : '';
    const kinds = (g.key === 'rules' ? RULE_KINDS : Object.keys(TYPE_NAMES).map((t) => ({ name: TYPE_NAMES[t], of: (v) => v.type === t })))
      .map((k) => ({ name: k.name, items: items.filter(k.of) })).filter((k) => k.items.length);
    return { key: g.key, name: typeof g.name === 'function' ? g.name(items) : g.name, gloss, items, kinds, shared, caution, always: Boolean(g.always) };
  }).filter((g) => g.items.length || g.always);
}

function guessViews(model) {
  const deferred = model.requirements.filter((r) => r.state === '뒤로 미룸').map((r) => r.text);
  // 합친 요구는 어디에 합쳤는지와 함께 모두 보여야 맞는지 답하실 수 있다.
  const joined = model.requirements.map((r) => ({ name: r.text, items: (r.continues || []).map((id) => model.byId.get(id)).filter((c) => c && c.previous && !c.kept).map(oldItem) })).filter((g) => g.items.length);
  const view = (g) => ({ text: fill(g.text, model), about: g.about || '', items: g.list === 'deferred' ? deferred : [], groups: g.list === 'joined' ? joined : [] });
  const answered = (choice) => model.guessAnswers.filter((g) => g.answer.choice === choice);
  const past = (g) => g.ended && model.mark;
  const top = model.guesses.filter((g) => g.rank && !past(g)).sort((a, b) => a.rank - b.rank).slice(0, LETTERS.length);
  return { top: top.map((g, i) => ({ letter: LETTERS[i], ...view(g) })), rest: model.guesses.filter((g) => !top.includes(g) && !past(g)).map((g) => view(g).text),
    no: answered('아니다').map((g) => `‘${fill(g.text, model)}’는 아니라고 하심(${day(g.answer.at)}) → ${g.answer.fixed ? `AI가 고친 것: ${g.answer.fixed}` : '아직 고치지 못했습니다.'}`),
    yes: answered('맞다').map((g) => ({ name: fill(g.text, model), detail: `${day(g.answer.at)}에 맞다고 하심` })) };
}

// 믿기 쉬운 숫자 옆에 한 번만 적는다. 견준 적이 없으면 그렇게 말한다.
function comparisonLine(c) {
  if (!c) return '빠진 요청이 있는지 원문과 견준 적이 없습니다.';
  const bent = c.sentences ? `, ${c.scope ? `${c.scope} ` : '요구 '}${c.sentences}건 가운데 ${c.bent}건쯤은 뜻이 달랐습니다` : '';
  return `${c.who === '소유자' ? '직접' : `${c.who}가`} 원문과 견준 결과, 요청 약 ${c.asks}건 가운데 ${c.missing}건쯤이 빠져 ${bent ? '있었고' : '있었습니다'}${bent}. ${c.now || '더 있을 수 있습니다.'}`;
}

function buildView(model, ledger) {
  const views = model.requirements.map((r) => requirementView(r, model));
  const missed = model.unlinked.asks.length + model.unlinked.messages.length + model.unclassified.length;
  const prev = model.previous;
  return {
    project: ledger.project.name,
    page: ledger.project.page || ledger.project.name,
    asOf: when(model.asOf),
    decisions: model.decisions.map((d) => decisionView(d, model, ledger.project)),
    standing: ledger.project.standing && Date.parse(ledger.project.standing.at) <= Date.parse(model.asOf) ? ledger.project.standing.text : '',
    underway: model.underway.map((d) => ({ name: d.name, text: `${josa(d.name, '은', '는')} ${d.options.findIndex((o) => o.name === d.answer.choice) + 1}번(${d.status.choice || d.answer.choice})으로 정하심 — ${d.status.text}`, detail: d.status.detail || [], list: d.status.list || null })),
    refused: model.refused.map((c) => ({ name: c.reason, detail: `${day(c.at)}. ${c.now ? c.now.text : '그 뒤 다시 보신 기록이 없습니다.'}` })),
    since: model.since ? `${when(model.since)}${model.sinceSaid ? `, ${model.sinceSaid}` : ''}부터` : null,
    changes: changeLines(model.changes, ledger.project.page, model.here),
    wide: model.wide ? { from: model.wide.text ? `${day(model.wide.at)} ${model.wide.text}부터` : `${when(model.wide.at)}에 말씀하신 뒤부터`, changes: changeLines(model.wide, ledger.project.page, model.here) } : null,
    // 코드가 올라간 뒤에도 기록은 따로 보관해야 한다.
    risk: model.past ? '' : (model.unpushed && ledger.project.local_only) || ledger.project.local_records || '',
    total: views.length,
    groups: groupsOf(views),
    comparison: comparisonLine(model.comparison),
    // 한 번만 말한다. 요구마다 되풀이하지 않는다.
    nobody: [!views.some((v) => v.by.includes('소유자')) && '직접 됐다고 하신 요구: 0건.', !views.some((v) => v.by.includes('실제 사용자')) && '처음 쓴 사람: 없음.'].filter(Boolean),
    guesses: guessViews(model),
    proceeded: model.proceeded.map((d) => ({ name: d.question, detail: `${day(d.proceeded.at)}. ${d.proceeded.text}` })),
    cancelled: model.cancelled.map((r) => ({ name: r.text, detail: `${when(r.cancelled.at)}에 거두셨습니다.` })),
    asks: model.asks,
    missed,
    missedItems: [
      ...model.unlinked.asks.map((a) => ({ name: a.what, detail: when(a.at) })),
      ...model.unlinked.messages.map((m) => ({ name: `${when(m.at)}에 하신 말씀`, detail: m.kind === '질문' ? '답한 기록을 찾지 못함' : '이어진 요구가 없음' })),
      ...model.unclassified.map((m) => ({ name: `${when(m.at)}에 하신 말씀`, detail: '아직 정리하지 못함' })),
    ],
    previous: prev.all.length ? {
      total: prev.all.length,
      joined: prev.joined.map(oldItem),
      kept: prev.kept.map(oldItem),
      pending: model.requirements.flatMap((r) => (r.pending || []).map((p) => ({ name: p.what, detail: `합친 곳: ${r.text}` }))),
      pendingCount: prev.pending.length,
      left: prev.left.map(oldItem),
      leftAsked: model.decisions.some((d) => d.list && d.list.from === 'left'),
    } : null,
  };
}

// 휴대폰 말풍선 하나에 들어갈 다섯 문장. 부르는 이름과 숫자는 페이지와 같다.
function briefing(view) {
  const s = [`${view.asOf}까지의 기록을 AI가 정리했고, 아직 확인을 받지 않은 내용입니다.`];
  const [first, ...others] = view.decisions;
  if (first) {
    // 답의 번호만 적으면 무엇을 받아들이는지 모른다. 맨 위 하나는 내용까지 적고 나머지는 페이지에서 보시게 한다.
    s.push(`정하실 것은 ${count(view.decisions.length)}입니다: ${first.name} “${first.question}”, 권하는 답은 ${first.recommended.number} ‘${first.recommended.name}’입니다.`);
    s.push(`“${first.reply}”처럼 답해 주시면 됩니다${others.length ? `(나머지 ${count(others.length)}은 페이지에서 내용을 보고 정하실 수 있음)` : ''}.`);
  } else s.push('지금 정하실 것은 없습니다.');
  if (view.since) {
    const strip = (t) => t.replace('확인했고, ', '확인해 ').replace(/못했습니다\.$/, '못했고').replace(/통과했습니다\.$/, '통과했고').replace(/나왔습니다\.$/, '나왔고');
    const two = view.changes.slice(0, 2).map((c) => c.text.replace('이 페이지를', `${quote(view.page)}를`).replace(/못했습니다\. 만든/, '못했고, 만든').replace(/고쳤다고 합니다\. /, '고쳤다고 하나 ').replace(/\. 그 가운데.*$/, '.'));
    s.push(`마지막으로 말씀하신 뒤 ${two.length === 2 ? `${strip(two[0])}, ${two[1]}` : two[0]}`);
  }
  const group = (key) => view.groups.find((g) => g.key === key);
  const state = ['now', 'failed', 'stale'].map(group).filter(Boolean).map((g) => `${g.name} ${count(g.items.length)}`);
  s.push(`요구 ${count(view.total)} 가운데 ${state.join(', ')}입니다.`);
  return s;
}

module.exports = { buildView, briefing, when, day, josa, times };
