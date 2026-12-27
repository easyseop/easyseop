// 지어낸 작은 자료로 계산 규칙만 본다. 실제 기록은 쓰지 않는다.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { compute, previousVisit } = require('../compute');
const { check } = require('../check');
const { buildView, briefing, spokenLines, when } = require('../view');
const { render } = require('../page');

const t = (day, hour = 0) => `2026-01-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00.000Z`;
const version = (n, day, line = n) => ({ n, at: t(day), lines: [line], text: `문장 ${n}`, done_when: '조건', ...(n > 1 ? { change: '바꿈' } : {}) });
const html = (ledger, options) => render(buildView(compute(ledger, options), ledger));
const base = (extra = {}) => ({
  project: { name: '시험' }, source: { read_at: t(28) }, agents: [{ reports: [{ line: 90 }] }],
  messages: [{ line: 1, at: t(1), kind: '요구' }, { line: 2, at: t(10), kind: '변경' }],
  asks: [{ line: 1, what: '첫 요청', reqs: ['a'] }, { line: 2, what: '바꾼 요청', reqs: ['a'] }],
  requirements: [{ id: 'a', versions: [version(1, 1)] }],
  results: [], checks: [], decisions: [], guesses: [], ...extra,
});
const choice = (id, day, more = {}) => ({ id, name: `이름${id}`, at: t(day), question: `${id}?`, options: [{ name: '한다', effect: '바뀜' }, { name: '안 한다', effect: '그대로임' }], recommended: '한다', why: '사유', ...more });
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
  assert.equal(r.carried[0].streak, 2);
  assert.equal(compute(ledger).decisions[0].type, '거듭 실패');
  assert.match(html(ledger), /다른 AI\(기능\) · 1월 3일 · 불합격 \(변경 전 문장 기준\)/);
  ledger.checks.push(checked(12, '통과', { covers: [{ req: 'a', v: 2 }] }));
  assert.equal(one(ledger).carried.length, 0);
  assert.equal(one(ledger).state, '확인됨');
});

test('앞 판이 전체로는 실패였으면 확인됐던 것으로 보지 않는다', () => {
  const r = one(base({ requirements: twoVersions, results: [result(2)], checks: [checked(2, '실패', { aspect: '화면' }), checked(3, '통과')] }));
  assert.equal(r.state, '보고만 있음');
  assert.equal(r.carried.length, 1);
});

test('더 오래된 변경본의 통과는 새 변경본의 실패를 풀지 못한다', () => {
  const ledger = base({ results: [result(2), result(3)], checks: [checked(3, '실패'), checked(2, '통과', { at: t(5) })] });
  assert.equal(one(ledger).state, '확인 실패');
  assert.equal(one(ledger).checks.at(-1).validity, '더 새것의 판정이 있음');
  ledger.checks.push(checked(4, '통과'));
  assert.equal(one(ledger).state, '확인됨');
});

test('같은 변경본을 두고 판정이 갈리면 나중 통과가 이기지 않고 엇갈림으로 보인다', () => {
  for (const order of [['실패', '통과'], ['통과', '실패']]) {
    const ledger = base({ results: [result(3)], checks: [checked(3, order[0]), checked(3, order[1], { at: t(6) })] });
    assert.equal(one(ledger).state, '확인 실패');
    assert.equal(one(ledger).split, true);
    assert.match(html(ledger), /판정 엇갈림/);
  }
});

test('직접 하신 "아니다"는 문장에 더하고 AI가 통과시켜도 남는다. 직접 푸셔야 풀린다', () => {
  const own = (day, verdict, v) => checked(day, verdict, { who: '소유자', aspect: '화면', commit: undefined, commit_at: null, covers: [{ req: 'a', v }] });
  const versions = [version(1, 1), { ...version(2, 10), change: '더함' }];
  const ledger = base({ requirements: [{ id: 'a', versions }], results: [result(2), result(11)], checks: [own(4, '실패', 1), checked(11, '통과', { aspect: '화면', covers: [{ req: 'a', v: 2 }] })] });
  assert.equal(one(ledger).state, '확인 실패');
  assert.match(html(ledger), /판정 엇갈림 · 사용자 불합격/);
  ledger.checks.push(own(12, '통과', 2));
  assert.equal(one(ledger).state, '확인됨');
});

test('앞 판의 화면 실패는 새 판의 기능 통과로 없어지지 않는다. 화면을 다시 통과해야 확인됨이다', () => {
  const v2 = { covers: [{ req: 'a', v: 2 }] };
  const ledger = base({ requirements: twoVersions, results: [result(2), result(11)], checks: [checked(2, '실패', { aspect: '화면' }), checked(11, '통과', v2)] });
  assert.equal(one(ledger).state, '보고만 있음');
  assert.match(html(ledger), /다른 AI\(화면\) · 1월 2일 · 불합격 \(변경 전 문장 기준\)/);
  ledger.checks.push(checked(11, '통과', { ...v2, aspect: '화면' }));
  assert.equal(one(ledger).state, '확인됨');
});

test('통과한 요구에도 그 전에 통과하지 못한 횟수가 보인다', () => {
  const ledger = base({ results: [result(2), result(3), result(4)], checks: [checked(2, '실패'), checked(3, '실패'), checked(4, '통과')] });
  assert.match(html(ledger), /통과 전 독립 확인 불합격 2회/);
});

test('보고 하나가 여러 요구를 보았을 때, 다른 요구의 실패 까닭을 통과한 요구에 옮기지 않는다', () => {
  const ledger = base({ results: [result(2)], checks: [checked(2, '실패', { reason: '다른 요구의 까닭', covers: [{ req: 'a', v: 1, verdict: '통과' }] })] });
  assert.equal(one(ledger).decisive.reason, undefined);
  assert.doesNotMatch(html(ledger).split('변경 사항')[0], /다른 요구의 까닭/);
});

test('조건을 더하신 것을 뜻이 바뀌었다고 하지 않는다', () => {
  const make = (change) => base({ requirements: [{ id: 'a', versions: [version(1, 1), { ...version(2, 10), change }] }], results: [result(2)], checks: [checked(2, '통과')] });
  assert.match(html(make('더함')), /통과 후 추가된 조건/);
  assert.doesNotMatch(html(make('더함')), /통과 후 변경된 요구/);
  assert.match(html(make('바꿈')), /통과 후 변경된 요구/);
});

test('확인 뒤에 같은 파일이 바뀐 횟수를 센다. 다른 파일은 세지 않는다', () => {
  const commit = (day, ...files) => ({ commit: `c${day}`, at: t(day), files });
  const ledger = base({ results: [result(2)], checks: [checked(2, '통과')], commits: [commit(2, 'app.js', 'README.md'), commit(3, 'app.js'), commit(4, 'NOTE.md'), commit(5, 'other.js'), commit(6, 'app.js')] });
  assert.equal(one(ledger).state, '확인됨');
  assert.equal(one(ledger).fileChanges, 2);
  assert.equal(one(ledger, { until: t(4) }).fileChanges, 1);
  assert.match(html(ledger), /완료 <b>0건/);
  assert.match(html(ledger), /관련 파일 변경 2회의 영향/);
});

test('통과가 무엇을 보지 않았는지 보인다. 적혀 있지 않으면 모른다고 한다', () => {
  assert.match(html(base({ results: [result(2)], checks: [checked(2, '통과')] })), /미확인 사항<\/dt><dd>화면 모양/);
  assert.match(html(base({ results: [result(2)], checks: [checked(2, '통과', { covers: [{ req: 'a', v: 1, not_seen: ['실제 휴대폰'] }] })] })), /미확인 사항<\/dt><dd>화면 모양, 실제 휴대폰/);
  const ledger = sound({ results: [result(12)], checks: [checked(12, '통과')] });
  ledger.project.marks = [{ line: 2, at: t(10), text: '다시 만들라고 하신 뒤' }];
  assert.match(check(ledger).errors.join(), /not_seen/);
});

test('원문과 견준 결과는 한 번 보이고, 견준 적이 없으면 그렇게 말한다', () => {
  const ledger = base({ comparisons: [{ at: t(12), who: '다른 AI', source: { line: 90 }, asks: 50, missing: 4 }] });
  assert.match(html(ledger), /요청 약 50건 중 누락 약 4건/);
  assert.match(html(ledger, { until: t(11) }), /원문 대조 기록 없음/);
});

test('올리지 못한 변경본이 있으면 잃을 수 있다고 알린다', () => {
  const ledger = base({ unpushed: 2 });
  ledger.project.local_only = '정리되면 사라집니다.';
  assert.match(html(ledger), /정리되면 사라집니다/);
  assert.doesNotMatch(html({ ...ledger, unpushed: 0 }), /정리되면 사라집니다/);
});

test('답 없이 AI가 진행한 결정은 열린 결정이 아니고 따로 보인다', () => {
  const ledger = base({ decisions: [choice('y', 3, { proceeded: { at: t(5), text: 'AI가 권한 대로 했습니다.' } })] });
  assert.equal(compute(ledger).decisions.length, 0);
  assert.equal(compute(ledger, { until: t(4) }).decisions.length, 1);
  assert.match(html(ledger), /답변 없이 AI가 진행한 결정/);
});

test('원장 검사: 고르실 답에 없는 답, 이미 저장된 변경본을 적지 않은 결과물을 찾는다', () => {
  const answer = (choiceName) => ({ decisions: [choice('y', 3, { answer: { line: 2, at: t(10), text: '응', choice: choiceName } })] });
  assert.equal(check(sound(answer('한다'))).errors.length, 0);
  assert.match(check(sound(answer('딴 답'))).errors.join(), /고르실 답 가운데 없습니다/);
  assert.match(check(sound({ results: [result(2, ['a'], { commit: undefined, saved_as: 'abc1234' })] })).errors.join(), /abc1234/);
});

test('직접 "아니다"라고 하신 것은 AI의 통과로 풀리지 않고, 엇갈림으로 보인다', () => {
  const own = (day, verdict) => checked(day, verdict, { who: '소유자', aspect: '화면', commit: undefined, commit_at: null });
  const ledger = base({ results: [result(2)], checks: [checked(2, '통과', { aspect: '화면' }), own(4, '실패'), checked(5, '통과', { aspect: '화면' })] });
  const r = one(ledger);
  assert.equal(r.state, '확인 실패');
  assert.deepEqual(r.checkedBy, ['다른 AI']);
  assert.deepEqual(r.rejectedBy, ['소유자']);
  assert.equal(r.split, true);
  const page = html(ledger);
  assert.match(page, /판정 엇갈림/);
  assert.match(page, /판정 엇갈림 · 사용자 불합격/);
  assert.match(page, /사용자가 통과로 확인한 요구 0건/, '통과로 세지 않으므로 아직 없다고 말한다');
  ledger.checks.push(own(6, '통과'));
  assert.equal(one(ledger).state, '확인됨');
  assert.deepEqual(one(ledger).checkedBy, ['다른 AI', '소유자']);
});

test('화면 확인이 없으면 모양은 따로 보지 않았다고 말한다', () => {
  const ledger = base({ results: [result(2)], checks: [checked(2, '통과')] });
  assert.equal(one(ledger).screenUnseen, true);
  assert.match(html(ledger), /화면 모양/);
  ledger.checks.push(checked(2, '통과', { aspect: '화면' }));
  assert.equal(one(ledger).screenUnseen, false);
});

test('계속 지킬 것: 결과물이 없어도 됐다고 하지 않고, 어긴 기록을 보인다', () => {
  const rule = (broken) => base({ requirements: [{ id: 'a', type: '방식', rule: true, versions: [version(1, 1)], broken }] });
  assert.equal(one(rule([])).state, '확인하지 않음');
  assert.match(html(rule([])), /준수 여부 미확인 1건/);
  const looked = rule([]);
  looked.requirements[0].looked = { at: t(3), who: '다른 AI', what: '기록 전체 점검' };
  assert.equal(one(looked).state, '찾지 못함');
  assert.match(html(looked), /점검 결과 위반 미발견 1건/);
  const failed = rule([]);
  failed.checks.push(checked(6, '실패', { reason: '확인하지 않은 것을 됐다고 했습니다.' }));
  assert.equal(one(failed).state, '어긴 기록 있음', '통과하지 못한 확인도 어긴 기록이다');
  assert.match(html(failed), /확인하지 않은 것을 됐다고 했습니다/);
  const ledger = rule([{ at: t(5), what: '먼저 묻지 않았습니다.', found: 'AI가 스스로 알렸습니다' }]);
  assert.equal(one(ledger).state, '어긴 기록 있음');
  assert.equal(one(ledger, { until: t(4) }).state, '확인하지 않음');
  const page = html(ledger);
  assert.match(page, /위반 기록 있음 1건/);
  assert.match(page, /먼저 묻지 않았습니다/);
  assert.doesNotMatch(page, /구현됨/);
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
  assert.deepEqual([m.previous.joined.length, m.previous.pending.length, m.previous.left.length], [1, 0, 1]);
  ledger.requirements[2].pending = [{ id: 'a', what: '빠진 조건' }];
  assert.equal(compute(ledger).previous.pending.length, 1);
  assert.match(html(ledger), /통합했으나 확인 기준 미정 1건/);
  assert.equal(compute(ledger, { until: t(9) }).requirements.length, 2);
  // 그때 아직 이전 것이 아니던 요구를 이어 온 것처럼 보이지 않는다
  ledger.requirements[2].versions[0].at = t(3);
  assert.deepEqual(compute(ledger, { until: t(9) }).byId.get('n').continues, []);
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
  const page = html(ledger);
  assert.match(page, /연결되지 않은 요청/);
  assert.match(page, /빠진 요청/);
  assert.match(page, /AI가 요청으로 인식하지 못한 발언은 제외된 수/);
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
  const page = html(ledger);
  assert.match(page, /<h2>결정 필요 2건/);
  assert.match(page, /“이름x 1번”/, '결정마다 이름을 붙인 답의 예가 있다');
  assert.match(page, /권고안: 한다/);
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
  assert.deepEqual(m.wide.results.map((r) => r.commit), ['c5'], '위에 적은 것을 되풀이하지 않는다');
  assert.equal(m.wide.answers.length, 1);
  const quietLedger = base();
  assert.equal(buildView(compute(quietLedger), quietLedger).changes[0].text, '변경 없음');
});

test('고친 뒤 확인하지 않은 것은 마지막 말씀 뒤에 그대로 드러난다', () => {
  const ledger = base({ results: [result(2), result(11, ['a'], { name: '마지막 수정' })], checks: [checked(2, '실패')] });
  assert.match(buildView(compute(ledger), ledger).changes[0].text, /마지막 수정 \(독립 확인 전\)/);
});

test('원장 검사: 없는 판, 없는 변경본, 소유자의 말이 아닌 출처를 찾는다', () => {
  assert.equal(check(sound({ results: [result(2)], checks: [checked(2, '통과')] })).errors.length, 0);
  assert.match(check(base({ checks: [checked(2, '통과', { covers: [{ req: 'a', v: 9 }] })] })).errors.join(), /9판/);
  assert.match(check(base({ checks: [checked(2, '통과', { commit_at: null })] })).errors.join(), /변경본/);
  assert.match(check(base({ requirements: [{ id: 'a', versions: [version(1, 1, 77)] }] })).errors.join(), /77/);
  assert.match(check(sound({ checks: [checked(2, '통과', { who: '소유자' })] })).errors.join(), /직접 하신 말에서/);
});

test('짧은 보고는 네 문장 이하이고 숫자가 페이지와 같다. 페이지에는 스크립트와 입력 칸이 없다', () => {
  const ledger = base({ results: [result(2), result(11)], checks: [checked(2, '통과')], decisions: [choice('y', 3, { question: '<무엇>의 선택', blocks: '진행 불가' })], guesses: [{ id: 'g', at: t(1), rank: 1, text: '이해한 내용' }] });
  const view = buildView(compute(ledger), ledger);
  const list = briefing(view);
  const page = render(view);
  assert.ok(list.length <= 4);
  assert.match(list[1], /결정 필요: 1건 — 이름y\(권고안: 한다\), 이해 확인 요청 1건/);
  assert.match(list[2], /전체 1건 중 완료 0건, 미완료 1건\(AI 정리본, 사용자 확인 전\)/);
  assert.match(page, /결정 필요 1건/);
  assert.match(page, /AI 정리본 · 사용자 확인 전/);
  assert.match(page, /요구 1건<\/h2>/);
  assert.match(page, /미완료 <b>1건/);
  assert.doesNotMatch(page, /<script|<input|<textarea|https?:|소유자|본인/);
  assert.match(page, /&lt;무엇&gt;/);
  assert.doesNotMatch(page.replace(/title="[^"]*"/g, ''), /c11/, '변경 번호는 글로 보이지 않는다');
});

test('문서도 통과한 뒤 바뀌면 지금 확인된 것으로 세지 않는다', () => {
  const commit = (day) => ({ commit: `c${day}`, at: t(day), files: ['설계.md'] });
  const ledger = base({ results: [result(2, ['a'], { kind: '문서' })], checks: [checked(2, '통과', { aspect: '내용' })], commits: [commit(2)] });
  assert.equal(buildView(compute(ledger), ledger).done.length, 1);
  ledger.commits.push(commit(5));
  assert.equal(one(ledger).fileChanges, 1);
  assert.equal(buildView(compute(ledger), ledger).done.length, 0);
});

test('짐작에 주신 답은 "아니다"도 남고, 답 없이 사라진 짐작은 검사가 알려 준다', () => {
  const guess = { id: 'g', at: t(1), rank: 1, text: '이렇게 이해했습니다.' };
  const shown = [{ id: 'g', at: t(2), text: guess.text }];
  assert.equal(check(sound({ guesses: [guess], shown })).errors.length, 0);
  assert.match(check(sound({ guesses: [], shown })).errors.join(), /답 기록 없이 사라졌습니다/);
  const no = sound({ guesses: [{ ...guess, answer: { line: 2, at: t(10), choice: '아니다' } }], shown });
  assert.equal(check(no).errors.length, 0);
  assert.match(html(no), /사용자가 아니라고 한 추정[^]*1월 10일 · 미수정/);
  assert.match(html(no, { until: t(9) }), /이해 확인 요청 1건[^]*가\. 이렇게 이해했습니다/, '답하시기 전에는 여쭌 채로 있다');
  no.guesses[0].answer.fixed = '문장 변경';
  assert.match(html(no), /수정 내용: 문장 변경/);
  const yes = sound({ guesses: [{ ...guess, answer: { line: 2, at: t(10), choice: '맞다' } }], shown });
  assert.match(html(yes), /사용자가 맞다고 한 추정 <b>1건/);
  assert.match(check(sound({ guesses: [{ ...guess, answer: { line: 2, at: t(10), choice: '글쎄' } }] })).errors.join(), /맞다, 아니다/);
});

test('새로 시작한 때는 직접 하신 말에서만 나오고, 그 전의 실패와 "아니다"는 계속 보인다', () => {
  const own = checked(5, '실패', { who: '소유자', aspect: '화면', commit: undefined, commit_at: null, reason: '단추가 눌리지 않는다고 하셨습니다.', source: { line: 1 } });
  const ledger = sound({ results: [result(2), result(3), result(12)], checks: [checked(2, '실패'), checked(3, '실패'), own] });
  ledger.project.marks = [{ at: t(10), text: '다시' }];
  assert.match(check(ledger).errors.join(), /줄\(line\)이 없습니다/);
  ledger.project.marks[0].line = 1;
  assert.match(check(ledger).errors.join(), /말씀과 다릅니다/);
  ledger.project.marks[0].line = 2;
  assert.equal(check(ledger).errors.length, 0);
  assert.equal(one(ledger).state, '보고만 있음');
  const page = html(ledger);
  assert.match(page, /새 제품 착수 전 사용자 불합격 1회 · 독립 확인 불합격 2회/);
  assert.match(page, /사용자 불합격 판정 <b>1건/);
  assert.match(page, /단추가 눌리지 않는다고 하셨습니다/);
});

test('"그 전까지"는 통과보다 앞선 것만 세고, 뒤에 직접 하신 "아니다"를 앞의 일로 적지 않는다', () => {
  const own = checked(6, '실패', { who: '소유자', aspect: '화면', commit: undefined, commit_at: null });
  const after = base({ results: [result(2)], checks: [checked(2, '통과', { aspect: '화면' }), own] });
  assert.equal(one(after).failuresBeforePass, 0);
  assert.doesNotMatch(html(after), /통과 전 독립 확인 불합격/);
  const mixed = base({ results: [result(2), result(3), result(4)], checks: [checked(2, '실패'), checked(3, '통과', { aspect: '화면' }), checked(4, '실패')] });
  assert.equal(one(mixed).failuresBeforePass, 1);
  assert.match(html(mixed), /통과 전 독립 확인 불합격 1회/);
});

test('거듭 실패를 여쭌 뒤에는, 답하신 때보다 뒤에 또 통과하지 못했을 때만 다시 여쭌다', () => {
  const ledger = base({ results: [result(2), result(3)], checks: [checked(2, '실패'), checked(3, '실패')], decisions: [choice('r', 4, { repeated: true, answer: { line: 2, at: t(10), text: '한다', choice: '한다' } })] });
  assert.equal(compute(ledger).decisions.length, 0);
  ledger.checks.push(checked(12, '실패'));
  assert.equal(compute(ledger).decisions.length, 1);
});

test('시각은 한국 시각으로 적는다', () => {
  assert.equal(when('2026-01-05T06:00:00Z'), '1월 5일 오후 3시');
  assert.equal(when('2026-01-05T15:07:00Z'), '1월 6일 오전 12시 7분');
});

test('완료와 미완료를 더하면 전체이고, 작업 규칙과 후순위는 어느 쪽에도 들지 않는다', () => {
  const req = (id, more = {}) => ({ id, versions: [version(1, 1)], ...more });
  const on = (id, day, verdict) => checked(day, verdict, { covers: [{ req: id, v: 1 }] });
  const ledger = base({
    requirements: [req('a'), req('b'), req('c'), req('d'), req('e'), req('f', { deferred: { at: t(2) } }), req('g', { rule: true, type: '방식' })],
    results: [result(2, ['a', 'b', 'c', 'd']), result(5, ['d'])], checks: [on('a', 2, '통과'), on('b', 2, '실패'), on('d', 2, '통과')],
  });
  const m = compute(ledger);
  const n = Object.fromEntries(Object.entries(m.places).map(([k, list]) => [k, list.map((r) => r.id).join()]));
  assert.deepEqual(n, { 완료: 'a', '확인 불합격': 'b', '확인 전': 'c', 미착수: 'e', '재확인 필요': 'd', 후순위: 'f', 규칙: 'g' });
  const v = buildView(m, ledger);
  assert.deepEqual([v.total, v.done.length, v.openCount, v.later.length, v.rules.n], [5, 1, 4, 1, 1]);
  assert.equal(v.done.length + v.openCount, v.total);
  assert.equal(v.total + v.later.length + v.rules.n, m.requirements.length, '어느 요구도 화면에서 빠지지 않는다');
});

test('직접 "아니다"라고 하신 요구는 다른 AI가 통과시켜도 완료에 들지 않는다', () => {
  const own = (day, verdict) => checked(day, verdict, { who: '소유자', aspect: '화면', commit: undefined, commit_at: null });
  const ledger = base({ results: [result(2), result(5)], checks: [own(4, '실패'), checked(5, '통과', { aspect: '화면' }), checked(5, '통과')] });
  assert.equal(one(ledger).place, '확인 불합격');
  assert.equal(buildView(compute(ledger), ledger).done.length, 0);
  ledger.checks.push(own(6, '통과'));
  assert.equal(one(ledger).place, '완료');
});

test('단계의 상태는 결과물, 결정, 확인에서 계산하고, 끝나지 않은 첫 단계가 현재 단계다', () => {
  const stage = (id, by, more) => ({ id, name: `단계${id}`, at: t(1), by, ...more });
  const ledger = sound({ decisions: [choice('z', 2)] });
  ledger.project.stages = [stage('1', '결과물', { reqs: ['a'] }), stage('2', '결정', { decision: 'z' }), stage('3', '완료', { reqs: ['a'] })];
  const now = () => { const s = compute(ledger).stages; return [s.current, ...s.list.map((x) => x.state)]; };
  assert.equal(check(ledger).errors.length, 0);
  assert.deepEqual(now(), [1, '진행 중', '예정', '예정']);
  ledger.results.push(result(3, ['a'], { partial: ['a'] }));
  assert.deepEqual(now(), [1, '진행 중', '예정', '예정'], '일부만 된 것은 작성으로 세지 않는다');
  ledger.results.push(result(4));
  assert.deepEqual(now(), [2, '완료', '진행 중', '예정']);
  assert.match(html(ledger), /현재 단계: <b>2단계 단계2 \(전체 3단계\)/);
  ledger.decisions[0].answer = { line: 2, at: t(10), text: '한다', choice: '한다' };
  ledger.checks.push(checked(4, '실패'));
  assert.deepEqual(now(), [3, '완료', '완료', '진행 중'], '불합격은 구현 단계가 아니라 확인 단계에 남는다');
  const reopened = { ...ledger, requirements: [...ledger.requirements, { id: 'b', versions: [version(1, 1)] }], project: { ...ledger.project, stages: ledger.project.stages.map((s) => (s.id === '1' ? { ...s, reqs: ['a', 'b'] } : s)) } };
  assert.deepEqual(compute(reopened).stages.list.map((x) => x.state), ['진행 중', '완료', '진행 중'], '앞 단계가 다시 열리면 현재 단계가 되고, 시작한 뒤 단계는 예정으로 되돌리지 않는다');
  assert.equal(compute(reopened).stages.current, 1);
  ledger.results.push(result(12)); ledger.checks.push(checked(12, '통과'));
  assert.deepEqual(now(), [null, '완료', '완료', '완료']);
  ledger.results.push(result(14));
  assert.deepEqual(now(), [3, '완료', '완료', '진행 중'], '통과 뒤 바뀌면 다시 끝나지 않은 단계다');
});

test('원장 검사: 단계의 상태를 손으로 적거나, 어느 단계에도 없는 요구가 있으면 알려 준다', () => {
  const ledger = sound();
  ledger.project.stages = [{ id: '1', name: '확인', at: t(1), by: '완료', reqs: ['없음'], state: '완료' }];
  const errors = check(ledger).errors.join();
  assert.match(errors, /상태는 적지 않습니다/);
  assert.match(errors, /요구 없음 이\(가\) 없습니다/);
  assert.match(errors, /a: 어느 단계에도 속하지 않았습니다/);
});

test('문체만 고친 문장은 어느 때로 보아도 쓰고, 화면의 말은 문어체다', () => {
  const v = { ...version(1, 1), wording: [{ at: t(20), text: '다듬은 문장', style: true }] };
  assert.equal(one(base({ requirements: [{ id: 'a', versions: [v] }] }), { until: t(5) }).text, '다듬은 문장');
  assert.deepEqual(spokenLines('<p>됐습니다.</p><p>맞습니까?</p><p>적어 주세요.</p><p>사용자가 “아니다”라고 함</p>'), ['됐습니다.', '맞습니까?', '적어 주세요.']);
  const both = [checked(2, '실패'), checked(3, '실패')];
  const ledger = base({ results: [result(2), result(3)], checks: both, decisions: [choice('y', 3)], guesses: [{ id: 'g', at: t(1), rank: 1, text: '이해한 내용' }] });
  assert.deepEqual(spokenLines(html(ledger)), []);
});
