// 한 페이지. 외부 자원과 스크립트 없이 <details>만으로 펼친다.
'use strict';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const FIRST = 3;

// 세 줄을 먼저 보이고 나머지는 접는다.
function capped(items, render, tag = 'ul') {
  if (!items.length) return '';
  const list = (part) => `<${tag}>${part.map((x) => `<li>${render(x)}</li>`).join('')}</${tag}>`;
  const rest = items.slice(FIRST);
  return list(items.slice(0, FIRST)) + (rest.length ? `<details class="more"><summary><span>${rest.length}건 더</span></summary>${list(rest)}</details>` : '');
}

const named = (x) => `${esc(x.name)}${x.detail ? `<small>${esc(x.detail)}</small>` : ''}`;
const paragraphs = (list) => list.map((t) => `<p>${esc(t)}</p>`).join('');
const row = (term, body) => (body ? `<div><dt>${term}</dt><dd>${body}</dd></div>` : '');

function requirementBody(r) {
  return `<dl>
${row('언제부터', paragraphs([r.since]))}
${row('확인 조건', r.done ? paragraphs([r.done]) : '')}
${row('결과물', r.results.length ? capped(r.results, named) : paragraphs(['아직 없습니다.']))}
${row('마지막 확인', r.check.length ? paragraphs([...r.check, r.failures].filter(Boolean)) : paragraphs(['확인한 기록이 없습니다.']))}
${row('그 뒤 달라진 것', capped(r.after, named))}
${row('확인되지 않은 것', paragraphs(r.notVerified))}
${row('함께 알아 두실 것', paragraphs(r.notes))}
${row('이전 문장', capped(r.older.map((o) => ({ name: o.text, detail: o.at })), named))}
${row('이전 방향에서 이어 온 것', capped(r.continues, esc))}
</dl>`;
}

const requirement = (r) => `<details class="req"><summary><span>${esc(r.text)}</span>${r.note ? `<small>${esc(r.note)}</small>` : ''}</summary>${requirementBody(r)}</details>`;

function decision(d, big) {
  const options = d.options.map((o) => `<li>${esc(o.name)}${o.recommended ? ' (권하는 답)' : ''}${o.effect ? `<small>${esc(o.effect)}</small>` : ''}</li>`).join('');
  return `<p class="${big ? 'big' : 'ask'}">${esc(d.question)}</p>
${[d.about, big ? d.late : ''].filter(Boolean).map((t) => `<p>${esc(t)}</p>`).join('')}
${options ? (big ? `<ul>${options}</ul>` : `<details class="more"><summary><span>고르실 수 있는 답 ${d.options.length}가지</span></summary>${d.late ? `<p>${esc(d.late)}</p>` : ''}<ul>${options}</ul></details>`) : (!big && d.late ? `<p>${esc(d.late)}</p>` : '')}
${big ? [[d.undo, d.asked, '답은 대화에 적어 주시면 됩니다.'].filter(Boolean).join(' ')].filter(Boolean).map((t) => `<p class="quiet">${esc(t)}</p>`).join('') : ''}`;
}

function decisions(v) {
  if (!v.decisions.length) return `<section aria-label="정하실 것"><p class="big calm">지금 정하실 것이 없습니다.</p></section>`;
  const [first, ...others] = v.decisions;
  const near = others.slice(0, FIRST - 1);
  const far = others.slice(FIRST - 1);
  const item = (d) => `<div class="next">${decision(d, false)}</div>`;
  return `<section class="decide"><h2>정할 것 ${v.decisions.length}건</h2>
${decision(first, true)}
${near.map(item).join('')}
${far.length ? `<details class="more"><summary><span>${far.length}건 더</span></summary>${far.map(item).join('')}</details>` : ''}</section>`;
}

const change = (c) => (c.items.length
  ? `<details class="line"><summary><span>${esc(c.text)}</span></summary>${capped(c.items, named)}</details>`
  : `<p class="plain">${esc(c.text)}</p>`);

function group(g) {
  const label = `<span class="name"><span>${esc(g.state)}</span>${g.gloss ? `<small>${esc(g.gloss)}</small>` : ''}</span><b>${g.items.length}건</b>`;
  if (!g.items.length) return `<p class="count">${label}</p>`;
  return `<details class="group"><summary class="count">${label}</summary>${capped(g.items, requirement)}</details>`;
}

const quiet = (label, n, body) => (n && body
  ? `<details class="group"><summary class="count"><span>${label}</span><b>${n}건</b></summary>${body}</details>`
  : `<p class="count"><span>${label}</span><b>${n}건</b></p>`);

const CSS = `
:root{color-scheme:light dark;--bg:#fff;--ink:#1a1c1e;--soft:#565b61;--rule:#d9dcdf;--ask:#a83c0b}
@media (prefers-color-scheme:dark){:root{--bg:#15171a;--ink:#eceef0;--soft:#a9afb6;--rule:#363b41;--ask:#ff9f6e}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:1.0625rem/1.6 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Noto Sans KR","Noto Sans CJK KR","Malgun Gothic",sans-serif;word-break:keep-all;overflow-wrap:anywhere}
main{max-width:36rem;margin:0 auto;padding:1.25rem 1.25rem 4rem}
header{color:var(--soft)}
h1{font-size:1rem;font-weight:700;color:var(--ink);margin:0;line-height:1.5}
h2{font-size:1rem;font-weight:700;margin:0 0 .35rem;line-height:1.5}
p{margin:.35rem 0}
header p{margin:0;font-size:1rem}
section{margin-top:2.5rem}
.decide,section:first-of-type{margin-top:1.75rem}
.decide h2{color:var(--ask)}
.big{font-size:1.625rem;line-height:1.36;font-weight:700;letter-spacing:-.02em;margin:0 0 .75rem;text-wrap:pretty}
.ask{font-weight:700;margin:0}
.next{margin-top:1.75rem}
.quiet,small{color:var(--soft)}
small{display:block;text-decoration:none;font-size:1rem;line-height:1.5;font-weight:400}
ul{list-style:none;margin:.5rem 0;padding:0}
li{margin:.65rem 0}
summary{list-style:none;cursor:pointer;min-height:44px;padding:.55rem 0}
summary::-webkit-details-marker{display:none}
summary span:not(.name){text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:.28em;text-decoration-color:var(--soft)}
summary:focus-visible{outline:3px solid var(--ink);outline-offset:2px}
details[open]>summary span{text-decoration:none}
.count{display:flex;justify-content:space-between;align-items:center;gap:1rem;min-height:48px;margin:0;padding:.5rem 0;border-top:1px solid var(--rule)}
.count b{font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap}
.group[open]>summary span{font-weight:700}
.group[open]{padding-bottom:1.25rem}
.group li{margin:0}
.line summary,.plain{padding:.55rem 0;margin:0}
.req[open]>summary span{font-weight:700}
.req[open]{padding-bottom:1.25rem}
dl{margin:.25rem 0 0}
dl>div{margin:.9rem 0}
dt{color:var(--soft);font-size:1rem}
dd{margin:0}
dd p{margin:0 0 .3rem}
dd ul{margin:0}
dd li,.group dd li{margin:0 0 .5rem}
.plainlist li,.group .plainlist li{margin:.6rem 0}
footer{margin-top:3.5rem;color:var(--soft)}
footer h2{color:var(--ink)}
footer .made{margin-top:1.25rem;font-size:1rem}
@media (min-width:60rem){main{padding-top:4rem;padding-bottom:6rem}}
@media print{details>*{display:block}}
`;

function render(v) {
  const listed = (items) => `<div class="plainlist">${capped(items, esc)}</div>`;
  const prev = v.previous;
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(v.project)}: 지금</title>
<style>${CSS}</style>
</head>
<body>
<main>
<header><h1>${esc(v.project)}</h1><p>${esc(v.asOf)}</p></header>

${decisions(v)}

${v.since ? `<section><h2>지난번 말씀하신 뒤</h2>
<p class="quiet">${esc(v.since)} 이후</p>
${v.changes.slice(0, FIRST).map(change).join('\n')}
${v.changes.length > FIRST ? `<details class="more"><summary><span>${v.changes.length - FIRST}건 더</span></summary>${v.changes.slice(FIRST).map(change).join('')}</details>` : ''}
</section>` : ''}

<section><h2>말씀하신 요구 ${v.total}건</h2>
${v.groups.map(group).join('\n')}
</section>

${v.look ? `<section><h2>직접 봐 주실 것</h2>
<p>${esc(v.look.title)}</p>
<p>${esc(v.look.line)}</p>
<details class="req"><summary><span>이 요구 자세히 보기</span></summary><p>${esc(v.look.requirement.text)}</p>${requirementBody(v.look.requirement)}</details>
</section>` : ''}

<footer><h2>정리 상태</h2>
${quiet('갈래를 정하지 못한 말', v.unclassified, '')}
${quiet('처리 결과가 없는 말', v.unhandled.length, `<div class="plainlist">${capped(v.unhandled, named)}</div>`)}
${v.cancelled.length ? quiet('거두신 요구', v.cancelled.length, `<div class="plainlist">${capped(v.cancelled, named)}</div>`) : ''}
${prev.total ? quiet('이전 방향의 요구', prev.total, `<p>새 방향으로 이어 간 것 ${prev.continued.length}건</p>${listed(prev.continued)}<p>놓아둔 것 ${prev.left.length}건</p>${listed(prev.left)}`) : ''}
<p class="made">하신 말씀 ${v.messages}건을 AI가 읽고 정리했고, 직접 확인하시기 전입니다. 정리하면서 분명하지 않아 AI가 판단한 것이 ${v.adjusted}가지 있습니다. 틀린 것은 대화로 알려 주세요.</p>
</footer>
</main>
</body>
</html>
`;
}

module.exports = { render };
