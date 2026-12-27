// 한 페이지. 외부 자원과 스크립트 없이 <details>만으로 펼친다. 문구는 view.js가 정한다.
'use strict';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const FIRST = 3;

// 누르면 열리는 줄. "열기"와 "접기"는 CSS가 붙인다. 이 글자가 없는 줄은 눌리지 않는다.
const fold = (cls, label, body) => `<details class="${cls}"><summary><span class="t">${label}</span></summary><div class="in">${body}</div></details>`;
const counted = (name, n, note = '') => `${esc(name)} <b>${n}건</b>${note ? ` <span class="quiet">${esc(note)}</span>` : ''}`;

const plain = (items, render) => `<ul>${items.map((x) => `<li>${render(x)}</li>`).join('')}</ul>`;
// 세 줄을 먼저 보이고 나머지는 접는다. 하나만 남으면 접지 않고 그냥 보인다.
function capped(items, render) {
  if (items.length <= FIRST + 1) return items.length ? plain(items, render) : '';
  return plain(items.slice(0, FIRST), render) + fold('more', `${items.length - FIRST}건 더`, plain(items.slice(FIRST), render));
}

const named = (x) => (typeof x === 'string' ? esc(x) : `<span${x.title ? ` title="${esc(x.title)}"` : ''}>${esc(x.name)}</span>${[x.detail, x.more].filter(Boolean).map((t) => `<small>${esc(t)}</small>`).join('')}`);
const paragraphs = (list) => list.filter(Boolean).map((t) => `<p>${esc(t)}</p>`).join('');
const row = (term, body) => (body ? `<div><dt>${esc(term)}</dt><dd>${body}</dd></div>` : '');

const history = (r) => (r.history.length ? fold('more', '이력', `<dl>${r.history.map((h) => row(h.term, h.items.length === 1 ? named(h.items[0]) : capped(h.items, named))).join('')}</dl>`) : '');
const requirement = (r) => fold('req', esc(r.text), `<dl class="facts">${row('상태', esc(r.state))}${r.rule
  ? row(r.broken.length && r.state === '위반 기록 있음' ? '위반 기록' : '점검 기록', r.broken.length ? plain(r.broken, named) : '없음')
  : row('결과물', esc(r.result)) + row('확인', r.confirm.map(esc).join('<br>')) + row('미확인 사항', esc(r.unconfirmed))}</dl>${history(r)}`);

function decision(d) {
  return fold('ask', `${esc(d.name)}<small>권고안: ${esc(d.recommended.name)}</small>`, `<p><b>${esc(d.question)}</b></p>${paragraphs([d.about])}
${d.list ? fold('more', `${esc(d.list.title)}`, plain(d.list.items, named) + paragraphs([d.list.note])) : ''}
<ul>${d.options.map((o) => `<li><b>${o.number}. ${esc(o.name)}</b>${o.recommended ? ' <span class="pick">권고안</span>' : ''}<small>${esc(o.effect)}</small></li>`).join('')}</ul>
<dl>${row('권고 사유', esc(d.why))}${row('미결정 시', esc(d.late))}${row('회신 예', `“${esc(d.reply)}”`)}</dl>`);
}
const guesses = (list) => fold('ask', `이해 확인 요청 ${list.length}건`, `<p class="quiet">아래 문장이 사용자의 뜻과 같은지에 대한 확인 요청</p>
${list.map((g) => `<p>${g.letter}. ${esc(g.name)}</p>${g.detail ? `<p class="quiet">${esc(g.detail)}</p>` : ''}${g.items.length ? fold('more', `대상 ${g.items.length}건`, plain(g.items, esc)) : ''}`).join('')}
<dl>${row('회신 예', `“${list[0].letter} 맞음” 또는 “${list[0].letter} 아님”`)}</dl>`);

const decisions = (v) => `<section class="decide${v.decisions.length ? ' on' : ''}"><h2>결정 필요${v.decisions.length ? ` ${v.decisions.length}건` : ''}</h2>
${v.decisions.length ? v.decisions.map(decision).join('\n') : '<p>결정 필요 사항 없음</p>'}
${v.guesses.length ? guesses(v.guesses) : ''}</section>`;

const stages = (v) => `<section><h2>단계</h2>
<p class="now">현재 단계: <b>${esc(v.stage)}</b></p>
${v.stages.length ? `<ol class="stages">${v.stages.map((s) => `<li${s.current ? ' class="here" aria-current="step"' : ''}><span class="n">${s.n}</span><span class="name">${esc(s.name)}</span><span class="fact">${esc(s.fact)}</span><span class="state">${esc(s.state)}</span></li>`).join('')}</ol>
<p class="quiet">단계 완료 기준: ${esc(v.stageNote)}</p>` : ''}</section>`;

const requirements = (v) => `<section><h2>요구 ${v.total}건</h2>
<p class="quiet">완료: 결과물이 있고, 제작하지 않은 확인자의 확인을 통과했으며, 이후 변경이 없는 요구. 그 외는 모두 미완료</p>
${v.done.length ? fold('group main', counted('완료', v.done.length), capped(v.done, requirement)) : `<p class="group main row">${counted('완료', 0)}</p>`}
${v.openCount ? fold('group main', counted('미완료', v.openCount), v.open.map((g) => `<h3>${esc(g.name)} ${g.items.length}건</h3>${capped(g.items, requirement)}`).join('')) : `<p class="group main row">${counted('미완료', 0)}</p>`}
${v.later.length ? fold('group sub', counted('후순위', v.later.length, '(위 건수에서 제외)'), `<p class="quiet">현재 단계 이후로 미룬 요구</p>${capped(v.later, requirement)}`) : ''}
${v.rules.n ? fold('group sub', counted('AI 작업 규칙', v.rules.n, '(위 건수에서 제외)'), v.rules.groups.map((g) => `<h3>${esc(g.name)} ${g.items.length}건</h3>${capped(g.items, requirement)}`).join('')) : ''}
</section>`;

const change = (c) => (c.items.length ? fold('line', esc(c.text), capped(c.items, named)) : `<p class="line row">${esc(c.text)}</p>`);

const recordItem = (x) => `${named(x)}${x.lines || x.list ? fold('more', '세부 내용', `${x.lines ? plain(x.lines, esc) : ''}${x.list ? `<h4>${esc(x.list.title)}</h4>${plain(x.list.items, named)}${paragraphs([x.list.note])}` : ''}`) : ''}`;
const record = (r) => fold('group', r.n ? counted(r.name, r.n) : esc(r.name), `${r.note ? `<p class="quiet">${esc(r.note)}</p>` : ''}${r.groups
  ? r.groups.filter((g) => g.items.length).map((g) => `<h3>${esc(g.name)} ${g.items.length}건</h3>${capped(g.items, named)}`).join('')
  : capped(r.items, recordItem)}`);
const records = (v) => `<footer>${fold('group records', '기록', `${paragraphs(v.records.lines)}${v.records.list.map(record).join('\n')}`)}</footer>`;

const CSS = `
:root{color-scheme:light dark;--bg:#fff;--ink:#1a1c1e;--soft:#565b61;--rule:#d9dcdf;--ask:#a83c0b}
@media (prefers-color-scheme:dark){:root{--bg:#15171a;--ink:#eceef0;--soft:#a9afb6;--rule:#363b41;--ask:#ff9f6e}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:1rem/1.5 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Noto Sans KR","Noto Sans CJK KR","Malgun Gothic",sans-serif;word-break:keep-all;overflow-wrap:anywhere}
main{max-width:45rem;margin:0 auto;padding:1rem 1.25rem 1.25rem}
h1{font-size:1.375rem;line-height:1.35;letter-spacing:-.01em;margin:0 0 .2rem}
h2{font-size:1.125rem;line-height:1.4;margin:0 0 .2rem}
h3{font-size:1rem;margin:1.25rem 0 .1rem}
h4{font-size:1rem;margin:.75rem 0 0}
p{margin:.25rem 0}
header p,.quiet,small,dt,.fact,.n{color:var(--soft)}
header p{margin:0}
section{margin-top:1.35rem}
small{display:block;font-size:1rem;line-height:1.45;font-weight:400}
ul,ol{list-style:none;margin:.25rem 0;padding:0}
li{margin:.45rem 0}
/* 단계: 번호, 이름, 사실, 상태가 한 줄. 좁거나 글자가 크면 사실이 아랫줄로 간다 */
.now{margin:.1rem 0 .35rem}
.stages li{display:flex;flex-wrap:wrap;gap:0 .6rem;align-items:baseline;margin:0;padding:.28rem 0;border-top:1px solid var(--rule)}
.stages li:last-child{border-bottom:1px solid var(--rule)}
.n{min-width:.8em}
.name{flex:none}
.fact{flex:1 1 auto;text-align:right}
.state{min-width:3.6em;text-align:right;margin-left:auto}
.here .name,.here .state{font-weight:700}
.here .fact{color:var(--ink)}
.stages+p{margin-top:.4rem}
/* 결정 필요에만 강조색을 쓴다 */
.on h2,.pick{color:var(--ask)}
.pick{font-weight:700}
summary,.row{display:flex;justify-content:space-between;align-items:baseline;gap:0 .75rem;flex-wrap:wrap;min-height:44px;margin:0;padding:.55rem 0}
summary{list-style:none;cursor:pointer}
summary::-webkit-details-marker{display:none}
summary::after{content:"열기";content:"열기" / "";flex:none;color:var(--soft);font-weight:400;text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:.25em}
details[open]>summary::after{content:"접기";content:"접기" / ""}
summary:focus-visible{outline:3px solid var(--ink);outline-offset:2px}
.t{flex:1 1 10rem;min-width:0}
.row{display:block}
b{font-variant-numeric:tabular-nums}
.ask{border-top:1px solid var(--rule)}
.group{border-top:1px solid var(--rule)}
.main,.main>summary{font-size:1.125rem}
.main>.in{font-size:1rem}
.group li,.main li{margin:0}
.in .in li,.records .in li{margin:.45rem 0}
.records li{margin:.45rem 0}
details[open]>summary>.t{font-weight:700}
details[open]>.in{padding-bottom:.9rem}
.line>summary,.line.row{padding:.35rem 0;min-height:44px}
p.line.row{min-height:0}
dl{margin:.2rem 0 .4rem}
dl>div{margin:.55rem 0}
.facts>div{display:grid;grid-template-columns:6.2em 1fr;gap:0 .5rem;margin:.3rem 0}
dd{margin:0}
footer{margin-top:1.35rem}
@media (max-width:22rem){.stages .fact{order:1;flex-basis:100%;text-align:left;padding-left:1.4em}.stages .fact:empty{display:none}.facts>div{display:block}}
@media (min-width:48rem){main{padding-top:3rem;padding-bottom:4rem}section,footer{margin-top:2rem}h1{font-size:1.625rem}.stages li{padding:.45rem 0;gap:0 1rem}}
@media print{details>*{display:block}}
`;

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
<header><h1>${esc(v.project)}</h1>
<p>기준 시각: ${esc(v.asOf)}</p>
<p>${esc(v.standing)}</p></header>

${v.goal ? `<section><h2>목표</h2>
<p>${esc(v.goal)}</p></section>` : ''}

${stages(v)}

${decisions(v)}

${requirements(v)}

<section><h2>변경 사항</h2>
${v.since ? `<p class="quiet">${esc(v.since)}</p>` : ''}
${v.changes.map(change).join('\n')}</section>

${records(v)}
</main>
</body>
</html>
`;
}

module.exports = { render };
