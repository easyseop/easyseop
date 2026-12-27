// 계산 결과를 문장으로 옮긴다. 페이지와 짧은 보고가 같은 값을 쓰도록 여기서만 만든다.
// 읽는 사람을 직접 부른다. "소유자", "본인" 같은 말은 쓰지 않는다.
'use strict';

const WHO = { '다른 AI': '확인만 맡은 다른 AI가', 소유자: '직접', '실제 사용자': '처음 써 보는 다른 사람이' };
const TYPE_NAMES = { 제품: '제품에 관한 것', 문서: '조사와 설계 문서', 방식: '일하는 방식' };
const MARKS = ['①', '②', '③', '④', '⑤', '⑥'];
const LETTERS = ['가', '나', '다'];
const AGAIN = [
  { name: '고치는 방법을 바꾼다', effect: '왜 되풀이되는지부터 다시 봅니다. 이번 고침은 늦어집니다.' },
  { name: '같은 방법으로 계속 고친다', effect: '고치고 확인하는 일이 또 되풀이될 수 있습니다.' },
  { name: '여기서 멈춘다', effect: '남은 문제를 적어 두고 다른 일을 먼저 합니다.' },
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
const resultLine = (r, i) => ({ name: r.name, here: Boolean(r.here), detail: [when(r.at), r.here && i === 0 && '지금 보고 계신 것입니다'].filter(Boolean).join(' · '), title: [r.path, r.commit].filter(Boolean).join(' ') });

const VERDICT = { 통과: '통과', 실패: '통과하지 못함', '확인 못 함': '확인하지 못함' };
const checkItem = (c) => ({ name: c.name, detail: [VERDICT[c.verdict], when(c.at)].join(' · '), more: c.reason });

function verdictLine(c) {
  if (c.who === '소유자') return `${when(c.at)}에 직접 보시고 ${c.verdict === '통과' ? '됐다고 하셨습니다' : '아니라고 하셨습니다'}.`;
  const again = c.verdict === '실패' && c.streak >= 2 ? ` ${c.aspect} 확인에서 ${times(c.streak)} 연속입니다.` : '';
  return `${WHO[c.who]} ${when(c.at)}에 ${josa(c.aspect, '을', '를')} 확인했고, ${c.verdict === '통과' ? '통과했습니다' : '통과하지 못했습니다'}.${again}`;
}

const carriedLine = (c) => (c.who === '소유자' ? '앞 문장일 때 직접 보시고 아니라고 하셨습니다.' : `앞 문장일 때 ${c.aspect} 확인에서 ${times(c.streak)} 통과하지 못했고, 그 뒤 ${josa(c.aspect, '을', '를')} 다시 확인한 기록이 없습니다.`);
const changedLine = (r) => (r.meaningChanged ? '통과한 뒤 요구의 뜻이 바뀜' : '통과한 뒤 조건이 더해짐');

// 확인에 관한 말은 여기서 한 번만 만든다. 아무도 확인하지 않은 것은 묶음 이름이 이미 말하므로 적지 않는다.
function confirmation(r) {
  const out = [];
  if (r.split) out.push('확인이 엇갈립니다.');
  for (const c of [...r.fails, ...r.passes]) out.push(verdictLine(c), c.reason, c.caveat);
  if (r.fails.some((c) => c.version !== r.version.n)) out.push('그 뒤 문장이 바뀌었으나, 직접 다시 보신 기록은 없습니다.');
  if (r.state === '재확인 필요') out.push(`바뀌기 전에는 ${verdictLine(r.decisive)}`, '바뀐 뒤에는 확인한 기록이 없습니다.');
  for (const c of r.carried) out.push(carriedLine(c), c.reason);
  if (r.passes.length && r.failures) out.push(`그 전까지 모두 ${times(r.failures)} 통과하지 못했습니다.`);
  if (r.screenUnseen) out.push('화면은 확인하지 않았습니다.');
  if (r.state === '확인됨' && r.changedAfter.length) out.push('통과한 뒤 고쳤고, 다시 확인하지 않았습니다.');
  else if (r.fileChanges) out.push(`그 뒤 같은 파일이 ${times(r.fileChanges)} 바뀌었고, 다시 확인하지 않았습니다.`);
  if (r.state === '확인 실패') out.push(r.fixedAfterFailure ? '만든 AI가 그 뒤 고쳤다고 합니다. 다시 확인 전입니다.' : '그 뒤 고친 기록이 없습니다.');
  for (const c of r.checks) if (c.validity === '확인 못 함' && c.version === r.version.n) out.push(`${WHO[c.who]} ${when(c.at)}에 확인하려 했으나 하지 못했습니다.`, c.reason);
  return out.filter(Boolean);
}

// 통과가 말해 주지 않는 것. 적혀 있지 않은 것은 묶음 위에서 한 번에 모른다고 말한다.
function unseen(r) {
  if (!r.passes.length) return [];
  const list = [...new Set(r.passes.flatMap((c) => c.not_seen || []))];
  return list.length ? [`${list.join(', ')}.`] : [];
}

// 목록에서 문장 아래에 붙는 한 줄. 묶음 이름만으로는 알 수 없는 것이 있을 때만 쓴다.
function stateNote(r) {
  const n = [];
  const torn = r.fails.find((c) => c.torn);
  if (torn) n.push(`확인이 엇갈림: 같은 것을 두고 ${torn.aspect} 확인에서 통과와 통과하지 못함이 갈림`);
  else if (r.split) n.push(`확인이 엇갈림: ${r.checkedBy.map((w) => (w === '소유자' ? '직접 보시고 됐다고 하심' : `${WHO[w]} 확인해 통과`)).join(', ')}, ${r.rejectedBy.map((w) => (w === '소유자' ? '직접 보시고는 아니라고 하심' : `${WHO[w]} 확인해 통과하지 못함`)).join(', ')}`);
  else if (r.rejectedBy.includes('소유자')) n.push('직접 보시고 아니라고 하심');
  if (r.state === '확인됨') {
    if (r.checkedBy.includes('소유자')) n.push('직접 확인하심');
    else if (r.checkedBy.includes('실제 사용자')) n.push('처음 써 보는 다른 사람이 확인');
    if (r.failures) n.push(`${times(r.failures)} 통과하지 못한 뒤 통과`);
    if (r.screenUnseen) n.push('화면은 확인하지 않음');
    if (!r.changedAfter.length && r.fileChanges) n.push(`그 뒤 같은 파일이 ${times(r.fileChanges)} 바뀜`);
  }
  if (r.state === '확인 실패') n.push(r.fixedAfterFailure ? '만든 AI가 고쳤다고 함 · 다시 확인 전' : '고친 기록이 없음');
  if (r.state === '재확인 필요') n.push(changedLine(r));
  for (const c of r.carried) n.push(`앞 문장일 때 ${c.aspect} 확인에서 ${times(c.streak)} 통과하지 못함`);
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

const requirementView = (r, model) => ({
  id: r.id,
  type: r.type,
  rule: Boolean(r.rule),
  text: r.text,
  state: r.state,
  by: r.checkedBy,
  note: stateNote(r),
  linked: r.changedAfter.length > 0,
  here: r.changedAfter.some((x) => x.here),
  changed: r.changedAfter.length > 0 || r.fileChanges > 0,
  fixed: r.fixedAfterFailure,
  screenUnseen: r.screenUnseen,
  partial: r.partialOnly,
  said: saidLine(r),
  added: r.version.ai_added || [],
  goal: r.version.done_when,
  done: doneLine(r),
  results: [...r.results].reverse().map(resultLine),
  confirm: r.rule ? [] : confirmation(r),
  unseen: r.rule ? [] : unseen(r),
  broken: r.rule ? brokenLines(r) : [],
  violations: r.broken.length,
  looked: Boolean(r.looked),
  notes: [...(r.notes || []).map((n) => n.text), ...(r.unverified || [])],
  older: r.older.map((v) => ({ name: v.text, detail: when(v.at) })),
  joined: (r.continues || []).filter((id) => !(r.pending || []).some((p) => p.id === id)).map((id) => model.byId.get(id)).filter(Boolean).map((c) => c.text),
  pending: (r.pending || []).map((p) => p.what),
});

const fill = (text, model) => (text || '').replace(/\{(\w+)\}/g, (all, key) => ({
  deferred: model.requirements.filter((r) => r.state === '뒤로 미룸').length, joined: model.previous.joined.length + model.previous.pending.length, pending: model.previous.pending.length, left: model.previous.left.length,
}[key] ?? all));

// 여러 가지를 여쭐 때 "2번"만으로는 무엇의 답인지 모른다. 이름을 붙인 예를 결정마다 보인다.
function decisionView(d, model, project) {
  let base = d;
  if (d.type === '거듭 실패') {
    const note = project.again && Date.parse(project.again.at) <= Date.parse(model.asOf) ? project.again : null;
    base = {
      name: '고치는 방법', question: '거듭 통과하지 못한 것을 고치는 방법을 바꿀까요?',
      about: note ? note.text : '',
      list: { title: `거듭 통과하지 못한 요구 ${count(d.requirements.length)} 보기`, items: d.requirements.map((r) => { const c = [...r.fails, ...r.carried].sort((a, b) => b.streak - a.streak)[0]; return { name: r.text, detail: `${c.aspect} 확인에서 ${times(c.streak)} 연속 통과하지 못함` }; }) },
      options: AGAIN, recommended: AGAIN[0].name, why: '같은 방법으로 고쳐서는 나아지지 않았습니다.', if_none: note ? note.if_none : '같은 방법으로 계속 고칩니다.',
    };
  }
  const options = base.options.map((o, i) => ({ mark: MARKS[i], number: `${i + 1}번`, name: fill(o.name, model), effect: fill(o.effect, model), recommended: o.name === base.recommended }));
  const recommended = options.find((o) => o.recommended);
  let list = base.list || null;
  if (list && list.from === 'left') {
    const keep = new Set(list.keep || []);
    const pick = (f) => model.previous.left.filter(f).map((r) => ({ name: r.short || r.text, detail: '' }));
    list = { title: fill(list.title, model), groups: [{ name: '남기기를 권하는 것', items: pick((r) => keep.has(r.id)) }, { name: list.rest, items: pick((r) => !keep.has(r.id)) }].filter((g) => g.items.length), note: list.note };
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
  detail: [`답: ${d.answer.text}`, (d.later || []).length && `그 뒤: ${d.later.map((x) => x.text).join(', ')}`, d.acted && `지금: ${d.acted.text}`].filter(Boolean).join('. ').replace(/\.\. /g, '. '),
});

// 앞이 AI가 한 일이고, 뒤에 주신 답과 바뀐 요구가 온다.
function changeLines(change, page) {
  const { checks, results, answers, requirements } = change;
  const lines = [];
  const own = checks.filter((c) => c.who !== '소유자');
  if (own.length) {
    const n = own.length;
    const passed = own.filter((c) => c.verdict === '통과').length;
    const failed = own.filter((c) => c.verdict === '실패').length;
    const each = n === 1 ? '' : `${times(n)} 다 `;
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
    lines.push({ text, items: results.length > 1 ? results.map(resultLine) : [] });
  }
  if (!own.length && !results.length) lines.push({ text: '달라진 것이 없습니다.', items: [] });
  // 확인에서 통과하지 못해 고친 것뿐이면 한 줄로 말한다.
  if (own.length && results.length && results.every((r) => r.fix) && results[0].unseen && own.every((c) => c.verdict === '실패')) {
    const [seen, fixes] = lines.splice(-2);
    lines.push({ text: `${seen.text.replace('확인했고, ', '확인해 ').replace(/못했습니다\./, '못했습니다.')} 만든 AI가 고쳤다고 하나 다시 확인 전입니다.`, items: [...(fixes.items.length ? fixes.items : results.map(resultLine)), ...seen.items] });
  }
  if (answers.length) lines.push({ text: `주신 답 ${count(answers.length)}을 기록했습니다.`, items: answers.map(answerItem) });
  const changed = requirements.filter((r) => r.older.length);
  if (changed.length) lines.push({ text: `말씀에 따라 요구 ${count(changed.length)}을 바꿨습니다.`, items: changed.map((r) => ({ name: r.text, detail: `이전: ${r.older[0].text}` })) });
  return lines;
}

const passed = (v) => v.state === '확인됨';
const GROUPS = [
  { key: 'now', name: '지금 상태로 확인된 것', of: (v) => passed(v) && !v.changed, always: true },
  { key: 'stale', name: (items) => (items.every((v) => v.here) ? '통과한 뒤 페이지를 고쳐 다시 확인해야 함' : '통과한 뒤 바뀌어 다시 확인해야 함'), of: (v) => passed(v) && v.changed },
  { key: 'again', name: '요구가 바뀌어 다시 확인해야 함', of: (v) => v.state === '재확인 필요' },
  { key: 'failed', name: '확인에서 통과하지 못함', of: (v) => v.state === '확인 실패' },
  { key: 'claimed', name: '만든 AI만 됐다고 함 · 다른 AI는 확인 전', of: (v) => v.state === '보고만 있음' },
  { key: 'none', name: '아직 끝내지 못함', of: (v) => v.state === '시작 전' },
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
  if (key === 'stale') return join(some((v) => !v.linked, '같은 파일이 바뀐 것만 앎. 틀렸다는 뜻은 아님'), some((v) => v.screenUnseen, '화면을 확인하지 않음'));
  if (key === 'now') return some((v) => v.screenUnseen, '화면을 확인하지 않음');
  if (key === 'failed') return some((v) => v.fixed, '만든 AI가 고쳤다고 함 · 다시 확인 전');
  if (key === 'none') return some((v) => v.partial, '일부만 됨');
  if (key === 'rules') { const n = items.filter((v) => v.violations).length; const u = items.filter((v) => !v.violations && !v.looked).length; return join(n && `AI가 ${count(n)}을 어긴 적 있음`, u && `${count(u)}은 확인하지 않음`); }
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
    const caution = silent ? `${count(silent)}은 확인 기록에 무엇을 보지 않았는지 적혀 있지 않습니다. 모두 보았다는 뜻은 아닙니다.` : '';
    const kinds = (g.key === 'rules' ? RULE_KINDS : Object.keys(TYPE_NAMES).map((t) => ({ name: TYPE_NAMES[t], of: (v) => v.type === t })))
      .map((k) => ({ name: k.name, items: items.filter(k.of) })).filter((k) => k.items.length);
    return { key: g.key, name: typeof g.name === 'function' ? g.name(items) : g.name, gloss, items, kinds, shared, caution, always: Boolean(g.always) };
  }).filter((g) => g.items.length || g.always);
}

function guessViews(model) {
  const deferred = model.requirements.filter((r) => r.state === '뒤로 미룸').map((r) => r.text);
  const view = (g) => ({ text: fill(g.text, model), items: g.list === 'deferred' ? deferred : [] });
  const past = (g) => g.ended && model.mark;
  const top = model.guesses.filter((g) => g.rank && !past(g)).sort((a, b) => a.rank - b.rank).slice(0, LETTERS.length);
  return { top: top.map((g, i) => ({ letter: LETTERS[i], ...view(g) })), rest: model.guesses.filter((g) => !top.includes(g) && !past(g)).map((g) => view(g).text) };
}

// 믿기 쉬운 숫자 옆에 한 번만 적는다. 견준 적이 없으면 그렇게 말한다.
function comparisonLine(c) {
  if (!c) return '빠진 요청이 있는지 원문과 견준 적이 없습니다.';
  const bent = c.sentences ? `, 요구 ${c.sentences}건 가운데 ${c.bent}건쯤은 뜻이 달랐습니다` : '';
  return `${WHO[c.who]} 원문과 견준 결과(${day(c.at)}), 요청 약 ${c.asks}건 가운데 ${c.missing}건쯤이 빠져 ${bent ? '있었고' : '있었습니다'}${bent}. ${c.now ? `${c.now} ` : ''}더 있을 수 있습니다.`;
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
    since: model.since ? when(model.since) : null,
    changes: changeLines(model.changes, ledger.project.page),
    wide: model.wide ? { from: model.wide.text ? `${day(model.wide.at)} ${model.wide.text}부터` : `${when(model.wide.at)}에 말씀하신 뒤부터`, changes: changeLines(model.wide, ledger.project.page) } : null,
    risk: model.unpushed && ledger.project.local_only ? ledger.project.local_only : '',
    total: views.length,
    groups: groupsOf(views),
    comparison: comparisonLine(model.comparison),
    // 한 번만 말한다. 요구마다 되풀이하지 않는다.
    nobody: [!views.some((v) => v.by.includes('소유자')) && '직접 됐다고 하신 요구: 0건.', !views.some((v) => v.by.includes('실제 사용자')) && '처음 보는 사람이 써 본 일: 없음.'].filter(Boolean),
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
      joined: prev.joined.map((r) => r.text),
      pending: model.requirements.flatMap((r) => (r.pending || []).map((p) => ({ name: p.what, detail: `합친 곳: ${r.text}` }))),
      pendingCount: prev.pending.length,
      left: prev.left.map((r) => r.text),
      leftAsked: model.decisions.some((d) => d.list && d.list.from === 'left'),
    } : null,
  };
}

// 휴대폰 말풍선 하나에 들어갈 다섯 문장. 질문의 문구와 숫자는 페이지와 같다.
function briefing(view) {
  const s = [`${view.asOf}까지의 기록을 AI가 정리했고, 맞는지 아직 직접 확인하지 않으셨습니다.`];
  const [first, ...others] = view.decisions;
  if (first) {
    const say = (d) => `${d.name} “${d.question}”(권하는 답 ${d.recommended.number})`;
    s.push(`정하실 것은 ${count(view.decisions.length)}입니다: ${[say(first), ...others.map((d) => (d.ranked ? say(d) : `${d.name}(권하는 답 ${d.recommended.number})`))].join(', ')}.`);
    s.push(`${others.length ? `“${first.reply}”처럼 이름과 번호로, 또는 “모두 권하는 대로”라고` : `“${first.reply}”처럼`} 답해 주시면 됩니다.`);
  } else s.push('지금 정하실 것은 없습니다.');
  if (view.since) {
    const strip = (t) => t.replace('확인했고, ', '확인해 ').replace(/못했습니다\.$/, '못했고').replace(/통과했습니다\.$/, '통과했고').replace(/나왔습니다\.$/, '나왔고');
    const two = view.changes.slice(0, 2).map((c) => c.text.replace('이 페이지를', `${quote(view.page)}를`).replace(/못했습니다\. 만든/, '못했고, 만든').replace(/고쳤다고 합니다\. /, '고쳤다고 하나 ').replace(/\. 그 가운데.*$/, '.'));
    s.push(`마지막으로 말씀하신 뒤 ${two.length === 2 ? `${strip(two[0])}, ${two[1]}` : two[0]}`);
  }
  const n = (...keys) => view.groups.filter((g) => keys.includes(g.key)).reduce((t, g) => t + g.items.length, 0);
  const state = [`지금 상태로 확인된 것은 ${count(n('now'))}`, n('stale', 'again', 'failed') && `다시 확인해야 할 것은 ${count(n('stale', 'again', 'failed'))}`, n('claimed') && `만든 AI만 됐다고 하는 것은 ${count(n('claimed'))}`].filter(Boolean);
  s.push(`요구 ${count(view.total)} 가운데 ${state.join(', ')}입니다.`);
  return s;
}

module.exports = { buildView, briefing, when, day, josa, times };
