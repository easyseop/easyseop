// 지어낸 작은 자료로 계산 규칙만 본다. 실제 기록은 쓰지 않는다.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { compute, previousVisit } = require('../compute');
const { check } = require('../check');
const { buildView, briefing, when } = require('../view');
const { render } = require('../page');

const t = (day, hour = 0) => `2026-01-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00.000Z`;
const version = (n, day, line = n) => ({ n, at: t(day), lines: [line], text: `문장 ${n}`, done_when: '조건', ...(n > 1 ? { change: '바꿈' } : {}) });
const base = (extra = {}) => ({
  project: { name: '시험' }, source: { read_at: t(28) }, agents: [{ reports: [{ line: 90 }] }],
  messages: [{ line: 1, at: t(1), kind: '요구' }, { line: 2, at: t(10), kind: '변경' }],
  asks: [{ line: 1, what: '첫 요청', reqs: ['a'] }, { line: 2, what: '바꾼 요청', reqs: ['a'] }],
  requirements: [{ id: 'a', versions: [version(1, 1)] }],
  results: [], checks: [], decisions: [], guesses: [], ...extra,
});
const choice = (id, day, more = {}) => ({ id, at: t(day), question: `${id}?`, options: [{ name: '한다', effect: '바뀝니다.' }, { name: '안 한다', effect: '그대로입니다.' }], recommended: '한다', why: '까닭입니다.', ...more });
// 원장 검사용: 두 줄이 모두 요구의 출처인 앞뒤 맞는 원장
const sound = (extra = {}) => base({ requirements: [{ id: 'a', versions: [{ ...version(1, 1), lines: [1, 2] }] }], ...extra });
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

test('실패한 요구에 새 판을 붙여도 앞 판의 실패와 거듭 실패 알림이 남는다', () => {
  const ledger = base({ requirements: twoVersions, results: [result(2), result(3)], checks: [checked(2, '실패'), checked(3, '실패')] });
  const r = one(ledger);
  assert.equal(r.state, '보고만 있음');
  assert.equal(r.carried.failures, 2);
  assert.equal(compute(ledger).decisions[0].type, '거듭 실패');
  assert.match(render(buildView(compute(ledger), ledger)), /앞 문장일 때는 확인 통과 못 함 \(2번\)/);
  ledger.checks.push(checked(12, '통과', { covers: [{ req: 'a', v: 2 }] }));
  assert.equal(one(ledger).carried, null);
});

test('앞 판이 전체로는 실패였으면 확인됐던 것으로 보지 않는다', () => {
  const r = one(base({ requirements: twoVersions, results: [result(2)], checks: [checked(2, '실패', { aspect: '화면' }), checked(3, '통과')] }));
  assert.equal(r.state, '보고만 있음');
  assert.equal(r.carried.failures, 1);
});

test('더 오래된 변경본의 통과는 새 변경본의 실패를 풀지 못한다', () => {
  const ledger = base({ results: [result(2), result(3)], checks: [checked(3, '실패'), checked(2, '통과', { at: t(5) })] });
  assert.equal(one(ledger).state, '확인 실패');
  assert.equal(one(ledger).checks.at(-1).validity, '더 새것의 판정이 있음');
  ledger.checks.push(checked(3, '통과', { at: t(6) }));
  assert.equal(one(ledger).state, '확인됨');
});

test('직접 "아니다"라고 하신 것은 AI의 통과로 풀리지 않고, 엇갈림으로 보인다', () => {
  const own = (day, verdict) => checked(day, verdict, { who: '소유자', aspect: '화면', commit: undefined, commit_at: null });
  const ledger = base({ results: [result(2)], checks: [checked(2, '통과', { aspect: '화면' }), own(4, '실패'), checked(5, '통과', { aspect: '화면' })] });
  const r = one(ledger);
  assert.equal(r.state, '확인 실패');
  assert.deepEqual(r.checkedBy, ['다른 AI']);
  assert.deepEqual(r.rejectedBy, ['소유자']);
  assert.equal(r.split, true);
  const html = render(buildView(compute(ledger), ledger));
  assert.match(html, /확인이 엇갈림/);
  assert.match(html, /직접 보시고는 아니라고 하심/);
  assert.match(html, /직접 확인하신 것/, '통과로 세지 않으므로 아직 없다고 말한다');
  ledger.checks.push(own(6, '통과'));
  assert.equal(one(ledger).state, '확인됨');
  assert.deepEqual(one(ledger).checkedBy, ['다른 AI', '소유자']);
});

test('기능만 통과했으면 화면은 확인하지 않았다고 말한다', () => {
  const ledger = base({ results: [result(2)], checks: [checked(2, '통과')] });
  assert.equal(one(ledger).screenUnseen, true);
  assert.match(render(buildView(compute(ledger), ledger)), /화면은 확인하지 않음/);
  ledger.checks.push(checked(2, '통과', { aspect: '화면' }));
  assert.equal(one(ledger).screenUnseen, false);
});

test('계속 지킬 것: 결과물이 없어도 됐다고 하지 않고, 어긴 기록을 보인다', () => {
  const rule = (broken) => base({ requirements: [{ id: 'a', type: '방식', rule: true, versions: [version(1, 1)], broken }] });
  assert.equal(one(rule([])).state, '지키는 중');
  const ledger = rule([{ at: t(5), what: '먼저 묻지 않았습니다.', found: 'AI가 스스로 알렸습니다' }]);
  assert.equal(one(ledger).state, '어긴 기록 있음');
  assert.equal(one(ledger, { until: t(4) }).state, '지키는 중');
  const html = render(buildView(compute(ledger), ledger));
  assert.match(html, /어긴 기록 1건, 1월 5일/);
  assert.match(html, /먼저 묻지 않았습니다/);
  assert.doesNotMatch(html, /됐다고 함/);
});

test('뒤로 미룬 것은 아직 안 한 것과 따로 세고, 초안만 나온 것은 됐다고 하지 않는다', () => {
  assert.equal(one(base({ requirements: [{ id: 'a', versions: [version(1, 1)], deferred: { at: t(3) } }] })).state, '뒤로 미룸');
  const r = one(base({ results: [result(2, ['a'], { partial: ['a'] })] }));
  assert.equal(r.state, '시작 전');
  assert.equal(r.partialOnly, true);
});

test('확인 실패: 고쳐도 새 확인이 와야 바뀐다', () => {
  const ledger = base({ results: [result(2), result(3)], checks: [checked(2, '실패')] });
  assert.equal(one(ledger).state, '확인 실패');
  assert.equal(one(ledger).fixedAfterFailure, true);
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

test('거두신 요구는 되살리셨을 때만 돌아온다. 새 판만으로는 돌아오지 않고 검사가 알려 준다', () => {
  const r = { id: 'a', versions: [version(1, 1), version(2, 12, 2)], cancelled: { line: 2, at: t(10) } };
  assert.equal(one(base({ requirements: [r] })).state, '취소됨');
  assert.match(check(base({ requirements: [r] })).errors.join(), /restored/);
  const back = { ...r, restored: { line: 2, at: t(11) } };
  assert.equal(one(base({ requirements: [back] })).state, '시작 전');
  assert.equal(check(base({ requirements: [back] })).errors.length, 0);
});

test('새로 시작한 뒤에는 이전 것의 결과물과 확인을 지금 요구의 근거로 세지 않는다', () => {
  const ledger = base({ results: [result(2)], checks: [checked(2, '통과')] });
  ledger.project.marks = [{ line: 2, at: t(10), text: '다시 만들라고 하신 뒤' }];
  assert.equal(one(ledger).state, '시작 전');
  assert.equal(one(ledger, { until: t(9) }).state, '확인됨');
});

test('다시 시작하면 이전 방향으로 묶이고, 이어 간 것과 더 하지 않기로 한 것을 센다', () => {
  const previous = { line: 2, at: t(10) };
  const ledger = base({ requirements: [{ id: 'a', versions: [version(1, 1)], previous }, { id: 'b', versions: [version(1, 1)], previous }, { id: 'n', versions: [version(1, 10, 2)], continues: ['a'] }] });
  const m = compute(ledger);
  assert.deepEqual(m.requirements.map((r) => r.id), ['n']);
  assert.deepEqual([m.previous.continued.length, m.previous.left.length], [1, 1]);
  assert.equal(compute(ledger, { until: t(9) }).requirements.length, 2);
});

test('요청 하나하나를 센다. 한 말에 이어진 요청이 있어도 빠진 요청은 드러난다', () => {
  const ledger = base();
  ledger.asks.push({ line: 1, what: '빠진 요청' });
  ledger.messages.push({ line: 3, at: t(11), kind: null }, { line: 4, at: t(11), kind: '참고 자료' }, { line: 5, at: t(11), kind: '질문', outcome: { what: '답함', line: 6, at: t(12) } }, { line: 7, at: t(12), kind: '요구' });
  const m = compute(ledger);
  assert.equal(m.asks, 3);
  assert.deepEqual(m.unlinked.asks.map((a) => a.what), ['빠진 요청']);
  assert.deepEqual(m.unlinked.messages.map((x) => x.line), [7], '요청을 하나도 뽑지 않은 요구');
  assert.deepEqual(m.unclassified.map((x) => x.line), [3]);
  assert.deepEqual(compute(ledger, { until: t(11) }).unlinked.messages.map((x) => x.line), [5]);
  const html = render(buildView(m, ledger));
  assert.match(html, /어디에도 이어지지 않은 요청/);
  assert.match(html, /빠진 요청/);
  assert.match(html, /AI가 요청인 줄 몰랐던 말씀은 이 수에 없습니다/);
});

test('원장 검사: 요청과 요구의 출처가 서로 맞아야 한다', () => {
  assert.equal(check(sound()).errors.length, 0);
  assert.match(check(sound({ asks: [{ line: 1, what: '첫 요청', reqs: ['a'] }] })).errors.join(), /2번째 줄의 어느 요청/);
  assert.match(check(sound({ asks: [...sound().asks, { line: 1, what: '없는 곳', reqs: ['없음'] }] })).errors.join(), /요구 없음/);
});

test('결정: 답이 없으면 열려 있고, 답 전의 시점에서도 열려 있다. 막는 것이 먼저다', () => {
  const ledger = base({ decisions: [
    choice('x', 2, { if_none: '그대로 둡니다.' }),
    choice('y', 3, { blocks: '멈춥니다.' }),
    choice('z', 4, { answer: { line: 2, at: t(10), text: '예' } }),
  ] });
  assert.deepEqual(compute(ledger).decisions.map((d) => d.id), ['y', 'x']);
  assert.equal(compute(ledger, { until: t(9) }).decisions.length, 3);
});

test('거듭 실패한 요구가 여럿이어도 한 번에 묻고, 선택지와 권하는 답이 있다', () => {
  const both = { covers: [{ req: 'a', v: 1 }, { req: 'b', v: 1 }] };
  const ledger = base({ requirements: [{ id: 'a', versions: [version(1, 1)] }, { id: 'b', versions: [version(1, 1)] }], results: [result(2, ['a', 'b'])], checks: [checked(2, '실패', both), checked(3, '실패', both)] });
  const m = compute(ledger);
  assert.equal(m.decisions.length, 1);
  assert.equal(m.decisions[0].requirements.length, 2);
  const [d] = buildView(m, ledger).decisions;
  assert.ok(d.recommended && d.options.length >= 2 && d.options.every((o) => o.effect));
});

test('원장 검사: 결정에 결과가 적힌 선택지, 권하는 답, 까닭이 없으면 통과하지 못한다', () => {
  assert.equal(check(sound({ decisions: [choice('y', 3)] })).errors.length, 0);
  assert.match(check(sound({ decisions: [choice('y', 3, { options: [{ name: '한다' }, { name: '안 한다' }] })] })).errors.join(), /결과가 없습니다/);
  assert.match(check(sound({ decisions: [choice('y', 3, { recommended: undefined })] })).errors.join(), /권하는 답/);
  assert.match(check(sound({ decisions: [choice('y', 3, { why: '' })] })).errors.join(), /까닭/);
});

test('지난번: 이어 보낸 말은 한 번의 방문으로 본다', () => {
  const m = [{ at: t(1, 1) }, { at: t(5, 1) }, { at: t(5, 2) }, { at: t(9, 1) }, { at: t(9, 2) }];
  assert.equal(previousVisit(m), t(5, 2));
  assert.equal(previousVisit(m.slice(0, 1)), null);
});

test('마지막 말씀 뒤: 직접 하신 답은 달라진 것으로 세지 않는다. 더 앞선 때부터 본 것은 따로 이름을 붙인다', () => {
  const ledger = base({ results: [result(5), result(11)], checks: [checked(5, '통과')], decisions: [choice('z', 4, { answer: { line: 2, at: t(10), text: '한다' } })] });
  ledger.project.marks = [{ line: 1, at: t(1), text: '시작하신 뒤' }];
  const m = compute(ledger);
  assert.equal(m.since, t(10));
  assert.deepEqual(m.changes.results.map((r) => r.commit), ['c11']);
  assert.equal(m.changes.answers.length, 0);
  assert.equal(m.wide.results.length, 2);
  assert.equal(m.wide.answers.length, 1);
  const quietLedger = base();
  assert.equal(buildView(compute(quietLedger), quietLedger).changes[0].text, '달라진 것이 없습니다.');
});

test('고친 뒤 확인하지 않은 것은 마지막 말씀 뒤에 그대로 드러난다', () => {
  const ledger = base({ results: [result(2), result(11, ['a'], { name: '마지막 수정' })], checks: [checked(2, '실패')] });
  assert.match(buildView(compute(ledger), ledger).changes[0].text, /마지막 수정.*확인한 기록은 없습니다/);
});

test('원장 검사: 없는 판, 없는 변경본, 소유자의 말이 아닌 출처를 찾는다', () => {
  assert.equal(check(sound({ results: [result(2)], checks: [checked(2, '통과')] })).errors.length, 0);
  assert.match(check(base({ checks: [checked(2, '통과', { covers: [{ req: 'a', v: 9 }] })] })).errors.join(), /9판/);
  assert.match(check(base({ checks: [checked(2, '통과', { commit_at: null })] })).errors.join(), /변경본/);
  assert.match(check(base({ requirements: [{ id: 'a', versions: [version(1, 1, 77)] }] })).errors.join(), /77/);
  assert.match(check(sound({ checks: [checked(2, '통과', { who: '소유자' })] })).errors.join(), /직접 하신 말에서/);
});

test('짧은 보고는 다섯 문장 이하이고 숫자가 페이지와 같다. 페이지에는 스크립트와 입력 칸이 없다', () => {
  const ledger = base({ results: [result(2), result(11)], checks: [checked(2, '통과')], decisions: [choice('y', 3, { question: '<무엇>으로 할까요?', blocks: '멈춥니다.' })], guesses: [{ at: t(1), rank: 1, text: '이렇게 이해했습니다.' }] });
  const view = buildView(compute(ledger), ledger);
  const text = briefing(view).join(' ');
  const html = render(view);
  assert.ok((text.match(/(니다|세요)\. ?/g) || []).length <= 5);
  assert.match(text, /정하실 것은 1건/);
  assert.match(text, /권하는 답은 “한다”/);
  assert.match(text, /AI가 정리했고, 아직 확인받기 전/);
  assert.match(html, /정할 것 1건/);
  assert.match(text, /지금의 요구 1건은 만들지 않은 AI가 확인해 통과 1건\(그 뒤 바뀜\)/);
  assert.match(html, /지금의 요구 1건/);
  assert.doesNotMatch(html, /<script|<input|<textarea|https?:|소유자|본인/);
  assert.match(html, /&lt;무엇&gt;/);
  assert.doesNotMatch(html.replace(/title="[^"]*"/g, ''), /c11/, '변경 번호는 글로 보이지 않는다');
});

test('시각은 한국 시각으로 적는다', () => {
  assert.equal(when('2026-01-05T06:00:00Z'), '1월 5일 오후 3시');
  assert.equal(when('2026-01-05T15:07:00Z'), '1월 6일 오전 12시 7분');
});
