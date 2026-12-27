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

function requirementBody(r) {
  const see = r.results.find((x) => !x.here);
  const how = see ? `<p class="quiet">대화에서 “${see.doc ? esc(see.name) : '이 결과'} 보여 달라”고 하시면 됩니다.</p>` : '';
  const results = r.results.length > 1 ? fold('more', `나온 것 ${r.results.length}건`, capped(r.results, named)) + how : r.results.length ? capped(r.results, named) + how : '';
  return `<dl>
${r.rule ? row('어긴 기록', r.broken.length ? capped(r.broken, named) : paragraphs(['AI가 남긴 기록으로는 없습니다.'])) : row('한 일', paragraphs([r.done]) + results)}
${row('확인', r.confirm.length ? `<p>${r.confirm.map(esc).join(' ')}</p>` : '')}
${row('이렇게 되면 된 것으로 봅니다', paragraphs([r.goal]))}
${row('말씀하신 때', paragraphs([r.said]))}
${row('알아 두실 것', paragraphs(r.notes))}
${row('바뀌기 전 문장', capped(r.older, named))}
${row('새로 만들기 전부터 이어 온 요구', capped(r.continues, esc))}
</dl>`;
}

const requirement = (r) => fold('req', `${esc(r.text)}${r.note ? `<small>${esc(r.note)}</small>` : ''}`, requirementBody(r));

const optionList = (d) => `<ul class="options">${d.options.map((o) => `<li><b>${o.number} ${esc(o.name)}</b>${o.recommended ? ' <span class="pick">권하는 답</span>' : ''}<small>${esc(o.effect)}</small></li>`).join('')}</ul>`;

function decisionBody(d, big) {
  return `${d.about.map((t) => `<p>${esc(t)}</p>`).join('')}
${d.list ? fold('line', esc(d.list.title), `<ul>${d.list.items.map((x) => `<li>${named({ name: x.name, detail: x.path })}</li>`).join('')}</ul>${d.list.note ? `<p class="quiet">${esc(d.list.note)}</p>` : ''}`) : ''}
${optionList(d)}
<p>권하는 까닭: ${esc(d.why)}</p>
<p class="quiet">${esc([big ? '“2번”처럼 번호만 적으셔도 됩니다.' : '', d.undo, d.late].filter(Boolean).join(' '))}</p>`;
}

function decisions(v) {
  if (!v.decisions.length) return '<section><h2 class="big calm">지금 정하실 것이 없습니다.</h2></section>';
  const [first, ...others] = v.decisions;
  return `<section class="decide"><p class="kicker">정할 것 ${v.decisions.length}건${others.length ? ' 가운데 가장 급한 것' : ''}</p>
<h2 class="big">${esc(first.question)}</h2>
${decisionBody(first, true)}
${others.length ? fold('line next', `정할 것 ${others.length}건 더`, others.map((d) => fold('req', esc(d.question), decisionBody(d, false))).join('')) : ''}</section>`;
}

const change = (c) => (c.items.length ? fold('line', esc(c.text), capped(c.items, named)) : `<p class="plain">${esc(c.text)}</p>`);

function group(g) {
  const label = `${esc(g.name)}${g.gloss ? `<small>${esc(g.gloss)}</small>` : ''}`;
  if (!g.items.length) return `<p class="count"><span class="t">${label}</span><b>0건</b></p>`;
  const body = g.kinds.length > 1
    ? g.kinds.map((k) => `<h3>${esc(k.name)} ${k.items.length}건</h3>${capped(k.items, requirement)}`).join('')
    : capped(g.items, requirement);
  return `<details class="group"><summary class="count"><span class="t">${label}</span><b>${g.items.length}건</b></summary>${body}</details>`;
}

const plainList = (items, unit) => `<div class="texts">${capped(items, typeof items[0] === 'string' ? esc : named, unit)}</div>`;
const tail = (label, n, body) => `<details class="group"><summary class="count"><span class="t">${esc(label)}</span><b>${n}</b></summary>${body}</details>`;

const CSS = `
:root{color-scheme:light dark;--bg:#fff;--ink:#1a1c1e;--soft:#565b61;--rule:#d9dcdf;--ask:#a83c0b}
@media (prefers-color-scheme:dark){:root{--bg:#15171a;--ink:#eceef0;--soft:#a9afb6;--rule:#363b41;--ask:#ff9f6e}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:1rem/1.55 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Noto Sans KR","Noto Sans CJK KR","Malgun Gothic",sans-serif;word-break:keep-all;overflow-wrap:anywhere}
main{max-width:36rem;margin:0 auto;padding:1rem 1.25rem 2rem}
header{color:var(--soft)}
h1{font-size:1rem;font-weight:700;color:var(--ink);margin:0;line-height:1.5}
h2{font-size:1.0625rem;font-weight:700;margin:0 0 .25rem;line-height:1.5}
h3{font-size:1rem;font-weight:700;margin:1.5rem 0 .25rem;color:var(--soft)}
p{margin:.35rem 0}
header p{margin:0;font-size:1rem}
section{margin-top:1.9rem}
.decide,section:first-of-type{margin-top:1.25rem}
.kicker{color:var(--ask);font-weight:700;font-size:1rem;margin:0 0 .15rem}
.pick{color:var(--ask);font-weight:700;font-size:1rem}
.big{font-size:1.5rem;line-height:1.36;letter-spacing:-.02em;margin:0 0 .6rem;text-wrap:pretty}
.quiet,small{color:var(--soft)}
small{display:block;font-size:1rem;line-height:1.45;font-weight:400}
ul{list-style:none;margin:.35rem 0;padding:0}
li{margin:.5rem 0}
.options{margin:.6rem 0 .75rem}
.options li{margin:.55rem 0}
.options small{padding-left:1.35em}
summary{list-style:none;cursor:pointer;display:flex;justify-content:space-between;align-items:baseline;gap:.75rem;min-height:44px;padding:.55rem 0}
summary::-webkit-details-marker{display:none}
summary::after{content:"열기";flex:none;color:var(--soft);font-size:1rem;font-weight:400;text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:.25em}
details[open]>summary::after{content:"접기"}
summary:focus-visible{outline:3px solid var(--ink);outline-offset:2px}
.t{flex:1;min-width:0}
.count{display:flex;justify-content:space-between;align-items:baseline;gap:.75rem;min-height:44px;margin:0;padding:.5rem 0;border-top:1px solid var(--rule)}
.count b{font-variant-numeric:tabular-nums;white-space:nowrap}
p.count::after{content:"";width:2em;flex:none}
details[open]>summary>.t{font-weight:700}
.group[open],.req[open],.next[open]{padding-bottom:1rem}
.group li,.next li{margin:0}
.group .in li,.next .options li,.texts li,.group .texts li{margin:.5rem 0}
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
  const { top, rest } = v.guesses;
  if (!top.length) return '';
  return `<section><h2>이렇게 이해했습니다. 맞습니까?</h2>
${top.map((g) => (g.items.length ? fold('line guess', `${g.letter}. ${esc(g.text)}`, plainList(g.items)) : `<p class="plain">${g.letter}. ${esc(g.text)}</p>`)).join('\n')}
<p class="quiet">대화에 “가는 맞다, 나는 아니다”처럼 적어 주시면 됩니다.</p>
</section>`;
}

function render(v) {
  const prev = v.previous;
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
<header><h1>${esc(v.project)}: ${esc(v.page)}</h1><p>${esc(v.asOf)}까지 나눈 대화와 작업을 AI가 정리했고, 아직 확인받기 전입니다.</p></header>

${decisions(v)}

${v.since ? `<section><h2>마지막 말씀(${esc(v.since)}) 뒤</h2>
${v.changes.map(change).join('\n')}
${v.wide ? fold('line', `${esc(v.wide.title)} 전체<small>${esc(v.wide.at)} 뒤</small>`, v.wide.changes.map(change).join('')) : ''}
</section>` : ''}

<section><h2>말씀 ${v.messages}건에서 뽑은 지금의 요구 ${v.total}건</h2>
${prev ? `<p class="quiet">${esc(prev.reset)}</p>` : ''}
${v.groups.map(group).join('\n')}
${v.nobody.length ? `<p class="quiet">${esc(v.nobody.join(', '))}: 아직 없음</p>` : ''}
</section>

${guesses(v)}

<footer>
${v.missed ? tail('어디에도 이어지지 않은 요청', `${v.missed}건`, plainList(v.missedItems)) : ''}
${v.guesses.rest.length ? tail(v.guesses.top.length ? 'AI가 짐작한 것 더 보기' : 'AI가 짐작한 것', `${v.guesses.rest.length}가지`, plainList(v.guesses.rest, '가지')) : ''}
${v.cancelled.length ? tail('거두신 요구', `${v.cancelled.length}건`, plainList(v.cancelled)) : ''}
${prev ? tail(prev.name, `${prev.total}건`, `<h3>새 제품으로 이어 간 것 ${prev.continued.length}건</h3>${prev.continued.length ? plainList(prev.continued) : ''}<h3>더 하지 않기로 한 것 ${prev.left.length}건 (AI가 판단 · 확인 전)</h3>${prev.left.length ? plainList(prev.left) : ''}`) : ''}
<p class="quiet">${v.missed ? '' : `AI가 알아본 요청 ${v.asks}개는 모두 요구나 답에 이어졌습니다. `}AI가 요청인 줄 몰랐던 말씀은 이 수에 없습니다.</p>
</footer>
</main>
</body>
</html>
`;
}

module.exports = { render };
