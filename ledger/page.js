// 한 페이지. 외부 자원과 스크립트 없이 <details>만으로 펼친다.
'use strict';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const FIRST = 3;

// 누르면 열리는 줄. "열기"와 "접기"는 CSS가 붙인다. 이 글자가 없는 줄은 눌리지 않는다.
const fold = (cls, label, body) => `<details class="${cls}"><summary><span class="t">${label}</span></summary><div class="in">${body}</div></details>`;

// 세 줄을 먼저 보이고 나머지는 접는다. 하나만 남으면 접지 않고 그냥 보인다.
function capped(items, render, unit = '건') {
  if (!items.length) return '';
  const list = (part) => `<ul>${part.map((x) => `<li>${render(x)}</li>`).join('')}</ul>`;
  if (items.length <= FIRST + 1) return list(items);
  return list(items.slice(0, FIRST)) + fold('more', `${items.length - FIRST}${unit} 더`, list(items.slice(FIRST)));
}

const named = (x) => `<span${x.title ? ` title="${esc(x.title)}"` : ''}>${esc(x.name)}</span>${x.detail ? `<small>${esc(x.detail)}</small>` : ''}${x.more ? `<small>${esc(x.more)}</small>` : ''}`;
const paragraphs = (list) => list.filter(Boolean).map((t) => `<p>${esc(t)}</p>`).join('');
const row = (term, body) => (body ? `<div><dt>${term}</dt><dd>${body}</dd></div>` : '');

// 나온 것은 이름을 불러 달라고 안내한다. "이 결과"는 대화에서 무엇인지 알 수 없다.
function output(done, results) {
  const see = results.find((x) => !x.here);
  const how = see ? `<p class="quiet">대화에서 “${esc(see.name)} 보여 달라”고 하시면 됩니다.</p>` : '';
  const list = results.length > 1 ? fold('more', `나온 것 ${results.length}건`, capped(results, named)) + how : results.length ? capped(results, named) + how : '';
  return paragraphs([done]) + list;
}

function requirementBody(r) {
  return `<dl>
${r.rule ? row('어긴 기록', capped(r.broken, named)) : row('한 일', output(r.done, r.results))}
${row('확인', r.confirm.length ? `<p>${r.confirm.map(esc).join(' ')}</p>` : '')}
${row('그 확인에서 보지 않은 것', paragraphs(r.unseen))}
${row('AI가 정한 통과 기준', paragraphs([r.goal]))}
${row('말씀하신 때', paragraphs([r.said]))}
${row('말씀에 없고 AI가 덧붙인 것', paragraphs(r.added))}
${row('알아 두실 것', paragraphs(r.notes))}
${row('바뀌기 전 문장', capped(r.older, named))}
${row('합쳤으나 됐는지 확인할 기준을 아직 정하지 못한 것', capped(r.pending, esc))}
${row('이 요구에 합친 이전 요구 (따로 세지 않음)', capped(r.joined, named))}
</dl>`;
}

const requirement = (r) => fold('req', `${esc(r.text)}${r.note ? `<small>${esc(r.note)}</small>` : ''}`, requirementBody(r));

const optionList = (d) => `<ul class="options">${d.options.map((o) => `<li><b>${o.mark} ${esc(o.name)}</b>${o.recommended ? ' <span class="pick">권하는 답</span>' : ''}<small>${esc(o.effect)}</small></li>`).join('')}</ul>`;

function decisionBody(d) {
  const list = d.list && fold('line', esc(d.list.title), `${d.list.groups.map((g) => `${g.name ? `<h4>${esc(g.name)}</h4>` : ''}<ul>${g.items.map((x) => `<li>${named({ name: x.name, detail: x.detail, title: x.path })}</li>`).join('')}</ul>`).join('')}${d.list.note ? `<p class="quiet">${esc(d.list.note)}</p>` : ''}`);
  return `${paragraphs([d.about])}
${list || ''}
${optionList(d)}
<p>권하는 까닭: ${esc(d.why)}</p>
<p class="quiet">답하실 때: “${esc(d.reply)}”. ${esc([d.late, d.undo].filter(Boolean).join(' '))}</p>`;
}

// 가장 중요한 하나만 크게 보인다. 나머지도 이름과 질문이 바로 보이게 한 줄씩 둔다.
function decisions(v) {
  if (!v.decisions.length) return '<section><h2 class="big calm">지금 정하실 것이 없습니다.</h2></section>';
  const [first, ...others] = v.decisions;
  return `<section class="decide"><h2 class="kicker">정할 것 ${v.decisions.length}건</h2>
<h3 class="big">${esc(first.question)}</h3>
${decisionBody(first)}
${others.map((d) => fold('req next', `<b>${esc(d.name)}</b>: ${esc(d.question)}<small>권하는 답 ${d.recommended.mark} ${esc(d.recommended.name)}</small>`, decisionBody(d))).join('')}
${others.length ? '<p class="quiet">“모두 권하는 대로”도 됩니다.</p>' : ''}</section>`;
}

const change = (c) => (c.items.length ? fold('line', esc(c.text), capped(c.items, named)) : `<p class="plain">${esc(c.text)}</p>`);

// 답하신 것 가운데 아직 끝나지 않은 일. 무엇이 어디까지 됐는지가 닫힌 채로 보인다.
const itemList = (items) => `<ul>${items.map((x) => `<li>${named({ ...x, title: x.path })}</li>`).join('')}</ul>`;
const underway = (v) => (v.underway.length ? `<section><h2>정하신 대로 하고 있는 것</h2>
${v.underway.map((d) => fold('line', esc(d.text), `${paragraphs(d.detail)}${d.list ? `<h4>${esc(d.list.title)}</h4>${itemList(d.list.items)}${d.list.note ? `<p class="quiet">${esc(d.list.note)}</p>` : ''}` : ''}`)).join('\n')}
</section>` : '');

function group(g) {
  const label = `${esc(g.name)}${g.gloss ? `<small>${esc(g.gloss)}</small>` : ''}`;
  if (!g.items.length) return `<p class="count"><span class="t">${label}</span><b>0건</b></p>`;
  const shared = g.shared ? `<div class="shared"><p>${g.items.length}건 모두 같은 결과물입니다. ${esc(g.shared.done)}</p>${output('', g.shared.results)}</div>` : '';
  const body = shared + paragraphs([g.caution]) + (g.kinds.length > 1
    ? g.kinds.map((k) => `<h3>${esc(k.name)} ${k.items.length}건</h3>${capped(k.items, requirement)}`).join('')
    : capped(g.items, requirement));
  return `<details class="group"><summary class="count"><span class="t">${label}</span><b>${g.items.length}건</b></summary>${body}</details>`;
}

const plainList = (items, unit) => `<div class="texts">${capped(items, typeof items[0] === 'string' ? esc : named, unit)}</div>`;
const tail = (label, gloss, n, body) => `<details class="group"><summary class="count"><span class="t">${esc(label)}${gloss ? `<small>${esc(gloss)}</small>` : ''}</span><b>${n}</b></summary>${body}</details>`;

const CSS = `
:root{color-scheme:light dark;--bg:#fff;--ink:#1a1c1e;--soft:#565b61;--rule:#d9dcdf;--ask:#a83c0b}
@media (prefers-color-scheme:dark){:root{--bg:#15171a;--ink:#eceef0;--soft:#a9afb6;--rule:#363b41;--ask:#ff9f6e}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:1rem/1.5 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Noto Sans KR","Noto Sans CJK KR","Malgun Gothic",sans-serif;word-break:keep-all;overflow-wrap:anywhere}
main{max-width:36rem;margin:0 auto;padding:1rem 1.25rem 1.25rem}
header{color:var(--soft)}
h1{font-size:1rem;font-weight:700;color:var(--ink);margin:0;line-height:1.5}
h2{font-size:1.0625rem;font-weight:700;margin:0 0 .25rem;line-height:1.5}
h3{font-size:1rem;font-weight:700;margin:1.5rem 0 .25rem;color:var(--soft)}
p{margin:.35rem 0}
header p{margin:0;font-size:1rem}
section{margin-top:1.3rem}
.decide,section:first-of-type{margin-top:1.25rem}
.kicker{color:var(--ask);font-size:1rem;margin:0 0 .15rem}
h4{font-size:1rem;margin:.75rem 0 0;color:var(--soft)}
.pick{color:var(--ask);font-weight:700;font-size:1rem}
.big{color:var(--ink);font-size:1.5rem;line-height:1.36;letter-spacing:-.02em;margin:0 0 .6rem;text-wrap:pretty}
.quiet,small{color:var(--soft)}
small{display:block;font-size:1rem;line-height:1.45;font-weight:400}
ul{list-style:none;margin:.35rem 0;padding:0}
li{margin:.5rem 0}
.options{margin:.6rem 0 .75rem}
.options li{margin:.4rem 0}
.options small{padding-left:1.35em}
summary{list-style:none;cursor:pointer;display:flex;justify-content:space-between;align-items:baseline;gap:0 .75rem;flex-wrap:wrap;min-height:44px;padding:.55rem 0}
summary::-webkit-details-marker{display:none}
summary::after{content:"열기";content:"열기" / "";flex:none;color:var(--soft);font-size:1rem;font-weight:400;text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:.25em}
details[open]>summary::after{content:"접기";content:"접기" / ""}
summary:focus-visible{outline:3px solid var(--ink);outline-offset:2px}
/* 글자를 크게 하면 건수와 열기가 아랫줄로 내려가 이름이 끊기지 않는다 */
.t{flex:1 1 10rem;min-width:0}
.count,.group .count{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:0 .75rem;min-height:44px;margin:0;padding:.5rem 0;border-top:1px solid var(--rule)}
.count b{font-variant-numeric:tabular-nums;white-space:nowrap}
p.count::after{content:"";width:2em;flex:none}
details[open]>summary>.t{font-weight:700}
.group[open],.req[open]{padding-bottom:1rem}
.next>summary{padding:.4rem 0}
.next{border-top:1px solid var(--rule)}
.next b{font-weight:700}
.group li{margin:0}
.group .in li,.texts li,.group .texts li{margin:.5rem 0}
.plain{padding:.45rem 0;margin:0}
.line>summary{padding:.45rem 0}
dl{margin:0}
dl>div{margin:.8rem 0}
dt{color:var(--soft);font-size:1rem}
dd{margin:0}
dd p{margin:0 0 .3rem}
dd ul{margin:.2rem 0}
footer{margin-top:1.5rem}
@media (min-width:60rem){main{padding-top:4rem;padding-bottom:6rem}}
@media print{details>*{display:block}}
`;

function guesses(v) {
  const { top, no } = v.guesses;
  if (!top.length) return no.length ? `<section><h2>아니라고 하신 것</h2>${no.map((t) => `<p class="plain">${esc(t)}</p>`).join('')}</section>` : '';
  return `<section><h2>AI가 이렇게 이해했습니다. 맞습니까?</h2>
${top.map((g) => {
    const label = `${g.letter}. ${esc(g.text)}${g.about ? `<small>${esc(g.about)}</small>` : ''}`;
    if (g.groups.length) return fold('line guess', label, g.groups.map((x) => `<h4>${esc(x.name)}</h4><p class="quiet">여기에 합친 이전 요구 ${x.items.length}건</p>${itemList(x.items)}`).join(''));
    return g.items.length ? fold('line guess', label, plainList(g.items)) : `<p class="plain">${label}</p>`;
  }).join('\n')}
${no.map((t) => `<p class="plain">${esc(t)}</p>`).join('')}
<p class="quiet">“가는 맞다, 나는 아니다”처럼 답해 주세요.</p>
</section>`;
}

// 답하지 않으셔도 되는 것은 한 줄로 모은다. 무엇이 몇 건 들었는지는 닫힌 채로도 보인다.
function more(v) {
  const prev = v.previous;
  const names = [v.wide && `${v.wide.from} 일어난 일`, v.guesses.rest.length && `AI가 짐작한 것 ${v.guesses.rest.length}가지`, v.guesses.yes.length && `맞다고 하신 것 ${v.guesses.yes.length}가지`, v.proceeded.length && `답 없이 진행한 결정 ${v.proceeded.length}건`, v.cancelled.length && `거두신 요구 ${v.cancelled.length}건`, prev && `이전 제품의 요구 ${prev.total}건(위의 지금 요구와 다름)`].filter(Boolean);
  if (!names.length) return '';
  return fold('line group', `그 밖의 기록 (답하지 않으셔도 됩니다)<small>${esc(names.join(', '))}</small>`, `${v.wide ? `<h3>${esc(v.wide.from)} 마지막 말씀까지 일어난 일</h3>${v.wide.changes.map(change).join('')}` : ''}
${v.guesses.rest.length ? tail('AI가 짐작한 것', '', `${v.guesses.rest.length}가지`, plainList(v.guesses.rest, '가지')) : ''}
${v.guesses.yes.length ? tail('맞다고 하신 것', '', `${v.guesses.yes.length}가지`, plainList(v.guesses.yes, '가지')) : ''}
${v.proceeded.length ? tail('답을 받지 못한 채 AI가 진행한 결정', '', `${v.proceeded.length}건`, plainList(v.proceeded)) : ''}
${v.cancelled.length ? tail('거두신 요구', '', `${v.cancelled.length}건`, plainList(v.cancelled)) : ''}
${prev ? tail('이전 제품의 요구', `지금의 ${v.total}건과 따로 셈. 이전 제품에서 받은 확인은 지금 건수에 넣지 않았습니다`, `${prev.total}건`, `<h3>AI가 새 요구에 합친 것 ${prev.joined.length}건</h3>${prev.joined.length ? plainList(prev.joined) : ''}${prev.pendingCount ? `<h3>합쳤으나 됐는지 확인할 기준을 아직 정하지 못한 것 ${prev.pendingCount}건</h3>${plainList(prev.pending)}` : ''}${prev.kept.length ? `<h3>지금의 요구로 따로 남긴 것 ${prev.kept.length}건</h3>${plainList(prev.kept)}` : ''}${prev.left.length ? `<h3>AI가 빼기로 판단한 것 ${prev.left.length}건</h3>${prev.leftAsked ? '<p>목록은 맨 위 ‘정할 것’에 있습니다.</p>' : plainList(prev.left)}` : ''}`) : ''}`);
}

function render(v) {
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(v.page)}: ${esc(v.project)}</title>
<style>${CSS}</style>
</head>
<body>
<main>
<header><h1>${esc(v.project)}: ${esc(v.page)}</h1><p>${esc(v.asOf)}까지의 기록을 AI가 정리했고, 아직 확인을 받지 않은 내용입니다.${v.standing ? ` ${esc(v.standing)}` : ''}</p></header>

${decisions(v)}

${underway(v)}

${v.since ? `<section><h2>마지막으로 말씀하신 뒤 일어난 일</h2>
<p class="quiet">${esc(v.since)}</p>
${v.changes.map(change).join('\n')}
${v.risk ? `<p class="plain">${esc(v.risk)}</p>` : ''}
</section>` : ''}

<section><h2>지금 유효한 요구 ${v.total}건</h2>
<p class="quiet">${esc(v.comparison)}</p>
${v.groups.map(group).join('\n')}
${v.refused.length ? tail('직접 ‘아니다’라고 하신 것', '이전 제품을 보고 하신 말씀', `${v.refused.length}건`, `<p class="quiet">AI가 말씀을 ‘아니다’로 읽은 것입니다. 잘못 읽었으면 말씀해 주세요.</p><div class="texts">${itemList(v.refused)}</div>`) : ''}
${v.nobody.length ? `<p class="quiet">${esc(v.nobody.join(' '))}</p>` : ''}
</section>

${guesses(v)}

<footer>
${v.missed ? tail('어디에도 이어지지 않은 요청', '', `${v.missed}건`, `<p class="quiet">AI가 요청인 줄 몰랐던 말씀은 이 수에 없습니다.</p>${plainList(v.missedItems)}`) : ''}
${more(v)}
</footer>
</main>
</body>
</html>
`;
}

module.exports = { render };
