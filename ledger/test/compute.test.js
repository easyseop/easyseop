// 지어낸 작은 자료로 계산 규칙만 본다. 실제 기록은 쓰지 않는다.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { compute, previousVisit } = require('../compute');
const { check } = require('../check');
const { buildView, briefing, when } = require('../view');
const { render } = require('../page');

const t = (day, hour = 0) => `2026-01-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00.000Z`;
const version = (n, day, line = n) => ({ n, at: t(day), lines: [line], text: `문장 ${n}`, done_when: '조건' });
const base = (extra = {}) => ({
  project: { name: '시험' }, source: { read_at: t(28) }, agents: [{ reports: [{ line: 90 }] }],
  messages: [{ line: 1, at: t(1), kind: '요구' }, { line: 2, at: t(10), kind: '변경' }],
  requirements: [{ id: 'a', versions: [version(1, 1)] }],
  results: [], checks: [], decisions: [], ...extra,
});
const result = (day, reqs = ['a'], more = {}) => ({ kind: '변경', commit: `c${day}`, name: `결과 ${day}`, at: t(day), reqs, ...more });
const checked = (day, verdict, more = {}) => ({ name: '확인', at: t(day, 1), who: '다른 AI', aspect: '기능', commit: `c${day}`, commit_at: t(day), verdict, covers: [{ req: 'a', v: 1 }], source: { line: 90 }, ...more });
const one = (ledger, options) => compute(ledger, options).byId.get('a');
const twoVersions = [{ id: 'a', versions: [version(1, 1), version(2, 10)] }];

test('시작 전: 결과물도 보고도 없다', () => assert.equal(one(base()).state, '시작 전'));

test('보고만 있음: 결과물이나 보고는 있으나 다른 쪽의 확인이 없다', () => {
  assert.equal(one(base({ results: [result(2)] })).state, '보고만 있음');
  assert.equal(one(base({ requirements: [{ id: 'a', versions: [version(1, 1)], reports: [{ line: 5, at: t(2) }] }] })).state, '보고만 있음');
});

test('만든 쪽의 확인은 확인으로 세지 않는다', () => {
  assert.equal(one(base({ results: [result(2)], checks: [checked(2, '통과', { who: '만든 AI' })] })).state, '보고만 있음');
});

test('확인됨: 지금 판을 다른 쪽이 확인했고 통과했다. 확인 기록은 유효', () => {
  const r = one(base({ results: [result(2)], checks: [checked(2, '통과')] }));
  assert.equal(r.state, '확인됨');
  assert.equal(r.checks[0].validity, '유효');
  assert.deepEqual(r.checkedBy, ['다른 AI']);
});

test('결과물만 바뀌면 확인됨을 유지하고 이후 변경 있음으로 적는다', () => {
  const r = one(base({ results: [result(2), result(3)], checks: [checked(2, '통과')] }));
  assert.equal(r.state, '확인됨');
  assert.equal(r.checks[0].validity, '이후 변경 있음');
  assert.deepEqual(r.changedAfter.map((x) => x.commit), ['c3']);
});

test('확인하는 도중에 나온 변경도 이후 변경이다', () => {
  const r = one(base({ results: [result(2), result(3)], checks: [checked(2, '통과', { at: t(4) })] }));
  assert.equal(r.checks[0].validity, '이후 변경 있음');
});

test('뜻이 바뀌면 재확인 필요, 옛 확인은 이전 기준, 옛 문장은 남고 다른 요구는 그대로', () => {
  const m = compute(base({
    requirements: [...twoVersions, { id: 'b', versions: [version(1, 1)] }],
    results: [result(2, ['a', 'b'])], checks: [checked(2, '통과', { covers: [{ req: 'a', v: 1 }, { req: 'b', v: 1 }] })],
  }));
  assert.equal(m.byId.get('a').state, '재확인 필요');
  assert.equal(m.byId.get('a').checks[0].validity, '이전 기준');
  assert.equal(m.byId.get('a').older[0].text, '문장 1');
  assert.equal(m.byId.get('b').state, '확인됨');
});

test('문구만 고치면 판도 상태도 바뀌지 않는다', () => {
  const v = { ...version(1, 1), wording: [{ at: t(5), text: '다듬은 문장' }] };
  const r = one(base({ requirements: [{ id: 'a', versions: [v] }], results: [result(2)], checks: [checked(2, '통과')] }));
  assert.equal(r.state, '확인됨');
  assert.equal(r.text, '다듬은 문장');
});

test('통과한 적 없이 뜻이 바뀌면 재확인이 아니라 보고만 있음', () => {
  assert.equal(one(base({ requirements: twoVersions, results: [result(2)], checks: [checked(2, '실패')] })).state, '보고만 있음');
});

test('확인 실패: 고쳐도 새 확인이 와야 바뀐다', () => {
  const ledger = base({ results: [result(2), result(3)], checks: [checked(2, '실패')] });
  assert.equal(one(ledger).state, '확인 실패');
  assert.equal(one(ledger).fixedAfterFailure, true);
  assert.equal(compute(ledger).look.why, '고친 뒤 미확인');
  ledger.checks.push(checked(3, '통과'));
  assert.equal(one(ledger).state, '확인됨');
  assert.equal(one(ledger).checks.length, 2);
});

test('화면 확인의 통과는 기능 확인의 실패를 덮지 않는다', () => {
  assert.equal(one(base({ results: [result(2)], checks: [checked(2, '실패'), checked(2, '통과', { aspect: '화면', at: t(3) })] })).state, '확인 실패');
});

test('두 번 잇달아 실패하면 정할 것으로 올라온다. 한 번이면 올라오지 않는다', () => {
  const ledger = base({ results: [result(2), result(3)], checks: [checked(2, '실패')] });
  assert.equal(compute(ledger).decisions.length, 0);
  ledger.checks.push(checked(3, '실패'));
  assert.equal(compute(ledger).decisions[0].type, '거듭 실패');
});

test('확인 못 함은 통과도 실패도 아니다', () => {
  const r = one(base({ results: [result(2)], checks: [checked(2, '확인 못 함', { reason: '열 수 없었다' })] }));
  assert.equal(r.state, '보고만 있음');
  assert.equal(r.checks[0].validity, '확인 못 함');
});

test('취소됨: 수에서 빠지고 따로 찾을 수 있다', () => {
  const m = compute(base({ requirements: [{ id: 'a', versions: [version(1, 1)], cancelled: { line: 2, at: t(10) } }], results: [result(2)], checks: [checked(2, '통과')] }));
  assert.equal(m.requirements.length, 0);
  assert.equal(m.cancelled.length, 1);
  assert.equal(m.counts['취소됨'], 1);
});

test('다시 시작하면 이전 방향으로 묶이고, 이어 간 것과 놓아둔 것을 센다', () => {
  const previous = { line: 2, at: t(10) };
  const ledger = base({ requirements: [{ id: 'a', versions: [version(1, 1)], previous }, { id: 'b', versions: [version(1, 1)], previous }, { id: 'n', versions: [version(1, 10, 2)], continues: ['a'] }] });
  const m = compute(ledger);
  assert.deepEqual(m.requirements.map((r) => r.id), ['n']);
  assert.deepEqual([m.previous.continued.length, m.previous.left.length], [1, 1]);
  assert.equal(compute(ledger, { until: t(9) }).requirements.length, 2);
});

test('갈래 없는 말과 처리 결과가 없는 말을 센다', () => {
  const ledger = base();
  ledger.messages.push({ line: 3, at: t(11), kind: null }, { line: 4, at: t(11), kind: '참고 자료' }, { line: 5, at: t(11), kind: '질문', outcome: { what: '답함', line: 6, at: t(12) } });
  const m = compute(ledger);
  assert.deepEqual(m.unclassified.map((x) => x.line), [3]);
  assert.deepEqual(m.unhandled.map((x) => x.line), [2]);
  assert.deepEqual(compute(ledger, { until: t(11) }).unhandled.map((x) => x.line), [2, 5]);
});

test('결정: 답이 없으면 열려 있고, 답 전의 시점에서도 열려 있다. 막는 것이 먼저다', () => {
  const ledger = base({ decisions: [
    { id: 'x', at: t(2), question: '기본값이 있는 것?', if_none: '그대로 둡니다.' },
    { id: 'y', at: t(3), question: '막는 것?', blocks: '멈춥니다.' },
    { id: 'z', at: t(4), question: '답한 것?', answer: { line: 2, at: t(10), text: '예' } },
  ] });
  assert.deepEqual(compute(ledger).decisions.map((d) => d.id), ['y', 'x']);
  assert.equal(compute(ledger, { until: t(9) }).decisions.length, 3);
});

test('지난번: 이어 보낸 말은 한 번의 방문으로 본다', () => {
  const m = [{ at: t(1, 1) }, { at: t(5, 1) }, { at: t(5, 2) }, { at: t(9, 1) }, { at: t(9, 2) }];
  assert.equal(previousVisit(m), t(5, 2));
  assert.equal(previousVisit(m.slice(0, 1)), null);
});

test('지난번 뒤 달라진 것만 모은다', () => {
  const m = compute(base({ results: [result(1, ['a'], { at: t(1) }), result(5)], checks: [checked(5, '통과')] }));
  assert.equal(m.changes.results.length, 1);
  assert.deepEqual(m.changes.states.map((s) => [s.from, s.to]), [['보고만 있음', '확인됨']]);
});

test('원장 검사: 없는 판, 없는 변경본, 소유자의 말이 아닌 출처를 찾는다', () => {
  assert.equal(check(base({ results: [result(2)], checks: [checked(2, '통과')] })).errors.length, 0);
  assert.match(check(base({ checks: [checked(2, '통과', { covers: [{ req: 'a', v: 9 }] })] })).errors.join(), /9판/);
  assert.match(check(base({ checks: [checked(2, '통과', { commit_at: null })] })).errors.join(), /변경본/);
  assert.match(check(base({ requirements: [{ id: 'a', versions: [version(1, 1, 77)] }] })).errors.join(), /77/);
});

test('짧은 보고는 다섯 문장 이하이고 숫자가 페이지와 같다. 페이지에는 스크립트와 입력 칸이 없다', () => {
  const ledger = base({ results: [result(2), result(11)], checks: [checked(2, '통과')], decisions: [{ id: 'y', at: t(3), question: '<무엇>으로 할까요?', blocks: '멈춥니다.' }] });
  const view = buildView(compute(ledger), ledger);
  const text = briefing(view);
  const html = render(view);
  assert.ok(text.length <= 5);
  assert.match(text.join(' '), /정하실 것이 1건/);
  assert.match(html, /정할 것 1건/);
  assert.match(text.join(' '), /요구 1건 가운데 확인됨이 1건/);
  assert.match(html, /말씀하신 요구 1건/);
  assert.doesNotMatch(html, /<script|<input|<textarea|https?:/);
  assert.match(html, /&lt;무엇&gt;/);
});

test('시각은 한국 시각으로 적는다', () => {
  assert.equal(when('2026-01-05T06:00:00Z'), '1월 5일 오후 3시');
  assert.equal(when('2026-01-05T15:07:00Z'), '1월 6일 오전 12시 7분');
});
