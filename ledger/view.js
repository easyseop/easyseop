// 계산 결과를 문장으로 옮긴다. 페이지와 짧은 보고가 같은 값을 쓰도록 여기서만 만든다.
// 읽는 사람을 직접 부른다. "소유자", "본인" 같은 말은 쓰지 않는다.
'use strict';

const WHO = { '다른 AI': '만들지 않은 AI가', 소유자: '직접', '실제 사용자': '처음 써 보는 다른 사람이' };
const TYPE_NAMES = { 제품: '제품에 관한 것', 문서: '조사와 설계 문서', 방식: '일하는 방식' };
const NUMBERS = ['①', '②', '③', '④', '⑤', '⑥'];
const LETTERS = ['가', '나', '다'];
const AGAIN = [
  { name: '방식을 바꾼다', effect: '왜 되풀이되는지부터 다시 보므로, 이번 고침은 늦어집니다.' },
  { name: '같은 방식으로 계속 고친다', effect: '고치고 확인하는 일이 또 되풀이될 수 있습니다.' },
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
const lastOf = (list) => list[list.length - 1];

// 앞에 오는 글자의 받침에 따라 조사를 고른다.
function josa(word, withFinal, without) {
  const plain = word.replace(/[’”)\s]+$/, '');
  const code = plain.charCodeAt(plain.length - 1) - 0xac00;
  return word + (code >= 0 && code < 11172 && code % 28 ? withFinal : without);
}
const quote = (s) => `‘${s}’`;

// 변경 번호와 위치는 화면에 글로 쓰지 않고 말풍선에만 둔다.
const resultLine = (r, i) => ({ name: r.name, here: Boolean(r.here), doc: r.kind === '문서', detail: [when(r.at), r.here && i === 0 && '지금 보고 계신 것입니다'].filter(Boolean).join(' · '), title: [r.path, r.commit].filter(Boolean).join(' ') });

const VERDICT = { 통과: '통과', 실패: '통과하지 못함', '확인 못 함': '확인하지 못함' };
const checkItem = (c) => ({ name: c.name, detail: [`${WHO[c.who]} 확인`, VERDICT[c.verdict], when(c.at)].join(' · '), more: c.reason });

function verdictLine(c, times) {
  if (c.who === '소유자') return `${when(c.at)}에 직접 보시고 ${c.verdict === '통과' ? '됐다고 하셨습니다' : '아니라고 하셨습니다'}.`;
  return `${WHO[c.who]} ${when(c.at)}에 ${josa(c.aspect, '을', '를')} 확인했고, ${c.verdict === '통과' ? '통과했습니다' : `통과하지 못했습니다${times >= 2 ? `(${times}번 연속)` : ''}`}.`;
}

// 확인에 관한 말은 여기서 한 번만 만든다. 아무도 확인하지 않은 것은 묶음 이름이 이미 말하므로 적지 않는다.
function confirmation(r) {
  const out = [];
  if (r.split) out.push('확인이 엇갈립니다.');
  for (const c of [...r.fails, ...r.passes]) out.push(verdictLine(c, c.verdict === '실패' ? r.failures : 0), ...[c.reason, c.caveat].filter(Boolean));
  if (r.state === '재확인 필요') out.push(`바뀌기 전에는 ${verdictLine(r.decisive)}`, '바뀐 뒤에는 확인한 기록이 없습니다.');
  if (r.carried) out.push(`앞 문장일 때 확인에서 ${r.carried.failures}번 통과하지 못했습니다.`, r.carried.check.reason, '문장이 바뀐 뒤에는 확인한 기록이 없습니다.');
  if (r.screenUnseen) out.push('화면은 확인하지 않았습니다.');
  if (r.state === '확인됨' && r.changedAfter.length) out.push('그 뒤 바뀐 것은 다시 확인하지 않았습니다.');
  if (r.state === '확인 실패') out.push(r.fixedAfterFailure ? '그 뒤 고쳤으나 다시 확인한 기록은 없습니다.' : '아직 고친 기록이 없습니다.');
  for (const c of r.checks) if (c.validity === '확인 못 함' && c.version === r.version.n) out.push(`${WHO[c.who]} ${when(c.at)}에 확인하려 했으나 하지 못했습니다.`, c.reason);
  return out.filter(Boolean);
}

// 목록에서 문장 아래에 붙는 한 줄. 묶음 이름만으로는 알 수 없는 것이 있을 때만 쓴다.
function stateNote(r) {
  const n = [];
  if (r.split) n.push(`확인이 엇갈림: ${r.checkedBy.map((w) => `${WHO[w]} ${w === '소유자' ? '됐다고 하심' : '확인해 통과'}`).join(', ')}, ${r.rejectedBy.map((w) => (w === '소유자' ? '직접 보시고는 아니라고 하심' : `${WHO[w]} 확인해 통과하지 못함`)).join(', ')}`);
  else if (r.rejectedBy.includes('소유자')) n.push('직접 보시고 아니라고 하심');
  if (r.state === '확인됨') {
    if (r.screenUnseen) n.push('화면은 확인하지 않음');
    if (r.changedAfter.length) n.push('그 뒤 바뀜');
  }
  if (r.state === '확인 실패') n.push(r.fixedAfterFailure ? '고쳤으나 다시 확인하지 않음' : '아직 고친 기록이 없음');
  if (r.state === '재확인 필요') n.push('통과한 뒤 요구의 뜻이 바뀜');
  if (r.carried) n.push(`앞 문장일 때는 ${r.carried.by.includes('소유자') ? '직접 보시고 아니라고 하심' : '확인 통과 못 함'} (${r.carried.failures}번)`);
  if (r.partialOnly) n.push('초안만 있음');
  if (r.state === '어긴 기록 있음') n.push(`어긴 기록 ${r.broken.length}건, ${day(lastOf(r.broken).at)}`);
  return n.join(' · ');
}

function doneLine(r) {
  if (r.rule) return '';
  const report = lastOf(r.reports || []);
  if (report) return report.text;
  if (r.partialOnly) return '초안만 있습니다.';
  if (!r.results.length) return '아직 없습니다.';
  return r.results.length === 1 ? '' : `${r.results.length}번 만들거나 고쳤고, 마지막은 ${quote(lastOf(r.results).name)}입니다.`;
}

const requirementView = (r, model) => ({
  id: r.id,
  type: r.type,
  rule: Boolean(r.rule),
  text: r.text,
  state: r.state,
  by: r.checkedBy,
  note: stateNote(r),
  changed: r.changedAfter.length > 0,
  fixed: r.fixedAfterFailure,
  partial: r.partialOnly,
  said: r.version.read_by_ai
    ? `${when(r.version.at)}의 말씀을 AI가 이렇게 짐작했습니다. 이 문장대로 말씀하신 것은 아닙니다.`
    : `${when(r.version.at)}${r.older.length ? (r.version.change === '바꿈' ? '에 이렇게 바꾸기로 하셨습니다.' : '에 더하신 말씀까지 담았습니다.') : ''}`,
  goal: r.version.done_when,
  done: doneLine(r),
  results: [...r.results].reverse().map(resultLine),
  confirm: r.rule ? [] : confirmation(r),
  broken: (r.broken || []).map((b) => ({ name: b.what, detail: `${when(b.at)}에 ${b.found}. ${b.now || ''}`.trim() })),
  notes: [
    ...(r.deferred ? [`${when(r.deferred.at)}에 작게 시작하기로 하시면서 뒤로 미뤘습니다. 하나씩 여쭙지는 않았습니다.`] : []),
    ...(r.notes || []).map((n) => n.text),
    ...(r.unverified || []),
  ],
  older: r.older.map((v) => ({ name: v.text, detail: when(v.at) })),
  continues: (r.continues || []).map((id) => model.byId.get(id)).filter(Boolean).map((c) => c.text),
});

function decisionView(d) {
  const base = d.type === '거듭 실패'
    ? {
      question: '고쳐도 거듭 통과하지 못한 것이 있습니다. 방식을 바꿀까요?',
      about: d.requirements.map((r) => `“${r.text}” ${(r.decisive && r.failures) || r.carried.streak}번 연속 통과하지 못했습니다.`),
      options: AGAIN, recommended: AGAIN[0].name, why: '같은 방법으로 고쳐서는 나아지지 않았습니다.',
    }
    : { ...d, about: d.about ? [d.about] : [] };
  const options = base.options.map((o, i) => ({ number: NUMBERS[i], name: o.name, effect: o.effect, recommended: o.name === base.recommended }));
  return {
    question: base.question,
    short: base.short || base.question,
    about: base.about,
    list: base.list || null,
    options,
    recommended: options.find((o) => o.recommended),
    why: base.why,
    late: base.if_none ? `답이 없으면 ${base.if_none}` : base.blocks || '',
    undo: base.undo || '',
    asked: d.type === '거듭 실패' ? '' : `${when(d.at)}에 처음 여쭈었습니다.`,
  };
}

const answerItem = (d) => ({
  name: d.question,
  detail: [`답: ${d.answer.text}`, (d.later || []).length && `그 뒤: ${d.later.map((x) => x.text).join(', ')}`, d.acted && `지금: ${d.acted.text}`].filter(Boolean).join('. ').replace(/\.\. /g, '. '),
});

// 앞이 AI가 한 일이고, 뒤에 주신 답과 바뀐 요구가 온다.
function changeLines(change) {
  const { checks, results, answers, requirements } = change;
  const lines = [];
  if (checks.length) {
    const own = checks.filter((c) => c.who !== '소유자');
    const passed = own.filter((c) => c.verdict === '통과').length;
    const failed = own.filter((c) => c.verdict === '실패').length;
    if (own.length) {
      const verdict = !passed ? (own.length === 1 ? '통과하지 못했습니다' : '모두 통과하지 못했습니다') : !failed ? '통과했습니다' : `${passed}번 통과하고 ${failed}번 통과하지 못했습니다`;
      const targets = [...new Set(own.map((c) => c.target || ''))];
      const target = targets.length === 1 && targets[0] ? `${josa(quote(targets[0]), '을', '를')} ` : '';
      // 한 가지를 되풀이한 것인지, 여러 곳이 잘못된 것인지 알 수 있게 한다.
      const subjects = new Map();
      for (const c of own.filter((x) => x.verdict === '실패')) { const s = c.name.replace(/의 (기능|화면|내용) 확인$/, ''); subjects.set(s, (subjects.get(s) || 0) + 1); }
      const [top, times] = [...subjects].sort((a, b) => b[1] - a[1])[0] || ['', 0];
      lines.push({
        text: `만들지 않은 AI가 ${target}${own.length}번 확인해 ${verdict}.${failed >= 5 && times > failed / 2 ? ` 그 가운데 ${times}번은 ${quote(top)} 하나를 되풀이한 것입니다.` : ''}`,
        items: own.map(checkItem),
      });
    }
  }
  if (results.length) {
    const docs = results.filter((r) => r.kind === '문서');
    const code = results.filter((r) => r.kind !== '문서');
    // 고친 것은 무엇을 고쳤는지로 부른다. 목록에는 모두 나온다.
    const fresh = code.filter((r) => !r.fix);
    const words = [docs.length && `문서 ${count(docs.length)}`, code.length && ((fresh.length || code.length) === 1 ? quote((fresh[0] || code[0]).name) : `새로 만들거나 고친 것 ${count(code.length)}`)].filter(Boolean).join(docs.length ? '과 ' : '');
    const unseen = results.length === 1 && results[0].unseen;
    lines.push({ text: unseen && results[0].fix ? '지적받은 곳을 고쳤으나 다시 확인한 기록은 없습니다.' : unseen ? `${josa(words, '이', '가')} 나왔고, 그 뒤 확인한 기록은 없습니다.` : `${josa(words, '이', '가')} 나왔습니다.`, items: results.length > 1 ? results.map(resultLine) : [] });
  }
  if (!checks.length && !results.length) lines.push({ text: '달라진 것이 없습니다.', items: [] });
  if (answers.length) lines.push({ text: `주신 답 ${count(answers.length)}을 기록했습니다.`, items: answers.map(answerItem) });
  const changed = requirements.filter((r) => r.older.length);
  if (changed.length) lines.push({ text: `말씀에 따라 요구 ${count(changed.length)}을 바꿨습니다.`, items: changed.map((r) => ({ name: r.text, detail: `이전: ${r.older[0].text}` })) });
  return lines;
}

const GROUPS = [
  { key: 'owner', name: '직접 확인하심', of: (v) => v.state === '확인됨' && v.by.includes('소유자') },
  { key: 'user', name: '처음 써 보는 다른 사람이 확인해 통과', of: (v) => v.state === '확인됨' && !v.by.includes('소유자') && v.by.includes('실제 사용자') },
  { key: 'ai', name: '만들지 않은 AI가 확인해 통과', of: (v) => v.state === '확인됨' && v.by.length === 1 && v.by[0] === '다른 AI', always: true },
  { key: 'again', name: '다시 확인해야 함', of: (v) => v.state === '재확인 필요' },
  { key: 'failed', name: '확인에서 통과하지 못함', of: (v) => v.state === '확인 실패', short: '통과하지 못함' },
  { key: 'claimed', name: '만든 AI가 됐다고 함 · 확인 전', of: (v) => v.state === '보고만 있음', short: '만든 AI가 됐다고 하나 확인 전' },
  { key: 'none', name: '아직 안 함', of: (v) => v.state === '시작 전' },
  { key: 'later', name: '뒤로 미룸', of: (v) => v.state === '뒤로 미룸' },
  { key: 'rules', name: '계속 지킬 것', of: (v) => v.rule },
];

function groupGloss(key, items) {
  const some = (f, words) => { const n = items.filter(f).length; return n ? (n === items.length ? `${n > 1 ? '모두 ' : ''}${words}` : `${count(n)}은 ${words}`) : ''; };
  if (['ai', 'owner', 'user'].includes(key)) return some((v) => v.changed, '그 뒤 바뀜');
  if (key === 'failed') return some((v) => v.fixed, '고쳤으나 다시 확인하지 않음');
  if (key === 'none') return some((v) => v.partial, '초안만 있음');
  if (key === 'rules') return some((v) => v.broken.length, '어긴 기록 있음') || '어긴 기록 없음';
  return '';
}

function groupsOf(views) {
  return GROUPS.map((g) => {
    let items = views.filter(g.of).sort((a, b) => (g.key === 'rules' ? b.broken.length - a.broken.length : 0));
    const gloss = groupGloss(g.key, items);
    // 묶음 이름 아래에 "모두"라고 적었으면 항목마다 되풀이하지 않는다.
    if (gloss && items.length > 1 && items.every((v) => v.note === items[0].note)) items = items.map((v) => ({ ...v, note: '' }));
    const kinds = Object.keys(TYPE_NAMES).map((t) => ({ name: TYPE_NAMES[t], items: items.filter((v) => v.type === t) })).filter((k) => k.items.length);
    return { key: g.key, name: g.name, short: g.short || g.name, gloss, items, kinds, always: Boolean(g.always) };
  }).filter((g) => g.items.length || g.always);
}

function guessViews(model) {
  const lists = { deferred: model.requirements.filter((r) => r.state === '뒤로 미룸').map((r) => r.text), left: model.previous.left.map((r) => r.text) };
  const fill = (g) => ({ text: g.text.replace('{deferred}', lists.deferred.length).replace('{left}', lists.left.length), title: g.list_title || '', items: g.list ? lists[g.list] : [] });
  const past = (g) => g.ended && model.mark;
  const top = model.guesses.filter((g) => g.rank && !past(g)).sort((a, b) => a.rank - b.rank).slice(0, LETTERS.length);
  return { top: top.map((g, i) => ({ letter: LETTERS[i], ...fill(g) })), rest: model.guesses.filter((g) => !top.includes(g)).map((g) => fill(g).text) };
}

function buildView(model, ledger) {
  const views = model.requirements.map((r) => requirementView(r, model));
  const missed = model.unlinked.asks.length + model.unlinked.messages.length + model.unclassified.length;
  const today = (t) => (day(t) === day(model.asOf) ? '오늘 ' : '');
  return {
    project: ledger.project.name,
    page: ledger.project.page || ledger.project.name,
    asOf: when(model.asOf),
    decisions: model.decisions.map(decisionView),
    since: model.since ? when(model.since) : null,
    changes: changeLines(model.changes),
    wide: model.wide ? { title: model.wide.text ? `${today(model.wide.at)}${model.wide.text}` : '그 전에 다녀가신 뒤', at: when(model.wide.at), changes: changeLines(model.wide) } : null,
    total: views.length,
    groups: groupsOf(views),
    // 한 번만 말한다. 요구마다 되풀이하지 않는다.
    nobody: [['소유자', '직접 확인하신 것'], ['실제 사용자', '처음 보는 사람이 써 본 것']].filter(([w]) => !views.some((v) => v.by.includes(w))).map(([, name]) => name),
    guesses: guessViews(model),
    cancelled: model.cancelled.map((r) => ({ name: r.text, detail: `${when(r.cancelled.at)}에 거두셨습니다.` })),
    asks: model.asks,
    missed,
    missedItems: [
      ...model.unlinked.asks.map((a) => ({ name: a.what, detail: when(a.at) })),
      ...model.unlinked.messages.map((m) => ({ name: `${when(m.at)}에 하신 말씀`, detail: m.kind === '질문' ? '답한 기록이 없음' : '이어진 요구가 없음' })),
      ...model.unclassified.map((m) => ({ name: `${when(m.at)}에 하신 말씀`, detail: '아직 정리하지 못함' })),
    ],
    previous: model.previous.all.length ? {
      name: `${day(model.mark ? model.mark.at : model.previous.all[0].previous.at)} ${model.mark?.before || '방향을 바꾸시기 전'}의 요구`,
      total: model.previous.all.length,
      continued: model.previous.continued.map((r) => r.text),
      left: model.previous.left.map((r) => r.text),
      reset: `${model.mark ? '새로 만들기로 하셔서' : '방향을 바꾸셔서'} 이전 확인은 세지 않습니다.`,
    } : null,
    messages: model.messages,
  };
}

// 다섯 문장을 넘기지 않는다. 이것만 읽어도 뜻이 통해야 하므로 "이 페이지" 같은 말은 쓰지 않는다.
function briefing(view) {
  const s = [`${view.asOf}까지의 대화와 작업을 AI가 정리했고, 아직 확인받기 전입니다.`];
  const d = view.decisions[0];
  if (d) s.push(`정하실 것은 ${count(view.decisions.length)}${view.decisions.length > 1 ? '이고 가장 급한 것은' : '으로,'} “${d.short}”이며, 권하는 답은 “${d.recommended.name}”입니다.`);
  else s.push('지금 정하실 것은 없습니다.');
  if (view.since) {
    const strip = (t) => t.replace(/나왔습니다\.$/, '나왔고').replace(/못했습니다\.$/, '못했고').replace(/통과했습니다\.$/, '통과했고');
    const two = view.changes.slice(0, 2).map((c) => c.text);
    s.push(`마지막으로 말씀하신 뒤(${view.since}) ${two.length === 2 ? `${strip(two[0])}, ${two[1]}` : two[0]}`);
  }
  s.push(`지금의 요구 ${count(view.total)}은 ${view.groups.map((g) => `${g.short} ${count(g.items.length)}${g.key === 'ai' && g.gloss ? `(${g.gloss})` : ''}`).join(', ')}입니다.`);
  if (view.guesses.top.length) s.push(`${quote(view.page)}에 AI가 어떻게 이해했는지 ${view.guesses.top.length}가지를 적어 두었으니, 맞는지 아닌지만 알려 주세요.`);
  return s;
}

module.exports = { buildView, briefing, when, day, josa };
