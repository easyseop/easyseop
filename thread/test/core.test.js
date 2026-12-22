// 구현자의 자체 규칙 시험. 참고 자료이며 제3자 검증을 대신하지 않는다.  실행: node --test thread/test
const test = require('node:test');
const assert = require('node:assert');
const core = require('../core.js');

const mk = () => core.seed(Date.parse('2026-11-28T06:00:00Z'));
const get = (s, u, path, query) => core.handle(s, { method: 'GET', path, userId: u, query });
const send = (s, u, method, path, body, key) => {
  // 검증 기록은 화면이 그렇듯 '내가 본 최신 구현 보고'를 함께 보낸다.
  const m = /^tasks\/([^/]+)\/records$/.exec(path);
  if (m && body && typeof body === 'object' && ['func', 'field', 'deploy'].includes(body.kind) && !('seen_impl' in body) && s.tasks[m[1]]) {
    const t = s.tasks[m[1]];
    const r = s.records.filter((x) => x.task_id === t.id && x.kind === 'impl' && x.criteria_version === t.criteria_version).pop();
    body = Object.assign({ seen_impl: r ? r.id : null }, body);
  }
  // 구현 완료 보고는 '내가 본 업무의 수정 번호'를 함께 보낸다.
  if (m && body && typeof body === 'object' && body.kind === 'impl' && !('rev' in body) && s.tasks[m[1]]) body = Object.assign({ rev: s.tasks[m[1]].rev }, body);
  return core.handle(s, { method, path, userId: u, body, idemKey: key });
};

test('같은 요청 키로 다시 보내면 기록은 한 건만 남는다', () => {
  const s = mk();
  const before = s.records.length;
  const body = { kind: 'note', body: '팀장 2명 수신 확인', evidence: '팀장 회신' };
  const a = send(s, 'u_me', 'POST', 'tasks/t4/records', body, 'k1');
  const b = send(s, 'u_me', 'POST', 'tasks/t4/records', body, 'k1');
  assert.equal(a.status, 200); assert.equal(b.status, 200);
  assert.equal(b.body.replayed, true);
  assert.equal(b.body.saved.record_id, a.body.saved.record_id);
  assert.equal(s.records.length, before + 1);
});

test('요청 키가 없는 저장은 받지 않는다', () => {
  assert.equal(send(mk(), 'u_me', 'POST', 'tasks/t4/records', { kind: 'note', body: 'x' }).status, 400);
});

test('열람이 제한된 업무는 구성원에게도 없는 업무처럼 보인다', () => {
  const s = mk();
  assert.equal(get(s, 'u_me', 'tasks/t11').status, 404);
  assert.equal(get(s, 'u_jisu1', 'tasks/t11').status, 404);
  assert.equal(get(s, 'u_jisu2', 'tasks/t11').status, 200);
  assert.equal(send(s, 'u_me', 'POST', 'tasks/t11/records', { kind: 'note', body: 'x' }, 'k').status, 404);
  const all = JSON.stringify([get(s, 'u_me', 'home'), get(s, 'u_me', 'projects/p2'), get(s, 'u_me', 'search', { q: '급여' }), get(s, 'u_me', 'search', { q: '예외' })]);
  assert.ok(!all.includes('관리자 권한 예외 계정 내역'));
  assert.ok(!all.includes('"t11"'));
});

test('이름이 같은 다른 사람에게 인계 업무가 가지 않는다', () => {
  const s = mk();
  const ids = (u) => get(s, u, 'home').body.handoffs.map((t) => t.id);
  assert.deepEqual(ids('u_jisu1'), ['t8']);
  assert.deepEqual(ids('u_jisu2'), ['t11']);
});

test('볼 수 없는 자료는 목록과 근거 연결에서 빠진다', () => {
  const s = mk();
  const t = get(s, 'u_jisu1', 'tasks/t4').body.task;
  assert.ok(!t.materials.some((m) => m.id === 'mt2'));
  assert.ok(!JSON.stringify(t).includes('야간 당번의 개인 연락처.'));
  assert.ok(get(s, 'ai_claude', 'tasks/t4').body.task.materials.every((m) => m.id !== 'mt2'));
  assert.ok(get(s, 'u_me', 'tasks/t4').body.task.materials.some((m) => m.id === 'mt2'));
});

test('종전 기준의 통과는 현행 기준의 통과가 아니다', () => {
  const func = get(mk(), 'u_me', 'tasks/t3').body.task.stages.find((x) => x.key === 'func');
  assert.equal(func.state, 'fail');
  assert.equal(func.previous.outcome, 'pass');
  assert.equal(func.previous.version, 1);
});

test('완료 조건을 바꾸면 기준이 올라가고 이전 검증은 현재 결과에서 빠진다', () => {
  const s = mk();
  const t = get(s, 'u_me', 'tasks/t1').body.task;
  const r = send(s, 'u_me', 'PATCH', 'tasks/t1', { rev: t.rev, fields: { status: 'doing', next_action: '다시 검증한다', next_owner_id: 'ai_claude', done_criteria: ['새 조건'] } }, 'k2');
  assert.equal(r.status, 200);
  assert.equal(r.body.task.criteria_version, 2);
  assert.ok(r.body.task.stages.every((x) => x.state === 'none' && x.previous));
});

test('구현자는 제3자 검증을 남길 수 없고, 검증 통과 전에는 완료로 바꿀 수 없다', () => {
  const s = mk();
  const rec = { kind: 'func', outcome: 'pass', body: '통과', evidence: '직접 확인', criteria_version: 2 };
  assert.equal(send(s, 'ai_claude', 'POST', 'tasks/t3/records', rec, 'a').status, 422);
  const t = get(s, 'u_me', 'tasks/t3').body.task;
  assert.equal(send(s, 'u_me', 'PATCH', 'tasks/t3', { rev: t.rev, fields: { status: 'done' } }, 'b').status, 422);
  assert.equal(send(s, 'ai_codex', 'POST', 'tasks/t3/records', rec, 'c').status, 200);
  const t2 = get(s, 'u_me', 'tasks/t3').body.task;
  assert.equal(send(s, 'u_me', 'PATCH', 'tasks/t3', { rev: t2.rev, fields: { status: 'done' } }, 'd').status, 200);
});

test('AI는 실사용자 검증과 운영 배포 결과를 남길 수 없다', () => {
  const s = mk();
  assert.equal(send(s, 'ai_codex', 'POST', 'tasks/t3/records', { kind: 'field', outcome: 'pass', body: 'x', evidence: 'y', criteria_version: 2 }, 'a').status, 422);
  assert.equal(send(s, 'ai_codex', 'POST', 'tasks/t3/records', { kind: 'deploy', outcome: 'pass', body: 'x', criteria_version: 2 }, 'b').status, 422);
});

test('다른 사람이 먼저 바꾼 업무는 덮어쓰지 않는다', () => {
  const s = mk();
  const t = get(s, 'u_me', 'tasks/t6').body.task;
  assert.equal(send(s, 'u_dev', 'PATCH', 'tasks/t6', { rev: t.rev, fields: { next_action: 'A' } }, 'a').status, 200);
  assert.equal(send(s, 'u_me', 'PATCH', 'tasks/t6', { rev: t.rev, fields: { next_action: 'B' } }, 'b').status, 409);
  assert.equal(s.tasks.t6.next_action, 'A');
});

test('결정은 지정된 사람만, 한 번만 내린다', () => {
  const s = mk();
  assert.equal(send(s, 'u_dev', 'POST', 'tasks/t5/decision', { option: 'a' }, 'a').status, 403);
  const r = send(s, 'u_me', 'POST', 'tasks/t5/decision', { option: 'a', rev: s.tasks.t5.rev }, 'b');
  assert.equal(r.status, 200);
  assert.equal(r.body.task.status, 'todo');
  assert.equal(r.body.task.next_owner.id, 'ai_claude');
  assert.equal(send(s, 'u_me', 'POST', 'tasks/t5/decision', { option: 'b', rev: s.tasks.t5.rev }, 'c').status, 409);
  assert.ok(!get(s, 'u_me', 'home').body.decisions.some((t) => t.id === 't5'));
});

test('AI 조회가 실패해도 마지막 결과는 남고 현재 상태만 확인 안 됨이 된다', () => {
  const s = mk();
  send(s, 'u_me', 'POST', 'demo/agent-link', { id: 'ai_claude', reachable: false }, 'a');
  const before = s.agents[0].last_result;
  const a = send(s, 'u_me', 'POST', 'agents/ai_claude/poll', {}, 'b').body.agents.find((x) => x.agent.id === 'ai_claude');
  assert.equal(a.state_text, '확인 안 됨');
  assert.equal(a.last_result, before);
  assert.ok(a.last_polled_at > a.last_result_at);
});

test('진척은 완료한 요구사항 수로만 센다', () => {
  const p = get(mk(), 'u_me', 'projects/p1').body;
  assert.deepEqual([p.progress.done, p.progress.total], [2, 7]);
  assert.equal(p.later.length, 2);
});

test('같은 요청 키를 다른 내용에 다시 쓰면 받지 않는다', () => {
  const s = mk();
  assert.equal(send(s, 'u_me', 'POST', 'tasks/t4/records', { kind: 'note', body: 'A' }, 'k').status, 200);
  assert.equal(send(s, 'u_me', 'POST', 'tasks/t10/records', { kind: 'note', body: 'B' }, 'k').status, 422);
});

test('잘못된 수정 요청은 저장되지 않고 오류로 답한다', () => {
  const s = mk();
  const rev = s.tasks.t6.rev;
  for (const fields of ['abc', 5, null, [], { status: 'toString' }, { status: 'constructor' }, { next_owner_id: '__proto__' }]) {
    assert.equal(send(s, 'u_me', 'PATCH', 'tasks/t6', { rev, fields }, 'k' + JSON.stringify(fields)).status, 422);
  }
  assert.equal(s.tasks.t6.status, 'todo');
  assert.equal(get(s, '__proto__', 'home').status, 401);
  assert.equal(get(s, 'u_me', 'tasks/constructor').status, 404);
});

test('완료된 업무에 검증 실패가 들어오면 완료가 풀리고 담당자에게 돌아간다', () => {
  const s = mk();
  const r = send(s, 'u_dev', 'POST', 'tasks/t1/records', { kind: 'func', outcome: 'fail', body: '재확인에서 실패', evidence: '2건 누락', criteria_version: 1 }, 'k');
  assert.equal(r.status, 200);
  assert.equal(r.body.task.status, 'doing');
  assert.equal(r.body.task.next_owner.id, 'ai_claude');
  assert.equal(get(s, 'u_me', 'projects/p1').body.progress.done, 1);
});

test('볼 수 없는 업무는 건수만 알리고, 요구사항 상태는 사실대로 보인다', () => {
  const s = mk();
  s.tasks.t11.status = 'blocked'; s.tasks.t11.blocked_reason = '비밀';
  const p = get(s, 'u_jisu1', 'projects/p2').body;
  const r = p.milestones[1].requirements.find((x) => x.id === 'r24');
  assert.equal(r.status, 'blocked');
  assert.equal(r.hidden_tasks, 1);
  assert.equal(r.tasks.length, 0);
  assert.ok(!JSON.stringify(p).includes('비밀'));
});

test('통과로 남기려면 시험이 모두 통과해야 하고, 근거 수준이 구분된다', () => {
  const s = mk();
  const bad = send(s, 'ai_codex', 'POST', 'tasks/t3/records', { kind: 'func', outcome: 'pass', body: 'x', criteria_version: 2, proof: { test_passed: 6, test_total: 7 } }, 'a');
  assert.equal(bad.status, 422);
  const okr = send(s, 'ai_codex', 'POST', 'tasks/t3/records', { kind: 'func', outcome: 'pass', body: 'x', evidence: '변경 화면 7개 경로 확인', criteria_version: 2, proof: { commit: 'ABC1234', test_passed: 7, test_total: 7 } }, 'b');
  assert.equal(okr.body.task.stages[1].current.evidence_level, 'checkable');
  assert.equal(get(s, 'u_me', 'tasks/t4').body.task.records.find((r) => r.id === 'c7').evidence_level, 'stated');
});

test('마지막 확인 뒤 바뀐 것은 확인하면 비워지고, 볼 수 없는 업무의 변경은 섞이지 않는다', () => {
  const s = mk();
  const h = get(s, 'u_me', 'home').body;
  assert.ok(h.since.total > 0);
  assert.ok(h.since.changes.every((c) => c.task_id !== 't11'));
  assert.equal(send(s, 'u_me', 'POST', 'home/seen', { until: h.since.until }, 'k').body.since.total, 0);
});

test('AI 연결 시연 기능도 볼 수 있는 사람만 쓴다', () => {
  assert.equal(send(mk(), 'u_new', 'POST', 'demo/agent-link', { id: 'ai_codex', reachable: true }, 'k').status, 404);
});

// ── 2차 제3자 검증에서 나온 반례
test('바뀐 완료 조건을 보지 않고 남긴 검증 결과는 받지 않는다', () => {
  const s = mk();
  const rec = { kind: 'func', outcome: 'pass', body: '확인', evidence: '직접 봄', criteria_version: 1 };
  const t = get(s, 'u_me', 'tasks/t4').body.task;
  send(s, 'u_me', 'PATCH', 'tasks/t4', { rev: t.rev, fields: { done_criteria: ['팀장 14명 전원이 받았다'] } }, 'a');
  assert.equal(send(s, 'u_dev', 'POST', 'tasks/t4/records', rec, 'b').status, 409);
  assert.equal(get(s, 'u_me', 'tasks/t4').body.task.stages[0].state, 'none');
});

test('현행 기준에서 실패한 단계가 있으면 완료로 바꿀 수 없다', () => {
  const s = mk();
  send(s, 'u_new', 'POST', 'tasks/t1/records', { kind: 'field', outcome: 'fail', body: '누락', evidence: '2건', criteria_version: 1 }, 'a');
  assert.equal(s.tasks.t1.status, 'doing');
  assert.equal(send(s, 'u_me', 'PATCH', 'tasks/t1', { rev: s.tasks.t1.rev, fields: { status: 'done' } }, 'b').status, 422);
  send(s, 'u_dev', 'POST', 'tasks/t2/records', { kind: 'deploy', outcome: 'fail', body: '배포 실패', criteria_version: 1 }, 'c');
  assert.equal(s.tasks.t2.status, 'doing');
});

test('처리 중 오류가 나면 아무것도 바뀌지 않는다', () => {
  const s = mk();
  const before = JSON.stringify(s.tasks.t5);
  const r = send(s, 'u_me', 'POST', 'tasks/t5/decision', { option: 'b', note: { toString: 1 } }, 'a');
  assert.ok(r.status === 200 ? s.records.some((x) => x.task_id === 't5' && x.kind === 'decision') : JSON.stringify(s.tasks.t5) === before);
  for (const body of [null, 5, 'x', [], { kind: 'note', body: { toString: 1 } }, { kind: 'func', outcome: 'pass', body: 'x', evidence: 'y', criteria_version: 1, proof: 'zz' }]) {
    assert.ok(send(s, 'u_me', 'POST', 'tasks/t6/records', body, 'k' + JSON.stringify(body)).status < 500);
  }
});

test('시험 건수는 숫자 두 개가 모두 있어야 하고, 배포도 실패한 시험으로는 통과가 안 된다', () => {
  const s = mk();
  const base = { kind: 'deploy', outcome: 'pass', body: 'x', criteria_version: 2 };
  for (const proof of [{ test_passed: 3 }, { test_passed: true, test_total: true }, { test_passed: '7', test_total: '7' }, { test_passed: [3], test_total: [3] }, { test_passed: 1, test_total: 9 }]) {
    assert.equal(send(s, 'u_dev', 'POST', 'tasks/t3/records', Object.assign({ proof }, base), 'k' + JSON.stringify(proof)).status, 422);
  }
});

test('바뀐 것 목록은 전부 보이고, 확인은 본 데까지만 처리된다', () => {
  const s = mk();
  for (let i = 0; i < 17; i++) send(s, 'u_dev', 'PATCH', 'tasks/t6', { rev: s.tasks.t6.rev, fields: { next_action: '조치 ' + i } }, 'n' + i);
  const h = get(s, 'u_me', 'home').body;
  assert.equal(h.since.changes.length, h.since.total);
  send(s, 'u_dev', 'PATCH', 'tasks/t6', { rev: s.tasks.t6.rev, fields: { next_action: '그 뒤에 생긴 것' } }, 'late');
  s.changes[s.changes.length - 1].at = new Date(Date.parse(h.since.until) + 1000).toISOString();
  assert.equal(send(s, 'u_me', 'POST', 'home/seen', { until: h.since.until }, 'seen').body.since.total, 1);
});

test('결과를 남기면서 다음 사람에게 넘길 수 있고, 볼 수 없는 사람에게는 못 넘긴다', () => {
  const s = mk();
  const r = send(s, 'u_me', 'POST', 'tasks/t4/records', { kind: 'note', body: '보냄', rev: s.tasks.t4.rev, handoff: { next_owner_id: 'u_dev', next_action: '수신 확인을 검토한다', purpose: 'review' } }, 'a');
  assert.equal(r.body.task.next_owner.id, 'u_dev');
  assert.deepEqual(get(s, 'u_me', 'home').body.handoffs.map((t) => t.id).includes('t4'), false);
  assert.ok(get(s, 'u_dev', 'home').body.handoffs.some((t) => t.id === 't4'));
  assert.equal(send(s, 'u_jisu2', 'POST', 'tasks/t11/records', { kind: 'note', body: 'x', rev: s.tasks.t11.rev, handoff: { next_owner_id: 'u_me', next_action: 'y', purpose: 'work' } }, 'b').status, 422);
});

test('저장이 반영됐는지 요청 키로 물을 수 있다', () => {
  const s = mk();
  assert.equal(get(s, 'u_me', 'saves/k1').body.applied, false);
  send(s, 'u_me', 'POST', 'tasks/t4/records', { kind: 'note', body: 'x' }, 'k1');
  assert.equal(get(s, 'u_me', 'saves/k1').body.applied, true);
  assert.equal(get(s, 'u_dev', 'saves/k1').body.applied, false);
});

test('전달·조율 업무는 다른 사람의 확인 한 단계만 쓴다', () => {
  const s = mk();
  const t = get(s, 'u_me', 'tasks/t4').body.task;
  assert.deepEqual(t.stages.map((x) => x.label), ['제3자 검수']);
  assert.equal(send(s, 'u_me', 'POST', 'tasks/t4/records', { kind: 'deploy', outcome: 'pass', body: 'x', criteria_version: 1 }, 'a').status, 422);
  assert.equal(send(s, 'u_me', 'POST', 'tasks/t4/records', { kind: 'func', outcome: 'pass', body: 'x', evidence: 'y', criteria_version: 1 }, 'b').status, 422);
  assert.equal(send(s, 'u_dev', 'POST', 'tasks/t4/records', { kind: 'func', outcome: 'pass', body: 'x', evidence: 'y', criteria_version: 1 }, 'c').status, 200);
});

// ── 3차 제3자 검증에서 나온 반례
test('완료된 업무는 넘길 수 없고, 낡은 화면에서 넘기면 충돌한다', () => {
  const s = mk();
  const ho = { next_owner_id: 'u_me', next_action: '검토한다', purpose: 'work' };
  assert.equal(send(s, 'u_dev', 'POST', 'tasks/t2/records', { kind: 'note', body: 'x', rev: s.tasks.t2.rev, handoff: ho }, 'a').status, 422);
  assert.equal(send(s, 'u_dev', 'POST', 'tasks/t1/records', { kind: 'func', outcome: 'fail', body: 'x', evidence: 'y', criteria_version: 1, rev: s.tasks.t1.rev, handoff: ho }, 'b').status, 422);
  assert.equal(s.tasks.t1.status, 'done');
  const old = s.tasks.t6.rev;
  send(s, 'u_me', 'PATCH', 'tasks/t6', { rev: old, fields: { next_owner_id: 'u_jisu1' } }, 'c');
  assert.equal(send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'note', body: 'x', rev: old, handoff: { next_owner_id: 'u_new', next_action: 'y', purpose: 'work' } }, 'd').status, 409);
  assert.equal(s.tasks.t6.next_owner_id, 'u_jisu1');
});

test('낡은 화면에서 내린 결정은 충돌한다', () => {
  const s = mk();
  const old = s.tasks.t5.rev;
  send(s, 'u_dev', 'PATCH', 'tasks/t5', { rev: old, fields: { status: 'hold', blocked_reason: '법무 검토' } }, 'a');
  assert.equal(send(s, 'u_me', 'POST', 'tasks/t5/decision', { option: 'a', rev: old }, 'b').status, 409);
  assert.equal(s.tasks.t5.decision.chosen, null);
});

test('바뀐 것이 100건을 넘어도 전부 나오고, 인계 문구에 소속이 붙는다', () => {
  const s = mk();
  for (let i = 0; i < 103; i++) send(s, 'u_dev', 'PATCH', 'tasks/t6', { rev: s.tasks.t6.rev, fields: { next_action: 'm' + i } }, 'n' + i);
  const h = get(s, 'u_me', 'home').body;
  assert.equal(h.since.changes.length, h.since.total);
  send(s, 'u_me', 'PATCH', 'tasks/t10', { rev: s.tasks.t10.rev, fields: { next_owner_id: 'u_jisu2' } }, 'x');
  assert.ok(s.changes[s.changes.length - 1].text.includes('김지수(정보보안팀)'));
  assert.equal(send(s, 'u_me', 'POST', 'home/seen', { until: '2026-11-28 05:00' }, 'y').status, 422);
});

// ── 4차 독립 검증에서 나온 반례
test('일을 넘겨받아 한 사람은 그 일을 스스로 검수할 수 없다', () => {
  const s = mk();
  const rec = { kind: 'func', outcome: 'pass', body: '확인', evidence: '통화 기록', criteria_version: 1 };
  send(s, 'u_new', 'POST', 'tasks/t13/records', { kind: 'note', body: '넘김', rev: s.tasks.t13.rev, handoff: { next_owner_id: 'u_dev', next_action: '통화한다', purpose: 'work' } }, 'a');
  assert.equal(s.tasks.t13.assignee_id, 'u_dev');
  assert.equal(send(s, 'u_dev', 'POST', 'tasks/t13/records', rec, 'b').status, 422);
  assert.equal(send(s, 'u_new', 'POST', 'tasks/t13/records', rec, 'c').status, 422);
  assert.equal(send(s, 'u_dev', 'POST', 'tasks/t13/records', { kind: 'note', body: 'x', rev: s.tasks.t13.rev, handoff: { next_owner_id: 'u_new', next_action: '검수', purpose: 'review' } }, 'd').status, 422);
  assert.equal(send(s, 'u_me', 'POST', 'tasks/t13/records', rec, 'e').status, 200);
  // 수정으로 다음 담당자를 바꿔도 담당자가 함께 바뀐다
  send(s, 'u_me', 'PATCH', 'tasks/t6', { rev: s.tasks.t6.rev, fields: { next_owner_id: 'u_new' } }, 'f');
  assert.equal(s.tasks.t6.assignee_id, 'u_new');
  assert.ok(s.tasks.t6.workers.includes('u_dev'));
});

test('완료된 업무는 수정으로도 인계할 수 없고, 열린 업무에는 다음 담당자가 있어야 한다', () => {
  const s = mk();
  assert.equal(send(s, 'u_me', 'PATCH', 'tasks/t1', { rev: s.tasks.t1.rev, fields: { next_owner_id: 'u_dev', next_action: '다시 본다' } }, 'a').status, 422);
  assert.equal(send(s, 'u_me', 'PATCH', 'tasks/t1', { rev: s.tasks.t1.rev, fields: { status: 'doing', next_action: '다시 본다' } }, 'b').status, 422);
  assert.equal(send(s, 'u_me', 'PATCH', 'tasks/t1', { rev: s.tasks.t1.rev, fields: { status: 'doing', next_action: '다시 본다', next_owner_id: 'u_dev' } }, 'c').status, 200);
  assert.equal(send(s, 'u_me', 'PATCH', 'tasks/t6', 'str', 'd').status, 422);
});

// ── 5차 독립 검증에서 나온 반례
test('예전에 맡았던 사람은 시드 업무에서도 검수할 수 없다', () => {
  const s = mk();
  const rec = { kind: 'func', outcome: 'pass', body: '확인', evidence: 'x', criteria_version: 1 };
  assert.equal(send(s, 'ai_claude', 'POST', 'tasks/t4/records', rec, 'a').status, 422);
  assert.equal(send(s, 'u_dev', 'POST', 'tasks/t13/records', rec, 'b').status, 422);
  assert.equal(send(s, 'u_jisu2', 'POST', 'tasks/t10/records', rec, 'c').status, 422);
});

test('검증한 사람이 나중에 그 업무를 맡거나 구현을 보고하면 그 통과는 효력을 잃는다', () => {
  const s = mk();
  const pass = { kind: 'func', outcome: 'pass', body: '확인', evidence: 'x', criteria_version: 1 };
  assert.equal(send(s, 'u_dev', 'POST', 'tasks/t010/records', pass, 'a').status, 200);
  // 업무 담당자가 아닌 사람은 구현 완료를 보고할 수 없다. 담당자가 다시 보고하면 앞선 통과는 효력을 잃는다.
  const no = send(s, 'u_dev', 'POST', 'tasks/t010/records', { kind: 'impl', body: '고침', criteria_version: 1 }, 'b');
  assert.equal(no.status, 422);
  assert.match(no.body.error, /업무 담당자 .+ 님만/);
  assert.equal(send(s, s.tasks.t010.assignee_id, 'POST', 'tasks/t010/records', { kind: 'impl', body: '고침', criteria_version: 1 }, 'b2').status, 200);
  assert.equal(get(s, 'u_me', 'tasks/t010').body.task.stages[1].state, 'redo');
  assert.equal(send(s, 'u_me', 'PATCH', 'tasks/t010', { rev: s.tasks.t010.rev, fields: { status: 'done' } }, 'c').status, 422);
  // 다른 업무: 통과시킨 사람이 담당자가 되는 경우
  assert.equal(send(s, 'u_dev', 'POST', 'tasks/t020/records', pass, 'd').status, 200);
  send(s, 'u_me', 'PATCH', 'tasks/t020', { rev: s.tasks.t020.rev, fields: { next_owner_id: 'u_dev' } }, 'e');
  assert.equal(get(s, 'u_me', 'tasks/t020').body.task.stages[1].state, 'redo');
  assert.equal(send(s, 'u_me', 'PATCH', 'tasks/t020', { rev: s.tasks.t020.rev, fields: { status: 'done' } }, 'f').status, 422);
});

test('결정 대기 중에는 완료할 수 없고, 완료하면서 담당자를 바꿀 수 없다', () => {
  const s = mk();
  send(s, 'u_dev', 'POST', 'tasks/t5/records', { kind: 'impl', body: 'x', criteria_version: 1 }, 'a0');
  send(s, 'u_new', 'POST', 'tasks/t5/records', { kind: 'func', outcome: 'pass', body: 'x', evidence: 'y', criteria_version: 1 }, 'a');
  assert.equal(send(s, 'u_me', 'PATCH', 'tasks/t5', { rev: s.tasks.t5.rev, fields: { status: 'done' } }, 'b').status, 422);
  send(s, 'ai_verifier', 'POST', 'tasks/t030/records', { kind: 'func', outcome: 'pass', body: 'x', evidence: 'y', criteria_version: 1 }, 'c');
  assert.equal(send(s, 'u_me', 'PATCH', 'tasks/t030', { rev: s.tasks.t030.rev, fields: { status: 'done', next_owner_id: 'u_dev' } }, 'd').status, 422);
  assert.equal(send(s, 'u_me', 'PATCH', 'tasks/t030', { rev: s.tasks.t030.rev, fields: { status: 'done' } }, 'e').status, 200);
  assert.equal(s.tasks.t030.next_owner_id, null);
});

test('검수자가 결과를 남기면 업무가 담당자에게 돌아간다', () => {
  const s = mk();
  send(s, 'u_me', 'POST', 'tasks/t4/records', { kind: 'note', body: '보냄', rev: s.tasks.t4.rev, handoff: { next_owner_id: 'u_jisu1', next_action: '검수한다', purpose: 'review' } }, 'a');
  const r = send(s, 'u_jisu1', 'POST', 'tasks/t4/records', { kind: 'func', outcome: 'fail', body: '수신 확인 1건 누락', evidence: '기록 대조', criteria_version: 1 }, 'b');
  assert.equal(r.body.task.next_owner.id, 'u_me');
  assert.ok(get(s, 'u_me', 'home').body.handoffs.some((t) => t.id === 't4'));
  assert.ok(!get(s, 'u_jisu1', 'home').body.handoffs.some((t) => t.id === 't4'));
});

test('단순 메모는 변경 목록에 올라가지 않고, 인계와 검증 결과만 올라간다', () => {
  const s = mk();
  const n0 = s.changes.length;
  send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'note', body: '작업 사본을 다시 만들었다' }, 'a');
  assert.equal(s.changes.length, n0);
  send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'note', body: '끝', rev: s.tasks.t6.rev, handoff: { next_owner_id: 'u_new', next_action: '확인', purpose: 'review' } }, 'b');
  assert.equal(s.changes.length, n0 + 1);
  assert.ok(s.changes[s.changes.length - 1].text.startsWith('이하람(시스템운영팀) 님에게'));
});

// ── AI 기록 도구가 쓰는 창구
test('구성원이 요구사항 아래에 업무를 등록하고, 구성원이 아니면 요구사항이 없는 것처럼 보인다', () => {
  const s = mk();
  const before = get(s, 'u_me', 'projects/p3').body.milestones[0].requirements[0].tasks.length;
  const body = { requirement_id: 'r31', title: '받은 업무 읽기 명령', goal: 'AI가 인계 내용을 읽는다', done_criteria: ['목록이 나온다'], next_action: '명령을 만든다' };
  const r = send(s, 'ai_claude', 'POST', 'tasks', body, 'a');
  assert.equal(r.status, 200);
  assert.equal(r.body.task.assignee.id, 'ai_claude');
  assert.equal(send(s, 'ai_claude', 'POST', 'tasks', body, 'b').status, 409);
  assert.equal(send(s, 'u_new', 'POST', 'tasks', body, 'c').status, 404);
  assert.equal(send(s, 'ai_claude', 'POST', 'tasks', Object.assign({}, body, { title: '' }), 'd').status, 422);
  assert.ok(get(s, 'u_me', 'projects/p3').body.milestones[0].requirements[0].tasks.length === before + 1);
});

test('결정 요청은 업무를 막힘으로 바꾸고 결정권자의 결정 대기에 올린다', () => {
  const s = mk();
  const id = send(s, 'ai_claude', 'POST', 'tasks', { requirement_id: 'r33', title: '근거 자동 수집', goal: 'g', done_criteria: ['c'], next_action: 'n' }, 'a').body.saved.task_id;
  const opt = (l, to) => ({ label: l, effect: '영향', next_action: '조치', next_owner_id: to });
  const req = { rev: s.tasks[id].rev, question: '커밋되지 않은 변경이 있을 때 구현 완료 보고를 받을까요?', reason: '근거가 실제 변경과 달라질 수 있다', owner_id: 'u_me', options: [opt('거절한다', 'ai_claude'), opt('경고만 한다', 'ai_claude')], recommended: 0 };
  assert.equal(send(s, 'ai_claude', 'POST', `tasks/${id}/decision-request`, Object.assign({}, req, { owner_id: 'ai_verifier' }), 'b').status, 422);
  assert.equal(send(s, 'ai_claude', 'POST', `tasks/${id}/decision-request`, req, 'c').status, 200);
  assert.equal(s.tasks[id].status, 'blocked');
  assert.ok(get(s, 'u_me', 'home').body.decisions.some((t) => t.id === id));
  assert.equal(send(s, 'ai_claude', 'POST', `tasks/${id}/decision-request`, Object.assign({}, req, { rev: s.tasks[id].rev }), 'd').status, 409);
  const d = send(s, 'u_me', 'POST', `tasks/${id}/decision`, { option: 'a', rev: s.tasks[id].rev }, 'e');
  assert.equal(d.body.task.status, 'todo');
  assert.equal(d.body.task.next_owner.id, 'ai_claude');
});

// ── 6차 독립 검증에서 나온 반례
test('완료된 업무에 구현이 다시 보고되면 완료가 풀린다', () => {
  const s = mk();
  const r = send(s, 'ai_claude', 'POST', 'tasks/t1/records', { kind: 'impl', body: '재구현', criteria_version: 1 }, 'a');
  assert.equal(r.body.task.status, 'doing');
  assert.equal(r.body.task.next_owner.id, 'ai_claude');
  assert.equal(get(s, 'u_me', 'projects/p1').body.progress.done, 1);
});

test('검증자가 본 뒤 구현이 다시 보고됐으면 그 검증은 받지 않는다', () => {
  const s = mk();
  send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'impl', body: '1차', criteria_version: 1 }, 'a');
  const seen = s.records[s.records.length - 1].id;
  send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'impl', body: '2차', criteria_version: 1 }, 'b');
  const stale = { kind: 'func', outcome: 'pass', body: '확인', evidence: 'x', criteria_version: 1, seen_impl: seen };
  assert.equal(send(s, 'u_me', 'POST', 'tasks/t6/records', stale, 'c').status, 409);
  assert.equal(send(s, 'u_me', 'POST', 'tasks/t6/records', Object.assign({}, stale, { seen_impl: s.records[s.records.length - 1].id }), 'd').status, 200);
});

test('같은 저장을 다시 보내면 결과는 그대로, 업무 내용은 지금 상태로 돌려준다', () => {
  const s = mk();
  send(s, 'u_me', 'POST', 'tasks/t4/records', { kind: 'note', body: 'x' }, 'k');
  send(s, 'u_dev', 'PATCH', 'tasks/t4', { rev: s.tasks.t4.rev, fields: { title: '바뀐 제목' } }, 'other');
  const again = send(s, 'u_me', 'POST', 'tasks/t4/records', { kind: 'note', body: 'x' }, 'k');
  assert.equal(again.body.replayed, true);
  assert.equal(again.body.task.title, '바뀐 제목');
  assert.ok(JSON.stringify(s.idem).length < 2000);
});

// ── 7차 디자인 검토에서 나온 반례
test('요청받지 않은 사람이 검증 결과를 남겨도 업무가 업무 담당자에게 돌아가고 다음 조치가 맞게 바뀐다', () => {
  const s = mk();
  const r = send(s, 'u_dev', 'POST', 'tasks/t010/records', { kind: 'func', outcome: 'pass', body: '확인', evidence: 'x', criteria_version: 1 }, 'a');
  assert.equal(r.body.task.next_owner.id, 'ai_claude');
  assert.ok(r.body.task.next_action.includes('완료 처리'));
  assert.equal(r.body.task.can_complete, false); // 결과를 남긴 사람은 완료 처리할 수 없다
  assert.equal(get(s, 'ai_claude', 'tasks/t010').body.task.can_complete, true);
});

test('검증 요청은 요청 기록으로 남고 단계에 요청됨으로 보이며, 완료하면 진행 상황이 갱신된다', () => {
  const s = mk();
  const r = send(s, 'u_me', 'POST', 'tasks/t4/records', { kind: 'note', body: '보냄', rev: s.tasks.t4.rev, handoff: { next_owner_id: 'u_jisu1', next_action: '검수한다', purpose: 'review' } }, 'a');
  assert.equal(r.body.task.records[0].kind, 'review_req');
  assert.equal(r.body.task.stages[0].text, '요청됨');
  send(s, 'u_jisu1', 'POST', 'tasks/t4/records', { kind: 'func', outcome: 'pass', body: '확인', evidence: 'x', criteria_version: 1 }, 'b');
  const d = send(s, 'u_me', 'PATCH', 'tasks/t4', { rev: s.tasks.t4.rev, fields: { status: 'done' } }, 'c');
  assert.equal(d.body.task.current_state, '완료 처리되었다.');
});

// ── 9차 독립 검증에서 나온 반례
test('같은 시각에 들어온 검증과 구현 재보고도 저장된 차례로 판단한다', () => {
  const s = mk();
  const at = Date.parse('2026-11-28T07:00:00Z');
  const put = (u, body, key) => core.handle(s, { method: 'POST', path: 'tasks/t6/records', userId: u, body, idemKey: key, now: at });
  put('u_dev', { kind: 'impl', body: '1차', criteria_version: 1 }, 'a');
  const seen = s.records[s.records.length - 1].id;
  assert.equal(put('u_jisu1', { kind: 'func', outcome: 'pass', body: '확인', evidence: 'x', criteria_version: 1, seen_impl: seen }, 'b').status, 200);
  put('u_dev', { kind: 'impl', body: '2차', criteria_version: 1, rev: s.tasks.t6.rev }, 'c');
  assert.equal(get(s, 'u_me', 'tasks/t6').body.task.stages[1].state, 'redo');
  assert.equal(send(s, 'u_me', 'PATCH', 'tasks/t6', { rev: s.tasks.t6.rev, fields: { status: 'done' } }, 'd').status, 422);
});

test('검증자에게 업무를 인계하면 그 검증이 효력을 잃는다는 것을 결과와 변경 목록이 알린다', () => {
  const s = mk();
  send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'impl', body: '구현', criteria_version: 1 }, 'a');
  send(s, 'u_jisu1', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'pass', body: '확인', evidence: 'x', criteria_version: 1 }, 'b');
  const r = send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'note', body: '넘김', rev: s.tasks.t6.rev, handoff: { next_owner_id: 'u_jisu1', next_action: '이어서 한다', purpose: 'work' } }, 'c');
  assert.deepEqual(r.body.saved.voided, ['제3자 기능 검증']);
  assert.ok(r.body.saved.summary.includes('재검증이 필요합니다'));
  assert.ok(s.changes[s.changes.length - 1].text.includes('재검증 필요'));
});

test('끊긴 저장의 반영 여부를 물으면 그 결과가 아직 유효한지도 함께 답한다', () => {
  const s = mk();
  send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'impl', body: '구현', criteria_version: 1 }, 'a');
  send(s, 'u_jisu1', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'pass', body: '확인', evidence: 'x', criteria_version: 1 }, 'k');
  assert.equal(get(s, 'u_jisu1', 'saves/k').body.voided, false);
  send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'impl', body: '다시', criteria_version: 1 }, 'c');
  const q = get(s, 'u_jisu1', 'saves/k').body;
  assert.equal(q.applied, true); assert.equal(q.voided, true);
});

test('통과가 효력을 잃으면 그 통과를 근거로 쓴 다음 조치도 재요청으로 바뀐다', () => {
  const s = mk();
  send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'impl', body: '구현', criteria_version: 1 }, 'a');
  const p = send(s, 'u_jisu1', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'pass', body: '확인', evidence: 'x', criteria_version: 1 }, 'b');
  assert.match(p.body.task.next_action, /완료 처리한다$/);
  const r = send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'impl', body: '다시', criteria_version: 1 }, 'c');
  assert.equal(r.body.task.next_action, '제3자 기능 검증을 다시 요청한다');
  assert.match(r.body.saved.summary, /다시 요청한다/);
  assert.notEqual(r.body.task.handoff_kind, 'result');
});

test('실패 뒤 다시 검증을 요청하면 단계에 요청받은 사람이 보인다', () => {
  const s = mk();
  send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'impl', body: '구현', criteria_version: 1 }, 'a');
  send(s, 'u_jisu1', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'fail', body: '안 됨', evidence: 'x', criteria_version: 1 }, 'b');
  const t = get(s, 'u_dev', 'tasks/t6').body.task;
  const r = send(s, t.next_owner.id, 'POST', 'tasks/t6/records', { kind: 'note', body: '보완함', rev: t.rev, handoff: { purpose: 'review', next_owner_id: 'u_jisu1', next_action: '다시 확인' } }, 'c');
  const f = r.body.task.stages.find((x) => x.key === 'func');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(f.state, 'fail'); assert.equal(f.requested_to.id, 'u_jisu1');
});

test('새 업무·기록의 id는 이미 있는 id와 겹치지 않는다', () => {
  const s = mk();
  const before = JSON.stringify(s.tasks.t180);
  s.seq = 179;
  const r = send(s, 'ai_claude', 'POST', 'tasks', { requirement_id: 'r31', title: '새 업무', goal: 'g', done_criteria: ['c'], next_action: 'n' }, 'a');
  assert.equal(r.status, 200); assert.notEqual(r.body.task.id, 't180');
  assert.equal(JSON.stringify(s.tasks.t180), before);
  assert.equal(new Set(s.records.map((x) => x.id)).size, s.records.length);
});

test('끊긴 저장을 다시 보내거나 반영 여부를 물으면, 그 뒤 업무가 바뀌었는지도 함께 답한다', () => {
  const s = mk();
  const body = { rev: s.tasks.t6.rev, fields: { status: 'blocked', blocked_reason: '자료 없음' } };
  send(s, 'u_dev', 'PATCH', 'tasks/t6', body, 'k');
  assert.equal(send(s, 'u_dev', 'PATCH', 'tasks/t6', body, 'k').body.changed_since, false);
  assert.equal(get(s, 'u_dev', 'saves/k').body.changed_since, false);
  send(s, 'u_me', 'PATCH', 'tasks/t6', { rev: s.tasks.t6.rev, fields: { status: 'doing' } }, 'm');
  assert.equal(send(s, 'u_dev', 'PATCH', 'tasks/t6', body, 'k').body.changed_since, true);
  assert.equal(get(s, 'u_dev', 'saves/k').body.changed_since, true);
});

test('결정을 요청해도 제3자 검증 단계는 요청됨으로 바뀌지 않는다', () => {
  const s = mk();
  const r = send(s, 'u_dev', 'POST', 'tasks/t6/decision-request', { rev: s.tasks.t6.rev, question: '어느 쪽?', reason: '정해지지 않음', owner_id: 'u_me',
    options: [{ label: 'A', effect: 'a', next_action: 'x', next_owner_id: 'u_dev' }, { label: 'B', effect: 'b', next_action: 'y', next_owner_id: 'u_dev' }] }, 'a');
  assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 200));
  const f = r.body.task.stages.find((x) => x.key === 'func');
  assert.equal(f.requested_to, null); assert.equal(f.text, '미실시');
});

test('통과가 더는 완료의 근거가 아니게 되면 "완료 처리한다"는 다음 조치가 남지 않는다', () => {
  const pass = (s) => { send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'impl', body: '구현', criteria_version: 1 }, 'a'); return send(s, 'u_jisu1', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'pass', body: '확인', evidence: 'x', criteria_version: 1 }, 'b'); };
  let s = mk(); assert.match(pass(s).body.task.next_action, /완료 처리한다$/);
  let r = send(s, 'u_dev', 'PATCH', 'tasks/t6', { rev: s.tasks.t6.rev, fields: { done_criteria: ['새 조건'] } }, 'c');
  assert.equal(r.body.task.next_action, '바뀐 완료 조건을 반영해 구현 완료를 보고하고 제3자 기능 검증을 요청한다');
  assert.ok(r.body.saved.changes.some((c) => c.field === 'next_action'));
  s = mk(); pass(s);
  r = send(s, 'u_new', 'POST', 'tasks/t6/records', { kind: 'field', outcome: 'fail', body: '안 됨', evidence: 'x', criteria_version: 1 }, 'c');
  assert.doesNotMatch(r.body.task.next_action, /완료 처리한다$/);
});

test('결정 대기 중에 검증 결과가 와도 결정권자의 차례는 그대로다', () => {
  const s = mk();
  send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'impl', body: '구현', criteria_version: 1 }, 'a');
  send(s, 'u_dev', 'POST', 'tasks/t6/decision-request', { rev: s.tasks.t6.rev, question: '어느 쪽?', reason: '미정', owner_id: 'u_me',
    options: [{ label: 'A', effect: 'a', next_action: 'x', next_owner_id: 'u_dev' }, { label: 'B', effect: 'b', next_action: 'y', next_owner_id: 'u_dev' }] }, 'b');
  const r = send(s, 'u_jisu1', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'pass', body: '확인', evidence: 'x', criteria_version: 1 }, 'c');
  assert.equal(r.status, 200); assert.equal(r.body.task.next_owner.id, 'u_me'); assert.match(r.body.task.next_action, /^결정한다/);
});

test('결과를 남기면서 그 업무를 자신이 맡으면, 그 결과가 효력이 없다는 것을 바로 알린다', () => {
  const s = mk();
  send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'impl', body: '구현', criteria_version: 1 }, 'a');
  const r = send(s, 'u_jisu1', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'pass', body: '확인', evidence: 'x', criteria_version: 1, rev: s.tasks.t6.rev, handoff: { next_owner_id: 'u_jisu1', next_action: '내가 한다', purpose: 'work' } }, 'b');
  if (r.status === 200) { assert.ok(r.body.saved.voided && r.body.saved.voided.length); assert.match(r.body.saved.summary, /효력을 잃었으며/); assert.ok(get(s, 'u_me', 'home').body.since.changes.some((c) => /재검증 필요/.test(c.text))); }
  else assert.ok(r.status >= 400 && r.status < 500);
});

test('반영되지 않은 저장을 확인하면 그 요청 키는 막혀, 늦게 도착한 같은 요청이 저장되지 않는다', () => {
  const s = mk(); const n = s.records.length;
  const c = send(s, 'u_dev', 'POST', 'saves/late1/cancel', null, undefined);
  assert.equal(c.body.applied, false);
  const r = send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'note', body: '늦게 온 메모', criteria_version: 1 }, 'late1');
  assert.equal(r.status, 409); assert.equal(s.records.length, n);
  send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'note', body: '메모', criteria_version: 1 }, 'ok1');
  assert.equal(send(s, 'u_dev', 'POST', 'saves/ok1/cancel', null, undefined).body.applied, true);
  assert.equal(send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'note', body: '메모', criteria_version: 1 }, 'ok1').body.replayed, true);
});

test('뒤 단계의 실패가 통과로 바뀌면 다음 조치가 실패 때 문구로 남지 않는다', () => {
  const s = mk();
  send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'impl', body: '구현', criteria_version: 1 }, 'a');
  send(s, 'u_jisu1', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'pass', body: '확인', evidence: 'x', criteria_version: 1 }, 'b');
  const f = send(s, 'u_new', 'POST', 'tasks/t6/records', { kind: 'deploy', outcome: 'fail', body: '배포 실패', evidence: 'x', criteria_version: 1 }, 'c');
  assert.doesNotMatch(f.body.task.next_action, /완료 처리한다$/);
  const p = send(s, 'u_new', 'POST', 'tasks/t6/records', { kind: 'deploy', outcome: 'pass', body: '배포됨', evidence: 'x', criteria_version: 1 }, 'd');
  assert.equal(p.status, 200, JSON.stringify(p.body).slice(0, 200));
  assert.match(p.body.task.next_action, /통과를 확인하고 업무를 완료 처리한다$/);
  assert.equal(get(s, 'u_dev', 'tasks/t6').body.task.can_complete, true); assert.equal(p.body.task.next_owner.id, 'u_dev');
});

test('실사용자 검증이 실패하면 그 단계를 다시 요청하고, 요청받은 사람의 결과로 담당자에게 돌아간다', () => {
  const s = mk();
  send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'impl', body: '구현', criteria_version: 1 }, 'a');
  send(s, 'u_jisu1', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'pass', body: '확인', evidence: 'x', criteria_version: 1 }, 'b');
  const f = send(s, 'u_new', 'POST', 'tasks/t6/records', { kind: 'field', outcome: 'fail', body: '안 됨', evidence: 'x', criteria_version: 1 }, 'c');
  assert.equal(f.body.task.next_action, '실사용자 검증에서 지적된 내용을 보완하고 실사용자 검증을 다시 요청한다');
  assert.equal(send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'note', body: '보완', rev: s.tasks.t6.rev, handoff: { next_owner_id: 'ai_codex', next_action: '다시 확인', purpose: 'review', stage: 'field' } }, 'd0').status, 422);
  const q = send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'note', body: '보완', rev: s.tasks.t6.rev, handoff: { next_owner_id: 'u_new', next_action: '다시 확인', purpose: 'review', stage: 'field' } }, 'd');
  assert.equal(q.status, 200, JSON.stringify(q.body).slice(0, 200));
  const st = q.body.task.stages; assert.equal(st.find((x) => x.key === 'field').requested_to.id, 'u_new'); assert.equal(st.find((x) => x.key === 'func').requested_to, null);
  assert.equal(q.body.task.review_stage, 'field');
  const p = send(s, 'u_new', 'POST', 'tasks/t6/records', { kind: 'field', outcome: 'pass', body: '됨', evidence: 'x', criteria_version: 1 }, 'e');
  assert.equal(p.body.task.next_owner.id, 'u_dev'); assert.match(p.body.task.next_action, /통과를 확인하고 업무를 완료 처리한다$/); assert.equal(get(s, 'u_dev', 'tasks/t6').body.task.can_complete, true);
});

test('완료 처리는 업무 담당자와 프로젝트 책임자만 하고, 만드는 업무는 구현 완료 보고가 있어야 한다', () => {
  let s = mk();
  send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'impl', body: '구현', criteria_version: 1 }, 'a');
  send(s, 'u_jisu1', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'pass', body: '확인', evidence: 'x', criteria_version: 1 }, 'b');
  assert.equal(send(s, 'u_jisu1', 'PATCH', 'tasks/t6', { rev: s.tasks.t6.rev, fields: { status: 'done' } }, 'c').status, 422);
  assert.equal(send(s, 'u_me', 'PATCH', 'tasks/t6', { rev: s.tasks.t6.rev, fields: { status: 'done' } }, 'd').status, 200);
  s = mk(); // 구현 보고 없이 통과만 받은 경우
  const r = send(s, 'u_jisu1', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'pass', body: '확인', evidence: 'x', criteria_version: 1 }, 'b');
  assert.doesNotMatch(r.body.task.next_action, /완료 처리한다$/);
  const d = send(s, 'u_dev', 'PATCH', 'tasks/t6', { rev: s.tasks.t6.rev, fields: { status: 'done' } }, 'c');
  assert.equal(d.status, 422); assert.match(d.body.error, /구현 완료 보고/);
});

test('시스템이 쓴 다음 조치는 저장할 때마다 지금 상태와 맞게 다시 정해진다', () => {
  const s = mk();
  const na = () => s.tasks.t6.next_action;
  send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'impl', body: '구현', criteria_version: 1 }, 'a');
  send(s, 'u_jisu1', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'pass', body: '확인', evidence: 'x', criteria_version: 1 }, 'b');
  send(s, 'u_new', 'POST', 'tasks/t6/records', { kind: 'field', outcome: 'fail', body: '안 됨', evidence: 'x', criteria_version: 1 }, 'c');
  assert.match(na(), /실사용자 검증을 다시 요청한다$/);
  send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'impl', body: '고침', criteria_version: 1 }, 'd'); // 구현을 다시 보고하면 실패는 사라지고 제3자 검증부터 다시
  assert.equal(na(), '제3자 기능 검증을 다시 요청한다');
  const s2 = mk(); // 구현 보고 없이 통과 → 구현 보고
  send(s2, 'u_jisu1', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'pass', body: '확인', evidence: 'x', criteria_version: 1 }, 'a');
  assert.match(s2.tasks.t6.next_action, /^구현 완료를 보고하고/);
  send(s2, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'impl', body: '구현', criteria_version: 1 }, 'b');
  assert.equal(s2.tasks.t6.next_action, '제3자 기능 검증을 다시 요청한다');
  const s3 = mk(); // 사람이 쓴 다음 조치는 그대로
  const before = s3.tasks.t9.next_action;
  send(s3, 'u_dev', 'POST', 'tasks/t9/records', { kind: 'impl', body: '구현', criteria_version: 1 }, 'a');
  assert.equal(s3.tasks.t9.next_action, before);
});

test('코드를 고친 뒤 재검증 필요로 남은 뒤 단계도 다시 요청할 수 있고, 요청받은 사람의 결과는 담당자에게 돌아간다', () => {
  const s = mk();
  send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'impl', body: '구현', criteria_version: 1 }, 'a');
  send(s, 'u_jisu1', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'pass', body: '확인', evidence: 'x', criteria_version: 1 }, 'b');
  send(s, 'u_new', 'POST', 'tasks/t6/records', { kind: 'field', outcome: 'fail', body: '안 됨', evidence: 'x', criteria_version: 1 }, 'c');
  send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'impl', body: '고침', criteria_version: 1 }, 'd');
  send(s, 'u_jisu1', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'pass', body: '확인', evidence: 'x', criteria_version: 1 }, 'e');
  let t = get(s, 'u_dev', 'tasks/t6').body.task;
  assert.equal(t.stages.find((x) => x.key === 'field').state, 'redo'); assert.equal(t.can_complete, true);
  const q = send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'note', body: '다시 봐 주세요', rev: t.rev, handoff: { next_owner_id: 'u_new', next_action: '다시 확인', purpose: 'review', stage: 'field' } }, 'f');
  assert.equal(q.status, 200); assert.equal(q.body.task.stages.find((x) => x.key === 'field').requested_to.id, 'u_new');
  const p = send(s, 'u_new', 'POST', 'tasks/t6/records', { kind: 'field', outcome: 'pass', body: '됨', evidence: 'x', criteria_version: 1 }, 'g');
  assert.equal(p.body.task.next_owner.id, 'u_dev'); assert.match(p.body.task.next_action, /완료 처리한다$/);
});

test('끝난 업무에 메모가 붙어도 완료한 시각과 완성 예상은 달라지지 않는다', () => {
  const s = mk();
  const done = Object.values(s.tasks).find((t) => t.status === 'done');
  const before = get(s, 'u_me', 'projects/' + done.project_id).body;
  const at = done.done_at;
  assert.ok(at);
  const r = core.handle(s, { method: 'POST', path: `tasks/${done.id}/records`, userId: 'u_me', body: { kind: 'note', body: '참고 메모' }, idemKey: 'memo-done', now: Date.parse('2026-12-20T00:00:00Z') });
  assert.equal(r.status, 200);
  assert.equal(s.tasks[done.id].done_at, at);
  const after = get(s, 'u_me', 'projects/' + done.project_id).body;
  const pick = (b) => JSON.stringify(b.milestones.map((m) => m.requirements.map((q) => q.done_at)));
  assert.equal(pick(after), pick(before));
});

test('메모만 남기면 다음 조치와 다음 조치 담당자가 그대로라고 알린다', () => {
  const s = mk();
  const r = send(s, 'u_me', 'POST', 'tasks/t4/records', { kind: 'note', body: '주문개발팀 팀장 수신 확인' }, 'keep-1');
  assert.equal(r.status, 200);
  assert.ok(r.body.saved.summary.includes('다음 조치와 다음 조치 담당자 한서윤(플랫폼기획팀) 님은 그대로입니다.'));
  assert.equal(r.body.task.next_owner.id, 'u_me');
  // 넘기는 저장에는 그 문장이 붙지 않는다.
  const t = r.body.task;
  const h = send(s, 'u_me', 'POST', 'tasks/t4/records', { kind: 'note', body: '검수 요청', rev: t.rev, handoff: { next_owner_id: 'u_jisu1', next_action: '결과를 검수하고 검수 결과를 기록한다', purpose: 'review' } }, 'keep-2');
  assert.equal(h.status, 200);
  assert.ok(!h.body.saved.summary.includes('그대로'));
});

test('완료 조건을 바꾸면 저장 전 안내(다시 쓰일 다음 조치)와 저장 후 반영 내용이 같다', () => {
  const s = mk();
  let t = get(s, 'u_me', 'tasks/t4').body.task;
  assert.equal(t.next_if_criteria_change, null); // 사람이 쓴 다음 조치는 시스템이 다시 쓰지 않는다
  send(s, 'u_me', 'POST', 'tasks/t4/records', { kind: 'note', body: '검수 요청', rev: t.rev, handoff: { next_owner_id: 'u_jisu1', next_action: '결과를 검수하고 검수 결과를 기록한다', purpose: 'review' } }, 'cc-1');
  const p = send(s, 'u_jisu1', 'POST', 'tasks/t4/records', { kind: 'func', outcome: 'pass', body: '수신 확인 두 건을 봤다', evidence: '팀장 회신 2건', criteria_version: 1 }, 'cc-2');
  assert.equal(p.status, 200);
  t = get(s, 'u_me', 'tasks/t4').body.task;
  assert.equal(t.next_action, '제3자 검수 통과를 확인하고 업무를 완료 처리한다');
  assert.equal(t.next_if_criteria_change, '현행 기준으로 제3자 검수를 요청한다');
  const r = send(s, 'u_me', 'PATCH', 'tasks/t4', { rev: t.rev, fields: { done_criteria: ['새 조건'] } }, 'cc-3');
  assert.equal(r.status, 200);
  const ch = r.body.saved.changes;
  assert.equal(ch.find((c) => c.field === 'next_action').to, t.next_if_criteria_change);
  assert.ok(ch.find((c) => c.field === 'criteria_results').to.includes('종전 기준'));
  assert.ok(!ch.some((c) => c.field === 'criteria_impl')); // 검수 업무에는 구현 단계가 없다
  assert.equal(r.body.saved.summary.startsWith('1개 항목이 반영되었습니다.'), true);
  assert.equal(r.body.task.next_action, t.next_if_criteria_change);
});

// ── 명령 도구를 실제로 쓴 구현 AI와 독립 검증 AI가 찾은 것
test('구현 완료 보고는 업무 담당자만 남기고, 화면도 같은 값을 쓴다', () => {
  const s = mk();
  const who = s.tasks.t6.assignee_id, other = who === 'u_jisu1' ? 'u_me' : 'u_jisu1';
  assert.equal(get(s, who, 'tasks/t6').body.task.may_report_impl, true);
  assert.equal(get(s, other, 'tasks/t6').body.task.may_report_impl, false);
  const r = send(s, other, 'POST', 'tasks/t6/records', { kind: 'impl', body: '구현', criteria_version: 1 }, 'a');
  assert.equal(r.status, 422);
  assert.match(r.body.error, /업무 담당자/);
  assert.equal(s.records.filter((x) => x.task_id === 't6' && x.kind === 'impl').length, 0);
});

test('도구가 실행한 시험은 명령과 종료 코드로 남고, 건수는 0으로 끝난 명령의 것만 받는다', () => {
  const s = mk(), who = s.tasks.t6.assignee_id;
  const impl = (proof, key) => send(s, who, 'POST', 'tasks/t6/records', { kind: 'impl', body: '구현', criteria_version: 1, proof }, key);
  assert.equal(impl({ commit: 'abc1234', test_exit: 0 }, 'a').status, 422); // 명령 없이 종료 코드만
  assert.equal(impl({ commit: 'abc1234', test_cmd: 'npm test', test_exit: 1 }, 'b').status, 422); // 0으로 끝나지 않았는데 구현 완료
  assert.equal(impl({ commit: 'abc1234', test_cmd: 'npm test', test_exit: '0' }, 'c').status, 422);
  const r = impl({ commit: 'abc1234', test_cmd: "echo '# pass 999'", test_exit: 0 }, 'd');
  assert.equal(r.status, 200);
  const pr = r.body.task.stages[0].current.proof;
  assert.equal(pr.test_total, undefined); // 읽어 낸 건수가 없으면 건수를 지어내지 않는다
  assert.equal(pr.basis, "명령 ‘echo '# pass 999'’ 종료 코드 0");
  const v = (proof, outcome, key) => send(s, 'u_jisu1', 'POST', 'tasks/t6/records', { kind: 'func', outcome, body: '확인', evidence: '화면 확인', criteria_version: 1, proof }, key);
  assert.equal(v({ commit: 'abc1234', test_cmd: 'npm test', test_exit: 1, test_passed: 3, test_total: 5 }, 'fail', 'e').status, 422);
  const f = v({ commit: 'abc1234', test_cmd: 'npm test', test_exit: 1 }, 'fail', 'f');
  assert.equal(f.status, 200);
  assert.equal(f.body.task.records.find((x) => x.id === f.body.saved.record_id).proof.test_exit, 1);
});

test('검증자가 본 코드 변경 번호가 구현 보고와 다르면 받되, 결과와 기록에 다르다고 보인다', () => {
  const s = mk(), who = s.tasks.t6.assignee_id;
  send(s, who, 'POST', 'tasks/t6/records', { kind: 'impl', body: '구현', criteria_version: 1, proof: { commit: 'aaaaaaa1111' } }, 'a');
  const same = send(s, 'u_jisu1', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'fail', body: '확인', evidence: 'x', criteria_version: 1, proof: { commit: 'aaaaaaa' } }, 'b');
  assert.equal(same.body.saved.commit_mismatch, undefined);
  assert.equal(same.body.task.stages[1].current.against.mismatch, false); // 길이만 다른 같은 번호
  const r = send(s, 'u_jisu1', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'pass', body: '확인', evidence: 'x', criteria_version: 1, proof: { commit: 'bbbbbbb' } }, 'c');
  assert.equal(r.status, 200);
  assert.match(r.body.saved.summary, /코드 변경 번호\(bbbbbbb\)가 구현 보고의 코드 변경 번호\(aaaaaaa111\)와 다릅니다/);
  assert.deepEqual(r.body.saved.commit_mismatch, { impl_commit: 'aaaaaaa1111', commit: 'bbbbbbb' });
  const t = get(s, 'u_me', 'tasks/t6').body.task;
  assert.equal(t.stages[1].current.against.mismatch, true);
  assert.equal(t.records.find((x) => x.id === r.body.saved.record_id).against.impl_commit, 'aaaaaaa1111');
  assert.equal(t.records.find((x) => x.kind === 'impl').against, null);
});

test('검증 결과에는 글로 적은 근거가 있어야 한다(코드 변경 번호나 시험 건수만으로는 받지 않는다)', () => {
  const s = mk();
  const r = send(s, 'ai_codex', 'POST', 'tasks/t3/records', { kind: 'func', outcome: 'pass', body: 'x', criteria_version: 2, proof: { commit: 'abc1234', test_passed: 7, test_total: 7 } }, 'a');
  assert.equal(r.status, 422);
  assert.match(r.body.error, /근거/);
});

test('결정 요청에서 선택지 밖의 추천과 AI 결정권자는 이유를 밝혀 거절한다', () => {
  const s = mk();
  const id = send(s, 'ai_claude', 'POST', 'tasks', { requirement_id: 'r33', title: '추천 확인', goal: 'g', done_criteria: ['c'], next_action: 'n' }, 'a').body.saved.task_id;
  const opt = (l) => ({ label: l, effect: '영향', next_action: '조치', next_owner_id: 'ai_claude' });
  const req = { rev: s.tasks[id].rev, question: '어느 쪽으로 할까요?', reason: '사유', owner_id: 'u_me', options: [opt('가'), opt('나')], recommended: null };
  for (const bad of [2, -1, 1.5, '1']) {
    const r = send(s, 'ai_claude', 'POST', `tasks/${id}/decision-request`, Object.assign({}, req, { recommended: bad }), 'r' + bad);
    assert.equal(r.status, 422);
    assert.match(r.body.error, /1~2번/);
  }
  const ai = send(s, 'ai_claude', 'POST', `tasks/${id}/decision-request`, Object.assign({}, req, { owner_id: 'ai_verifier' }), 'ai');
  assert.match(ai.body.error, /AI여서 결정권자로 지정할 수 없습니다/);
  assert.equal(s.tasks[id].decision, null);
  assert.equal(send(s, 'ai_claude', 'POST', `tasks/${id}/decision-request`, Object.assign({}, req, { recommended: 1 }), 'ok').body.task.decision.recommended, 'b');
});

test('맡았던 사람에게 검증을 요청하면 누구 때문인지 밝혀 거절한다', () => {
  const s = mk(), who = s.tasks.t6.assignee_id;
  const r = send(s, 'u_me', 'POST', 'tasks/t6/records', { kind: 'note', body: '요청', rev: s.tasks.t6.rev, handoff: { next_owner_id: who, next_action: '검증한다', purpose: 'review' } }, 'a');
  assert.equal(r.status, 422);
  assert.ok(r.body.error.includes(`${s.users[who].name}(${s.users[who].team}) 님은 이 업무를 맡았던 사람이어서`));
});

test('업무를 등록할 수 있는 요구사항인지 저장 없이 미리 확인할 수 있다', () => {
  const s = mk(), before = JSON.stringify(s);
  assert.equal(get(s, 'ai_claude', 'requirements/r33').body.requirement.id, 'r33');
  assert.equal(get(s, 'ai_claude', 'requirements/nope').status, 404);
  assert.equal(get(s, 'u_new', 'requirements/r33').status, get(s, 'u_new', 'requirements/nope').status); // 구성원이 아니면 없는 것과 같다
  const later = s.projects.find((p) => p.later.length && p.members.includes('u_me')).later[0].id;
  const lv = get(s, 'u_me', 'requirements/' + later); // 읽을 수는 있고, 등록할 수 없는 까닭을 함께 알린다
  assert.equal(lv.status, 200); assert.equal(lv.body.can_add_task, false);
  assert.equal(send(s, 'u_me', 'POST', 'tasks', { requirement_id: later, title: 't', goal: 'g', done_criteria: ['c'], next_action: 'n' }, 'k').body.error, lv.body.add_task_refusal);
  assert.equal(get(s, 'ai_claude', 'requirements/r33').body.add_task_refusal, null);
  assert.equal(JSON.stringify(Object.assign(JSON.parse(JSON.stringify(s)), { idem: {} })), JSON.stringify(Object.assign(JSON.parse(before), { idem: {} })));
});

test('변경 목록은 요구사항별로 묶이고, 볼 수 없는 업무의 변경은 묶음에도 흔적이 없다', () => {
  const s = mk();
  const h = get(s, 'u_me', 'home').body.since;
  assert.equal(h.req_total, h.requirements.length);
  assert.equal(h.requirements.reduce((n, g) => n + g.count, 0), h.total);
  assert.ok(h.requirements.every((g) => g.count === g.changes.length && g.headline));
  assert.equal(new Set(h.requirements.map((g) => g.requirement.id)).size, h.req_total);
  // 나에게 온 것이 그 요구사항의 대표 변경이 된다
  assert.equal(h.requirements.find((g) => g.requirement.id === s.tasks.t4.requirement_id).headline, '나에게 인계');
  // t11은 한서윤이 볼 수 없는 업무다: 그 변경만 있는 요구사항은 묶음에 없고, 다른 묶음에도 섞이지 않는다
  assert.ok(!JSON.stringify(h).includes(s.tasks.t11.title));
  assert.ok(h.requirements.every((g) => g.changes.every((c) => c.task_id !== 't11')));
  const mine = get(s, 'u_jisu2', 'home').body.since;
  assert.ok(mine.requirements.some((g) => g.changes.some((c) => c.task_id === 't11')));
  // 가장 눈여겨볼 변경: 실패가 통과·등록보다 앞선다
  const s2 = mk(), who = s2.tasks.t6.assignee_id;
  send(s2, who, 'POST', 'tasks/t6/records', { kind: 'impl', body: '구현', criteria_version: 1 }, 'a');
  send(s2, 'u_jisu1', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'fail', body: '안 됨', evidence: 'x', criteria_version: 1 }, 'b');
  send(s2, who, 'POST', 'tasks/t6/records', { kind: 'note', body: '메모' }, 'c');
  const viewer = ['u_me', 'u_new', 'u_jisu2'].find((u) => u !== who && get(s2, u, 'tasks/t6').status === 200);
  const g = get(s2, viewer, 'home').body.since.requirements.find((x) => x.requirement.id === s2.tasks.t6.requirement_id);
  assert.equal(g.headline, '제3자 기능 검증 실패');
  // 확인 처리하면 묶음도 비워진다
  assert.equal(send(s, 'u_me', 'POST', 'home/seen', { until: h.until }, 'k').body.since.req_total, 0);
});

test('커밋되지 않은 변경을 넘기고 남긴 근거는 그 사실이 근거와 대조에 보인다', () => {
  const s = mk(), who = s.tasks.t6.assignee_id;
  send(s, who, 'POST', 'tasks/t6/records', { kind: 'impl', body: '구현', criteria_version: 1, proof: { commit: 'aaaaaaa' } }, 'a');
  assert.equal(send(s, 'u_jisu1', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'pass', body: '확인', evidence: 'x', criteria_version: 1, proof: { commit: 'aaaaaaa', dirty: 'yes' } }, 'b').status, 422);
  const r = send(s, 'u_jisu1', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'pass', body: '확인', evidence: 'x', criteria_version: 1, proof: { commit: 'aaaaaaa', dirty: true } }, 'c');
  assert.equal(r.status, 200);
  const cur = r.body.task.stages[1].current;
  assert.equal(cur.proof.dirty, true);
  assert.equal(cur.against.mismatch, false);
  assert.equal(cur.against.dirty, true);
});

test('번호가 다른 통과로 완료하면 막지 않되, 결과와 기록에 그 사실을 남긴다', () => {
  const s = mk(), who = s.tasks.t6.assignee_id;
  send(s, who, 'POST', 'tasks/t6/records', { kind: 'impl', body: '구현', criteria_version: 1, proof: { commit: 'aaaaaaa' } }, 'a');
  send(s, 'u_jisu1', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'pass', body: '확인', evidence: 'x', criteria_version: 1, proof: { commit: 'bbbbbbb' } }, 'b');
  const t = get(s, who, 'tasks/t6').body.task;
  const d = send(s, who, 'PATCH', 'tasks/t6', { rev: t.rev, fields: { status: 'done' } }, 'c');
  assert.equal(d.status, 200);
  assert.match(d.body.saved.notice, /구현 보고\(aaaaaaa\)와 다른 코드 변경 번호\(bbbbbbb\)/);
  assert.match(d.body.task.records[0].body, /다른 코드 변경 번호\(bbbbbbb\)/);
});

test('구현이 다시 보고되어 효력을 잃은 결과는 완료 조건이 바뀐 뒤에도 통과였던 것으로 읽히지 않는다', () => {
  const s = mk(), who = s.tasks.t6.assignee_id;
  const impl = (c, k) => send(s, who, 'POST', 'tasks/t6/records', { kind: 'impl', body: '구현', criteria_version: 1, proof: { commit: c } }, k);
  const i1 = impl('aaaaaaa', 'a');
  const v = send(s, 'u_jisu1', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'pass', body: '확인', evidence: 'x', criteria_version: 1, seen_impl: i1.body.saved.record_id }, 'b');
  assert.equal(v.status, 200);
  impl('bbbbbbb', 'c');
  let t = get(s, who, 'tasks/t6').body.task;
  assert.equal(t.records.find((r) => r.id === v.body.saved.record_id).void, true);
  const p = send(s, who, 'PATCH', 'tasks/t6', { rev: t.rev, fields: { done_criteria: ['새 조건'], status: 'doing' } }, 'd');
  assert.equal(p.status, 200);
  t = get(s, who, 'tasks/t6').body.task;
  assert.equal(t.records.find((r) => r.id === v.body.saved.record_id).void, true); // 종전 기준이 되어도 효력 없음은 남는다
  assert.equal(t.stages[1].state, 'none');
  assert.equal(t.stages[1].previous.was_void, true);
});

test('검증자가 업무를 맡아 효력을 잃은 통과도 완료 조건이 바뀐 뒤 통과였던 것으로 읽히지 않는다', () => {
  const s = mk(), who = s.tasks.t6.assignee_id;
  const i1 = send(s, who, 'POST', 'tasks/t6/records', { kind: 'impl', body: '구현', criteria_version: 1, proof: { commit: 'aaaaaaa' } }, 'a');
  const v = send(s, 'u_jisu1', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'pass', body: '확인', evidence: 'x', criteria_version: 1, seen_impl: i1.body.saved.record_id }, 'b');
  assert.equal(v.status, 200);
  const h = send(s, who, 'POST', 'tasks/t6/records', { kind: 'note', body: '넘긴다', rev: s.tasks.t6.rev, handoff: { next_owner_id: 'u_jisu1', next_action: '이어서 한다', purpose: 'work' } }, 'c');
  assert.equal(h.status, 200);
  let t = get(s, 'u_jisu1', 'tasks/t6').body.task;
  assert.equal(t.stages[1].state, 'redo');
  const p = send(s, 'u_jisu1', 'PATCH', 'tasks/t6', { rev: t.rev, fields: { done_criteria: ['새 조건'] } }, 'd');
  assert.equal(p.status, 200);
  t = get(s, 'u_jisu1', 'tasks/t6').body.task;
  assert.equal(t.stages[1].previous.was_void, true);
  assert.equal(t.records.find((r) => r.id === v.body.saved.record_id).void, true);
});

test('같은 구현에 남은 실패를 다른 사람의 통과로 덮으면 통과 옆과 완료 결과에 그 사실이 보인다', () => {
  const s = mk(), who = s.tasks.t6.assignee_id;
  const i1 = send(s, who, 'POST', 'tasks/t6/records', { kind: 'impl', body: '구현', criteria_version: 1, proof: { commit: 'aaaaaaa' } }, 'a').body.saved.record_id;
  assert.equal(send(s, 'u_jisu1', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'fail', body: '안 됨', evidence: 'x', criteria_version: 1, seen_impl: i1 }, 'b').status, 200);
  assert.equal(send(s, 'ai_codex', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'pass', body: '됨', evidence: 'x', criteria_version: 1, seen_impl: i1 }, 'c').status, 200);
  let t = get(s, who, 'tasks/t6').body.task;
  assert.equal(t.stages[1].state, 'pass');
  assert.equal(t.stages[1].current.over_fail.by.id, 'u_jisu1');
  const d = send(s, who, 'PATCH', 'tasks/t6', { rev: t.rev, fields: { status: 'done' } }, 'd');
  assert.equal(d.status, 200);
  assert.match(d.body.saved.notice, /실패 결과가 있는 채로 완료 처리되었습니다/);
  // 구현을 다시 보고하고 받은 통과에는 붙지 않는다
  const s2 = mk();
  const j1 = send(s2, who, 'POST', 'tasks/t6/records', { kind: 'impl', body: '구현', criteria_version: 1 }, 'a').body.saved.record_id;
  send(s2, 'u_jisu1', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'fail', body: '안 됨', evidence: 'x', criteria_version: 1, seen_impl: j1 }, 'b');
  const j2 = send(s2, who, 'POST', 'tasks/t6/records', { kind: 'impl', body: '고침', criteria_version: 1 }, 'c').body.saved.record_id;
  assert.equal(send(s2, 'ai_codex', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'pass', body: '됨', evidence: 'x', criteria_version: 1, seen_impl: j2 }, 'd').status, 200);
  assert.equal(get(s2, who, 'tasks/t6').body.task.stages[1].current.over_fail, null);
});

test('변경 요약의 대표 줄은 뒤에 온 변경으로 사실이 아니게 된 결과를 내세우지 않는다', () => {
  const s = mk(), who = s.tasks.t6.assignee_id;
  const i1 = send(s, who, 'POST', 'tasks/t6/records', { kind: 'impl', body: '구현', criteria_version: 1 }, 'a').body.saved.record_id;
  send(s, 'u_jisu1', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'pass', body: '됨', evidence: 'x', criteria_version: 1, seen_impl: i1 }, 'b');
  const rid = s.tasks.t6.requirement_id;
  const head = () => get(s, 'u_me', 'home').body.since.requirements.find((g) => g.requirement.id === rid);
  assert.match(head().headline, /통과/);
  const t = get(s, who, 'tasks/t6').body.task;
  assert.equal(send(s, who, 'PATCH', 'tasks/t6', { rev: t.rev, fields: { done_criteria: ['새 조건'] } }, 'c').status, 200);
  assert.doesNotMatch(head().headline, /통과/);
});

test('변경 요약의 갈래는 지금 상태를 따른다: 끝난 결정 요청은 나에게 온 것이 아니고, 풀린 막힘은 이상이 아니다', () => {
  const s = mk();
  const t5 = s.tasks.t5, rid = t5.requirement_id;
  const grp = (u) => get(s, u, 'home').body.since.requirements.find((g) => g.requirement.id === rid);
  assert.equal(t5.decision.owner_id, 'u_me');
  send(s, 'ai_claude', 'POST', 'tasks/t5/records', { kind: 'note', body: '메모', rev: t5.rev }, 'a');
  const d = get(s, 'u_me', 'tasks/t5').body.task;
  assert.equal(grp('u_dev').level, 'issue'); // 결정 전: 막힘
  const r = send(s, 'u_me', 'POST', 'tasks/t5/decision', { option: 'a', rev: d.rev }, 'b');
  assert.equal(r.status, 200);
  const g = grp('u_dev');
  assert.notEqual(g.level, 'issue'); assert.doesNotMatch(g.headline, /막힘|결정 요청/);
});

test('변경 요약: 실패 뒤 상태만 바꿔도 이상으로 남고, 내가 처리한 요청은 대표 줄에 남지 않는다', () => {
  const s = mk(), who = s.tasks.t6.assignee_id, rid = s.tasks.t6.requirement_id;
  const grp = (u) => get(s, u, 'home').body.since.requirements.find((g) => g.requirement.id === rid);
  const i1 = send(s, who, 'POST', 'tasks/t6/records', { kind: 'impl', body: '구현', criteria_version: 1 }, 'a').body.saved.record_id;
  send(s, 'u_jisu1', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'fail', body: '안 됨', evidence: 'x', criteria_version: 1, seen_impl: i1 }, 'b');
  assert.equal(grp('u_me').level, 'issue');
  const t = get(s, who, 'tasks/t6').body.task;
  assert.equal(send(s, who, 'PATCH', 'tasks/t6', { rev: t.rev, fields: { status: 'hold', blocked_reason: '잠시 멈춤' } }, 'c').status, 200);
  const g = grp('u_me');
  assert.equal(g.level, 'issue');
  assert.match(g.headline, /실패/);
  // 실패를 남긴 본인이 통과로 고치면, 본인 눈에 그 요구사항은 이상이 아니다
  const i2 = send(s, who, 'POST', 'tasks/t6/records', { kind: 'impl', body: '고침', criteria_version: 1 }, 'd').body.saved.record_id;
  assert.equal(send(s, 'u_jisu1', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'pass', body: '됨', evidence: 'x', criteria_version: 1, seen_impl: i2 }, 'e').status, 200);
  const mine = grp('u_jisu1');
  assert.notEqual(mine.level, 'issue');
  assert.doesNotMatch(mine.headline, /실패|재검증/);
});

/* ───────────── 요구사항 추가·변경·취소·복원 ───────────── */
const reqOf = (s, u, rid) => get(s, u, 'requirements/' + rid).body.requirement;
const stageOf = (s, tid, key) => get(s, 'u_me', 'tasks/' + tid).body.task.stages.find((x) => x.key === key);

test('Thread 만들기(p0)에 요구사항 추가·변경·취소 요구사항이 사실대로 들어 있다', () => {
  const s = mk();
  const p = get(s, 'u_me', 'projects/p0').body;
  assert.equal(p.progress.total, 13);
  assert.deepEqual(p.progress.milestones.map((m) => m.total), [4, 3, 5, 1]);
  const r = p.milestones[1].requirements.find((x) => x.id === 'r45');
  assert.equal(r.title, '요구사항을 추가·변경·취소하고 그 이력을 남긴다');
  assert.equal(r.status, 'doing');
  // 규칙만 있고 화면이 없으므로 구현 완료 보고도 제3자 검증도 없다.
  assert.deepEqual(r.stages.map((x) => x.state), ['none', 'none', 'none', 'none']);
  assert.match(r.tasks[0].current_state, /화면은 아직 없다/);
});

test('사람 구성원이 중간 목표나 후순위에 요구사항을 추가한다', () => {
  const s = mk();
  const before = get(s, 'u_me', 'projects/p1').body.progress;
  const a = send(s, 'u_me', 'POST', 'projects/p1/requirements', { milestone_id: 'm2', title: '  배포 기록을\n내려받는다 ', note: '감사 대응' }, 'ra1');
  assert.equal(a.status, 200);
  assert.equal(a.body.requirement.title, '배포 기록을 내려받는다');
  assert.equal(a.body.requirement.rev, 1);
  assert.equal(a.body.requirement.status, 'todo');
  assert.equal(a.body.milestone.id, 'm2');
  assert.equal(a.body.can_add_task, true);
  const p = get(s, 'u_me', 'projects/p1').body;
  assert.equal(p.progress.total, before.total + 1);
  assert.equal(p.progress.done, before.done);
  assert.ok(p.milestones.find((m) => m.id === 'm2').requirements.some((r) => r.id === a.body.saved.requirement_id && r.note === '감사 대응'));
  // 추가한 요구사항에 바로 업무를 등록할 수 있다.
  assert.equal(send(s, 'u_me', 'POST', 'tasks', { requirement_id: a.body.saved.requirement_id, title: 't', goal: 'g', done_criteria: ['c'], next_action: 'n' }, 'ra1t').status, 200);
  const b = send(s, 'u_me', 'POST', 'projects/p1/requirements', { later: true, title: '배포 기록을 1년 뒤 지운다' }, 'ra2');
  assert.equal(b.status, 200);
  assert.equal(b.body.milestone, null);
  assert.equal(b.body.requirement.later, true);
  assert.equal(b.body.requirement.status, 'hold');
  assert.equal(b.body.can_add_task, false);
  const p2 = get(s, 'u_me', 'projects/p1').body;
  assert.equal(p2.progress.total, before.total + 1); // 후순위는 진척에 세지 않는다
  assert.equal(p2.progress.later_count, before.later_count + 1);
});

test('요구사항 추가는 위치와 제목을 사실대로 받아야 한다', () => {
  const s = mk();
  const post = (body, k) => send(s, 'u_me', 'POST', 'projects/p1/requirements', body, k);
  assert.equal(post({ title: '위치 없음' }, 'a').status, 422);
  assert.equal(post({ milestone_id: 'm1', later: true, title: '둘 다' }, 'b').status, 422);
  assert.equal(post({ milestone_id: 'm21', title: '다른 프로젝트의 중간 목표' }, 'c').status, 422);
  assert.equal(post({ milestone_id: 'm1', title: ' ' }, 'd').status, 422);
  assert.equal(post({ milestone_id: 'm1', title: 'x'.repeat(201) }, 'e').status, 422);
  assert.equal(post({ milestone_id: 'm1', title: '배포 전에 자동 시험과 설정 검사를 거친다' }, 'f').status, 409);
  assert.equal(core.handle(s, { method: 'POST', path: 'projects/p1/requirements', userId: 'u_me', body: { milestone_id: 'm1', title: '키 없음' } }).status, 400);
  assert.equal(get(s, 'u_me', 'projects/p1').body.progress.total, 7);
});

test('AI는 요구사항을 추가·변경·취소·복원할 수 없다', () => {
  const s = mk();
  const snap = JSON.stringify(s.projects);
  const tries = [
    send(s, 'ai_claude', 'POST', 'projects/p1/requirements', { milestone_id: 'm1', title: 'AI가 넣은 요구사항' }, 'k1'),
    send(s, 'ai_claude', 'PATCH', 'requirements/r3', { rev: 1, fields: { title: 'AI가 바꾼 제목' }, reason: 'x', reverify: false }, 'k2'),
    send(s, 'ai_claude', 'POST', 'requirements/r3/cancel', { rev: 1, reason: 'x' }, 'k3'),
    send(s, 'ai_claude', 'POST', 'requirements/r3/restore', { rev: 1 }, 'k4'),
  ];
  tries.forEach((r) => { assert.equal(r.status, 403); assert.match(r.body.error, /AI는 요구사항을/); assert.match(r.body.error, /사람/); });
  assert.equal(JSON.stringify(s.projects), snap);
  assert.equal(get(s, 'ai_claude', 'projects/p1').body.may_change_requirements, false);
  assert.equal(get(s, 'u_me', 'projects/p1').body.may_change_requirements, true);
  assert.equal(get(s, 'ai_claude', 'requirements/r3').body.may_change, false);
});

test('볼 수 없는 프로젝트의 요구사항 요청은 없는 것과 똑같이 응답한다', () => {
  const s = mk();
  // u_dev는 p3(AI 기록 도구)의 구성원이 아니다. 사람이든 AI든, 있는 id든 없는 id든 응답이 같다.
  const pair = (u, method, a, b, body) => [send(s, u, method, a, body, 'x' + a + u), send(s, u, method, b, body, 'x' + b + u)];
  [
    pair('u_dev', 'POST', 'projects/p3/requirements', 'projects/nope/requirements', { milestone_id: 'm31', title: 'x' }),
    pair('u_dev', 'PATCH', 'requirements/r31', 'requirements/nope', { rev: 1, fields: { title: 'x' }, reason: 'x', reverify: false }),
    pair('u_dev', 'POST', 'requirements/r31/cancel', 'requirements/nope/cancel', { rev: 1, reason: 'x' }),
    pair('u_dev', 'POST', 'requirements/r31/restore', 'requirements/nope/restore', { rev: 1 }),
    pair('ai_codex', 'POST', 'requirements/r31/cancel', 'requirements/nope/cancel', { rev: 1, reason: 'x' }),
  ].forEach(([seen, missing]) => { assert.equal(seen.status, 404); assert.deepEqual(seen.body, missing.body); });
  assert.deepEqual(get(s, 'u_dev', 'requirements/r31').body, get(s, 'u_dev', 'requirements/nope').body);
  assert.equal(reqOf(s, 'u_me', 'r31').rev, 1);
});

test('제목이나 메모를 바꿀 때 재검증 여부를 정하지 않으면 저장하지 않는다', () => {
  const s = mk();
  const snap = JSON.stringify([s.projects, s.tasks, s.records]);
  const patch = (body, k) => send(s, 'u_me', 'PATCH', 'requirements/r3', body, k);
  const a = patch({ rev: 1, fields: { title: '개발팀이 배포를 직접 되돌린다' }, reason: '문장 정리' }, 'a');
  assert.equal(a.status, 422);
  assert.match(a.body.error, /재검증 여부를 정해 주세요/);
  assert.equal(patch({ rev: 1, fields: { note: '메모' }, reason: '메모 추가' }, 'b').status, 422);
  assert.equal(patch({ rev: 1, fields: { title: '새 제목' }, reason: 'x', reverify: 'yes' }, 'c').status, 422);
  // 사유도 꼭 있어야 한다.
  const d = patch({ rev: 1, fields: { title: '새 제목' }, reverify: false }, 'd');
  assert.equal(d.status, 422);
  assert.match(d.body.error, /변경 사유/);
  assert.equal(patch({ rev: 1, fields: { title: '새 제목' }, reason: '   ', reverify: true }, 'e').status, 422);
  // 내용이 바뀌지 않았는데 재검증을 요구할 수는 없다.
  assert.equal(patch({ rev: 1, fields: { milestone_id: 'm1' }, reason: '순서 조정', reverify: true }, 'f').status, 422);
  assert.equal(JSON.stringify([s.projects, s.tasks, s.records]), snap);
});

test('표현만 다듬은 변경(reverify: false)은 검증 결과를 건드리지 않는다', () => {
  const s = mk();
  const tasks = JSON.stringify(s.tasks), records = s.records.length;
  const r = send(s, 'u_me', 'PATCH', 'requirements/r3', { rev: 1, fields: { title: '개발팀이 운영팀 요청 없이 배포를 직접 되돌린다' }, reason: '문장만 다듬음', reverify: false }, 'k');
  assert.equal(r.status, 200);
  assert.equal(r.body.requirement.title, '개발팀이 운영팀 요청 없이 배포를 직접 되돌린다');
  assert.equal(r.body.requirement.rev, 2);
  assert.equal(r.body.saved.reverify, false);
  assert.equal(r.body.saved.reverified_tasks, 0);
  assert.equal(JSON.stringify(s.tasks), tasks);
  assert.equal(s.records.length, records);
  assert.equal(get(s, 'u_me', 'tasks/t3').body.task.requirement.title, '개발팀이 운영팀 요청 없이 배포를 직접 되돌린다');
});

test('내용이 달라진 변경(reverify: true)은 검증할 것이 있던 업무를 새 기준으로 돌린다', () => {
  const s = mk();
  assert.equal(stageOf(s, 't3', 'impl').state, 'pass');
  assert.equal(stageOf(s, 't3', 'func').state, 'fail');
  const rev3 = s.tasks.t3.rev, t4 = JSON.stringify(s.tasks.t4), rec4 = s.records.filter((x) => x.task_id === 't4').length;
  const r = send(s, 'u_me', 'PATCH', 'requirements/r3', { rev: 1, fields: { title: '개발팀이 배포를 직접 되돌리고 그 사유를 남긴다' }, reason: '감사에서 되돌린 사유 기록을 요구함', reverify: true }, 'k');
  assert.equal(r.status, 200);
  assert.equal(r.body.saved.reverify, true);
  assert.equal(r.body.saved.reverified_tasks, 1); // t3만. t4는 구현 보고도 검증도 요청도 없어 효력을 잃을 것이 없다
  assert.equal(r.body.saved.reopened_tasks, 0);
  assert.match(r.body.saved.summary, /재검증이 필요합니다/);
  const t3 = get(s, 'u_me', 'tasks/t3').body.task;
  assert.equal(t3.criteria_version, 3);
  assert.equal(t3.criteria_log.length, 3);
  assert.deepEqual(t3.criteria_log[2].items, t3.done_criteria); // 업무의 완료 조건 글은 그대로다
  // 지금까지의 결과는 지워지지 않고 종전 기준으로 남는다.
  const impl = t3.stages.find((x) => x.key === 'impl'), func = t3.stages.find((x) => x.key === 'func');
  assert.equal(impl.state, 'none'); assert.equal(impl.previous.version, 2);
  assert.equal(func.state, 'none'); assert.equal(func.previous.version, 2); assert.equal(func.previous.outcome, 'fail');
  assert.ok(t3.records.filter((x) => ['impl', 'func'].includes(x.kind)).every((x) => !x.is_current_criteria));
  assert.match(t3.records[0].body, /상위 요구사항이 바뀌었습니다[\s\S]*감사에서 되돌린 사유 기록을 요구함[\s\S]*종전 기준으로 남습니다/);
  assert.equal(t3.next_action, '시간 제한을 서버에서 다시 검사하도록 고치고 Codex에게 재검증을 요청한다'); // 사람이 쓴 다음 조치는 고치지 않는다
  assert.equal(t3.rev, rev3 + 1); // 업무를 열어 둔 사람의 저장이 바뀐 요구사항을 모른 채 덮어쓰지 못한다
  assert.equal(send(s, 'ai_claude', 'PATCH', 'tasks/t3', { rev: rev3, fields: { current_state: '낡은 화면에서 저장' } }, 'stale').status, 409);
  assert.equal(JSON.stringify(s.tasks.t4), t4); // 건드리지 않는다
  assert.equal(s.records.filter((x) => x.task_id === 't4').length, rec4);
  // 종전 기준을 보고 남기는 검증 결과는 받지 않는다(업무의 완료 조건이 바뀔 때와 같다).
  assert.equal(send(s, 'ai_codex', 'POST', 'tasks/t3/records', { kind: 'func', outcome: 'pass', body: '통과', evidence: '시험', criteria_version: 2 }, 'old').status, 409);
});

test('내용이 달라지면 완료된 업무는 완료가 풀려 담당자에게 돌아가고 진척에서 빠진다', () => {
  const s = mk();
  const before = get(s, 'u_me', 'projects/p1').body.progress.done;
  const r = send(s, 'u_me', 'PATCH', 'requirements/r1', { rev: 1, fields: { title: '배포 전에 자동 시험·설정 검사·보안 검사를 거친다' }, reason: '보안 검사 추가', reverify: true }, 'k');
  assert.equal(r.status, 200);
  assert.equal(r.body.saved.reopened_tasks, 1);
  assert.ok(r.body.saved.changes.some((c) => c.field === 'reopened'));
  const t = get(s, 'u_me', 'tasks/t1').body.task;
  assert.equal(t.status, 'doing');
  assert.equal(t.next_owner.id, 'ai_claude');
  assert.equal(t.next_action, '바뀐 상위 요구사항을 반영해 구현 완료를 보고하고 제3자 기능 검증을 요청한다');
  assert.deepEqual(t.stages.map((x) => x.state), ['none', 'none', 'none', 'none']);
  assert.deepEqual(t.stages.map((x) => x.previous.outcome), ['pass', 'pass', 'pass', 'pass']);
  assert.equal(s.tasks.t1.done_at, null);
  assert.equal(get(s, 'u_me', 'projects/p1').body.progress.done, before - 1);
  assert.ok(get(s, 'ai_claude', 'home').body.handoffs.some((x) => x.id === 't1'));
  // 다시 구현을 보고하고 검증을 받아야 완료할 수 있다.
  assert.equal(send(s, 'ai_claude', 'PATCH', 'tasks/t1', { rev: t.rev, fields: { status: 'done' } }, 'done').status, 422);
});

test('중간 목표를 옮기거나 후순위로 돌려도 검증 결과는 그대로다', () => {
  const s = mk();
  const tasks = JSON.stringify(s.tasks), records = s.records.length;
  const total = get(s, 'u_me', 'projects/p1').body.progress.total;
  const a = send(s, 'u_me', 'PATCH', 'requirements/r3', { rev: 1, fields: { milestone_id: 'm3' }, reason: '시범 운영과 함께 진행' }, 'a');
  assert.equal(a.status, 200);
  assert.equal(a.body.milestone.id, 'm3');
  assert.equal(a.body.saved.reverify, null);
  assert.equal(a.body.requirement.last_change.kind, 'move');
  const b = send(s, 'u_me', 'PATCH', 'requirements/r3', { rev: 2, fields: { later: true }, reason: '이번 분기에서 제외' }, 'b');
  assert.equal(b.status, 200);
  assert.equal(b.body.milestone, null);
  assert.equal(get(s, 'u_me', 'projects/p1').body.progress.total, total - 1);
  assert.ok(get(s, 'u_me', 'projects/p1').body.later.some((r) => r.id === 'r3' && r.tasks.length === 2));
  // 후순위에서 올릴 때는 어느 중간 목표인지 정해야 한다.
  assert.equal(send(s, 'u_me', 'PATCH', 'requirements/r3', { rev: 3, fields: { later: false }, reason: '다시 진행' }, 'c').status, 422);
  assert.equal(send(s, 'u_me', 'PATCH', 'requirements/r3', { rev: 3, fields: { milestone_id: 'm2', later: true }, reason: 'x' }, 'c2').status, 422);
  const d = send(s, 'u_me', 'PATCH', 'requirements/r3', { rev: 3, fields: { later: false, milestone_id: 'm2' }, reason: '다시 진행' }, 'd');
  assert.equal(d.status, 200);
  assert.equal(get(s, 'u_me', 'projects/p1').body.progress.total, total);
  assert.equal(JSON.stringify(s.tasks), tasks);
  assert.equal(s.records.length, records);
  // 후순위 요구사항을 현재 범위로 올리면 업무가 없는 동안 시작 전으로 보인다.
  const up = send(s, 'u_me', 'PATCH', 'requirements/r8', { rev: 1, fields: { milestone_id: 'm3' }, reason: '시범 결과가 나옴' }, 'e');
  assert.equal(up.body.requirement.status, 'todo');
  assert.equal(up.body.can_add_task, true);
});

test('요구사항 변경이 겹치면 나중 것을 받지 않고 최신 내용을 돌려준다', () => {
  const s = mk();
  assert.equal(send(s, 'u_me', 'PATCH', 'requirements/r3', { rev: 1, fields: { note: '보안 검토 반영' }, reason: '메모', reverify: false }, 'a').status, 200);
  const stale = send(s, 'u_dev', 'PATCH', 'requirements/r3', { rev: 1, fields: { title: '늦게 온 변경' }, reason: 'x', reverify: false }, 'b');
  assert.equal(stale.status, 409);
  assert.equal(stale.body.requirement.rev, 2);
  assert.equal(stale.body.requirement.note, '보안 검토 반영');
  assert.equal(send(s, 'u_dev', 'POST', 'requirements/r3/cancel', { rev: 1, reason: 'x' }, 'c').status, 409);
  assert.equal(send(s, 'u_dev', 'POST', 'requirements/r3/cancel', { reason: 'x' }, 'c2').status, 409);
  assert.equal(send(s, 'u_dev', 'POST', 'requirements/r3/restore', { rev: 2 }, 'd').status, 409); // 취소된 적이 없다
  assert.equal(send(s, 'u_dev', 'POST', 'requirements/r3/cancel', { rev: 2, reason: '범위 축소' }, 'e').status, 200);
  assert.equal(send(s, 'u_me', 'POST', 'requirements/r3/cancel', { rev: 3, reason: '또 취소' }, 'f').status, 409); // 이미 취소됨
  assert.equal(send(s, 'u_me', 'POST', 'requirements/r3/restore', { rev: 2 }, 'g').status, 409);
  assert.equal(reqOf(s, 'u_me', 'r3').title, '개발팀이 운영팀에 요청하지 않고 배포를 직접 되돌린다');
});

test('요구사항 저장을 같은 키로 다시 보내면 한 번만 반영된다', () => {
  const s = mk();
  const body = { milestone_id: 'm1', title: '배포 전 점검표를 남긴다' };
  const a = send(s, 'u_me', 'POST', 'projects/p1/requirements', body, 'k1');
  const b = send(s, 'u_me', 'POST', 'projects/p1/requirements', body, 'k1');
  assert.equal(b.status, 200); assert.equal(b.body.replayed, true);
  assert.equal(b.body.saved.requirement_id, a.body.saved.requirement_id);
  assert.equal(get(s, 'u_me', 'projects/p1').body.progress.total, 8);
  assert.equal(send(s, 'u_me', 'POST', 'projects/p1/requirements', { milestone_id: 'm1', title: '다른 내용' }, 'k1').status, 422);
  const edit = { rev: 1, fields: { title: '되돌리기를 개발팀이 직접 한다' }, reason: '범위 변경', reverify: true };
  const e1 = send(s, 'u_me', 'PATCH', 'requirements/r3', edit, 'k2');
  const e2 = send(s, 'u_me', 'PATCH', 'requirements/r3', edit, 'k2'); // rev가 이미 올라갔어도 처음 결과를 돌려준다
  assert.equal(e2.status, 200); assert.equal(e2.body.replayed, true);
  assert.deepEqual(e2.body.saved, e1.body.saved);
  assert.equal(e2.body.changed_since, false);
  assert.equal(s.tasks.t3.criteria_version, 3); // 두 번 올라가지 않는다
  assert.equal(reqOf(s, 'u_me', 'r3').history.length, 1);
  const c1 = send(s, 'u_me', 'POST', 'requirements/r3/cancel', { rev: 2, reason: '보류' }, 'k3');
  const c2 = send(s, 'u_me', 'POST', 'requirements/r3/cancel', { rev: 2, reason: '보류' }, 'k3');
  assert.equal(c1.status, 200); assert.equal(c2.body.replayed, true);
  assert.equal(c2.body.requirement.rev, 3);
  assert.equal(get(s, 'u_me', 'saves/k3').body.applied, true);
  assert.equal(send(s, 'u_me', 'POST', 'requirements/r3/cancel', { rev: 2, reason: '보류' }).status, 400);
});

test('취소한 요구사항은 진척·완성 예상·처리할 업무에서 빠지고 따로 보인다', () => {
  const s = mk();
  const p0 = get(s, 'u_me', 'projects/p1').body, h0 = get(s, 'u_me', 'home').body;
  assert.ok(h0.decisions.some((t) => t.id === 't5')); // r4의 결정 대기
  assert.ok(h0.handoffs.some((t) => t.id === 't4')); // r3의 인계받은 업무
  const hp0 = h0.projects.find((x) => x.id === 'p1');
  const tasks = JSON.stringify(s.tasks), records = JSON.stringify(s.records);
  const c = send(s, 'u_me', 'POST', 'requirements/r4/cancel', { rev: 1, reason: '금지 시간 기준을 전사에서 따로 정하기로 함' }, 'c4');
  assert.equal(c.status, 200);
  assert.match(c.body.saved.summary, /끝나지 않은 업무 1건은 처리할 업무에서 빠집니다/);
  assert.equal(c.body.requirement.cancelled.reason, '금지 시간 기준을 전사에서 따로 정하기로 함');
  assert.equal(c.body.requirement.cancelled.by.id, 'u_me');
  assert.equal(send(s, 'u_me', 'POST', 'requirements/r3/cancel', { rev: 1, reason: '범위 축소' }, 'c3').status, 200);
  assert.equal(send(s, 'u_me', 'POST', 'requirements/r3/cancel', { rev: 1 }, 'c3x').status, 409);
  // 아무것도 지워지지 않는다.
  assert.equal(JSON.stringify(s.tasks), tasks); assert.equal(JSON.stringify(s.records), records);
  const p = get(s, 'u_me', 'projects/p1').body, h = get(s, 'u_me', 'home').body;
  assert.equal(p.progress.total, p0.progress.total - 2);
  assert.equal(p.progress.done, p0.progress.done);
  assert.equal(p.progress.milestones.find((m) => m.id === 'm2').total, 1);
  assert.equal(p.pace.remaining, p0.pace.remaining - 2);
  assert.equal(p.pace.blocked, p0.pace.blocked - 1);
  assert.ok(!p.milestones.some((m) => m.requirements.some((r) => ['r3', 'r4'].includes(r.id))));
  assert.deepEqual(p.cancelled.map((r) => r.id).sort(), ['r3', 'r4']);
  const cv = p.cancelled.find((r) => r.id === 'r4');
  assert.equal(cv.milestone.id, 'm2');
  assert.equal(cv.cancelled.by.name, '한서윤');
  assert.equal(cv.cancelled.reason, '금지 시간 기준을 전사에서 따로 정하기로 함');
  assert.ok(cv.cancelled.at);
  assert.equal(cv.status, 'blocked'); // 상태는 다섯 가지 그대로다. 취소는 요구사항의 속성이다
  assert.equal(cv.tasks.length, 1);
  assert.ok(!h.decisions.some((t) => t.id === 't5'));
  const dec = send(s, 'u_me', 'POST', 'tasks/t5/decision', { rev: s.tasks.t5.rev, option: 'a' }, 'dec');
  assert.equal(dec.status, 422); assert.match(dec.body.error, /요구사항을 복원한 뒤/);
  assert.ok(!h.handoffs.some((t) => t.id === 't4'));
  assert.ok(!get(s, 'ai_claude', 'home').body.handoffs.some((t) => t.id === 't3'));
  const hp = h.projects.find((x) => x.id === 'p1');
  assert.equal(hp.blocked, hp0.blocked - 1);
  assert.equal(hp.doing.length, hp0.doing.length - 1);
  assert.equal(hp.progress.total, p0.progress.total - 2);
  assert.ok(!Object.keys(core.STATUS).includes('cancelled'));
  assert.equal(Object.keys(core.STATUS).length, 5);
});

test('요구사항이 모두 취소된 중간 목표는 끝난 것으로 세지 않는다', () => {
  const s = mk();
  ['r6', 'r7'].forEach((id) => assert.equal(send(s, 'u_me', 'POST', `requirements/${id}/cancel`, { rev: 1, reason: '시범 운영 취소' }, 'c' + id).status, 200));
  const m3 = get(s, 'u_me', 'projects/p1').body.progress.milestones.find((m) => m.id === 'm3');
  assert.deepEqual([m3.done, m3.total, m3.state], [0, 0, 'empty']);
});

test('취소된 요구사항의 업무는 읽을 수 있지만 기록·수정은 복원한 뒤에 한다', () => {
  const s = mk();
  send(s, 'u_me', 'POST', 'requirements/r3/cancel', { rev: 1, reason: '범위 축소' }, 'c');
  const t = get(s, 'u_me', 'tasks/t3').body.task;
  assert.equal(t.requirement.cancelled, true);
  assert.equal(t.can_complete, false);
  assert.ok(get(s, 'u_me', 'search', { q: '되돌리기 버튼' }).body.results.some((x) => x.id === 't3'));
  const refused = [
    send(s, 'u_me', 'POST', 'tasks/t3/records', { kind: 'note', body: '메모' }, 'a'),
    send(s, 'ai_claude', 'PATCH', 'tasks/t3', { rev: t.rev, fields: { current_state: '계속 진행' } }, 'b'),
    send(s, 'ai_claude', 'POST', 'tasks/t3/decision-request', { rev: t.rev, question: 'q', reason: 'r', owner_id: 'u_me', options: [] }, 'c1'),
    send(s, 'u_me', 'POST', 'tasks', { requirement_id: 'r3', title: 't', goal: 'g', done_criteria: ['c'], next_action: 'n' }, 'd'),
    send(s, 'u_me', 'PATCH', 'requirements/r3', { rev: 2, fields: { title: '취소 중 변경' }, reason: 'x', reverify: false }, 'e'),
  ];
  refused.forEach((r) => { assert.equal(r.status, 422); assert.match(r.body.error, /취소/); assert.match(r.body.error, /복원/); });
  const pre = get(s, 'u_me', 'requirements/r3');
  assert.equal(pre.status, 200); // 취소되어도 내용과 이력을 읽는다
  assert.match(pre.body.add_task_refusal, /취소된 요구사항에는 업무를 등록할 수 없습니다/);
  assert.deepEqual(pre.body.requirement.history.map((x) => x.kind), ['cancel']);
  assert.equal(pre.body.requirement.cancelled.reason, '범위 축소');
  assert.equal(pre.body.can_add_task, false);
  send(s, 'u_me', 'POST', 'requirements/r3/restore', { rev: 2 }, 'r');
  assert.equal(send(s, 'u_me', 'POST', 'tasks/t3/records', { kind: 'note', body: '메모' }, 'a2').status, 200);
});

test('복원하면 진척·처리할 업무·업무 내용이 취소 전과 똑같이 돌아온다', () => {
  const s = mk();
  const strip = (r) => { const o = Object.assign({}, r); ['rev', 'change_count', 'last_change', 'cancelled'].forEach((k) => delete o[k]); return o; };
  const shot = () => {
    const p = get(s, 'u_me', 'projects/p1').body, h = get(s, 'u_me', 'home').body, a = get(s, 'ai_claude', 'home').body;
    return JSON.stringify([p.progress, p.pace, p.milestones.map((m) => Object.assign({}, m, { requirements: m.requirements.map(strip) })), p.later.map(strip),
      h.decisions, h.handoffs, h.projects.map((x) => [x.progress, x.blocked, x.doing]), a.decisions, a.handoffs, s.tasks, s.records]);
  };
  const before = shot();
  assert.equal(send(s, 'u_me', 'POST', 'requirements/r3/cancel', { rev: 1, reason: '범위 축소' }, 'c1').status, 200);
  assert.equal(send(s, 'u_me', 'POST', 'requirements/r9/cancel', { rev: 1, reason: '하지 않기로 함' }, 'c2').status, 200); // 후순위도 취소할 수 있다
  assert.notEqual(shot(), before);
  assert.equal(get(s, 'u_me', 'projects/p1').body.progress.later_count, 1);
  const r = send(s, 'u_me', 'POST', 'requirements/r3/restore', { rev: 2 }, 'r1');
  assert.equal(r.status, 200);
  assert.equal(r.body.requirement.cancelled, null);
  assert.equal(r.body.requirement.rev, 3);
  assert.match(r.body.saved.summary, /끝나지 않은 업무 2건이 처리할 업무로 돌아옵니다/);
  assert.equal(send(s, 'u_me', 'POST', 'requirements/r9/restore', { rev: 2 }, 'r2').status, 200);
  assert.equal(shot(), before);
  assert.deepEqual(get(s, 'u_me', 'projects/p1').body.cancelled, []);
});

test('요구사항마다 변경 이력이 덧붙고 프로젝트에는 건수와 최근 한 건이 보인다', () => {
  const s = mk();
  const id = send(s, 'u_me', 'POST', 'projects/p1/requirements', { milestone_id: 'm1', title: '배포 전 점검표를 남긴다' }, 'a').body.saved.requirement_id;
  send(s, 'u_dev', 'PATCH', 'requirements/' + id, { rev: 1, fields: { title: '배포 전 점검표를 남기고 서명한다', note: '감사 대응' }, reason: '감사 지적', reverify: true }, 'b');
  send(s, 'u_me', 'PATCH', 'requirements/' + id, { rev: 2, fields: { title: '배포 전 점검표를 남기고 서명을 받는다' }, reason: '문장 정리', reverify: false }, 'c');
  send(s, 'u_me', 'PATCH', 'requirements/' + id, { rev: 3, fields: { milestone_id: 'm2' }, reason: '되돌리기와 함께 진행' }, 'd');
  send(s, 'u_me', 'PATCH', 'requirements/' + id, { rev: 4, fields: { title: '배포 전 점검표를 남기고 서명을 받는다' }, reason: '바뀐 것 없음', reverify: false }, 'd0'); // 바뀐 것이 없으면 이력도 없다
  send(s, 'u_dev', 'POST', `requirements/${id}/cancel`, { rev: 4, reason: '감사 범위에서 빠짐' }, 'e');
  send(s, 'u_me', 'POST', `requirements/${id}/restore`, { rev: 5, reason: '감사 범위에 다시 들어감' }, 'f');
  const r = reqOf(s, 'u_me', id);
  assert.equal(r.rev, 6);
  assert.deepEqual(r.history.map((h) => h.kind), ['create', 'edit', 'edit', 'move', 'cancel', 'restore']);
  assert.deepEqual(r.history.map((h) => h.kind_label), ['추가', '변경', '변경', '이동', '취소', '복원']);
  assert.deepEqual(r.history.map((h) => h.by.id), ['u_me', 'u_dev', 'u_me', 'u_me', 'u_dev', 'u_me']);
  assert.ok(r.history.every((h) => h.at));
  assert.deepEqual(r.history.map((h) => h.reverify), [null, true, false, null, null, null]);
  assert.deepEqual(r.history.map((h) => h.reason), ['', '감사 지적', '문장 정리', '되돌리기와 함께 진행', '감사 범위에서 빠짐', '감사 범위에 다시 들어감']);
  assert.deepEqual(r.history[1].changes, [
    { field: 'title', label: '제목', from: '배포 전 점검표를 남긴다', to: '배포 전 점검표를 남기고 서명한다' },
    { field: 'note', label: '메모', from: '(비어 있음)', to: '감사 대응' },
  ]);
  const mv = r.history[3].changes[0];
  assert.deepEqual([mv.field, mv.from_id, mv.to_id], ['milestone_id', 'm1', 'm2']);
  assert.equal(mv.to, '개발팀이 서비스를 직접 배포하고 되돌린다');
  assert.equal(r.change_count, 6);
  assert.deepEqual(r.last_change, r.history[5]);
  const pv = get(s, 'ai_claude', 'projects/p1').body.milestones.find((m) => m.id === 'm2').requirements.find((x) => x.id === id);
  assert.equal(pv.change_count, 6);
  assert.equal(pv.last_change.kind, 'restore');
  assert.equal(pv.last_change.by.name, '한서윤');
  assert.equal(pv.rev, 6);
  assert.equal(pv.history, undefined); // 프로젝트에는 요약만 싣는다
  // 처음부터 있던 요구사항은 이력이 비어 있다(지어내지 않는다).
  const old = get(s, 'u_me', 'projects/p1').body.milestones[0].requirements[0];
  assert.deepEqual([old.rev, old.change_count, old.last_change, old.cancelled], [1, 0, null, null]);
});

test('요구사항 조회는 종전 응답을 그대로 두고 이력과 업무를 더한다', () => {
  const s = mk();
  const r = get(s, 'u_jisu1', 'requirements/r24');
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.requirement.id, r.body.project.id, r.body.milestone.id], ['r24', 'p2', 'm22']);
  // 볼 수 없는 업무는 건수만 알린다.
  assert.equal(r.body.requirement.tasks.length, 0);
  assert.equal(r.body.requirement.hidden_tasks, 1);
  assert.ok(!JSON.stringify(r.body).includes('관리자 권한 예외 계정 내역'));
});

test('마지막 확인 이후의 변경에 요구사항 추가·변경·취소·복원이 올라온다', () => {
  const s = mk();
  const seen = (u) => { const h = get(s, u, 'home').body.since; if (h.until) send(s, u, 'POST', 'home/seen', { until: h.until }, 'seen' + u + Math.random()); };
  const at = (min) => Date.parse('2026-11-28T06:00:00Z') + min * 60e3;
  const act = (u, method, path, body, key, min) => core.handle(s, { method, path, userId: u, body, idemKey: key, now: at(min) });
  seen('u_dev'); seen('ai_claude'); seen('u_me');
  const id = act('u_me', 'POST', 'projects/p1/requirements', { milestone_id: 'm3', title: '시범 결과를 보고서로 남긴다' }, 'a', 1).body.saved.requirement_id;
  act('u_me', 'PATCH', 'requirements/r3', { rev: 1, fields: { title: '개발팀이 배포를 직접 되돌리고 사유를 남긴다' }, reason: '감사 지적', reverify: true }, 'b', 2);
  act('u_me', 'POST', 'requirements/r5/cancel', { rev: 1, reason: '알림은 기존 도구로 대신함' }, 'c', 3);
  const h = get(s, 'u_dev', 'home').body.since;
  const own = h.changes.filter((c) => !c.task_id);
  assert.deepEqual(own.map((c) => c.text), ['요구사항 취소', '요구사항 제목 변경. 업무 1건 재검증 필요', '요구사항 추가']);
  // 다른 변경과 같은 모양이다. 업무 대신 요구사항을 가리킨다.
  const first = h.changes.find((c) => c.task_id);
  own.forEach((c) => {
    assert.deepEqual(Object.keys(c).sort(), Object.keys(first).sort());
    assert.equal(c.task_id, null); assert.equal(c.task_title, '');
    assert.equal(c.project.id, 'p1'); assert.equal(c.actor.id, 'u_me');
  });
  assert.deepEqual(own.map((c) => c.requirement.id), ['r5', 'r3', id]);
  assert.equal(h.requirements.reduce((n, g) => n + g.count, 0), h.total);
  const g = (rid) => h.requirements.find((x) => x.requirement.id === rid);
  assert.equal(g(id).headline, '요구사항 추가');
  assert.equal(g('r5').headline, '요구사항 취소');
  assert.equal(g('r5').requirement.cancelled, true);
  assert.equal(g('r3').requirement.title, '개발팀이 배포를 직접 되돌리고 사유를 남긴다');
  assert.equal(g('r3').count, 2); // 요구사항 변경 1건 + 재검증 대상이 된 업무 1건
  // 재검증 대상이 된 업무의 담당자에게는 자기 차례로 올라온다.
  assert.equal(get(s, 'ai_claude', 'home').body.since.requirements.find((x) => x.requirement.id === 'r3').level, 'me');
  // 바꾼 사람 자신에게는 올라오지 않는다.
  assert.equal(get(s, 'u_me', 'home').body.since.changes.filter((c) => !c.task_id).length, 0);
  // 프로젝트 구성원이 아닌 사람에게는 보이지 않는다(김지수·품질관리팀은 p1 구성원, 제3자 검증자는 아니다).
  assert.ok(!JSON.stringify(get(s, 'ai_verifier', 'home').body).includes('시범 결과를 보고서로 남긴다'));
  assert.ok(get(s, 'u_dev', 'home').body.projects.find((x) => x.id === 'p1').changes.some((c) => c.text === '요구사항 취소' && c.requirement.id === 'r5'));
  act('u_me', 'POST', 'requirements/r5/restore', { rev: 2 }, 'd', 4);
  const h2 = get(s, 'u_dev', 'home').body.since;
  assert.equal(h2.changes[0].text, '요구사항 복원');
  assert.equal(h2.requirements.find((x) => x.requirement.id === 'r5').requirement.cancelled, false);
  // 확인 처리하면 사라진다.
  assert.equal(send(s, 'u_dev', 'POST', 'home/seen', { until: h2.until }, 'done').body.since.total, 0);
});

test('볼 수 없는 업무가 있는 요구사항을 바꿔도 그 업무는 드러나지 않는다', () => {
  const s = mk();
  s.records.push({ id: 'cx11', task_id: 't11', author_id: 'u_dev', kind: 'func', outcome: 'pass', body: '확인', evidence: 'x', proof: null, criteria_version: 1, at: s.tasks.t11.updated_at }); // 재검증할 것이 있게 한다
  // r24의 업무 t11은 한서윤에게 보이지 않는다. 내용 변경은 그 업무에도 적용되지만 응답과 변경 목록에는 건수만 나온다.
  const r = send(s, 'u_me', 'PATCH', 'requirements/r24', { rev: 1, fields: { title: '관리자 권한 예외 계정을 분기마다 검토한다' }, reason: '주기 변경', reverify: true }, 'k');
  assert.equal(r.status, 200);
  assert.equal(r.body.saved.reverified_tasks, 1);
  assert.equal(s.tasks.t11.criteria_version, 2);
  const all = JSON.stringify([r.body, get(s, 'u_me', 'home').body, get(s, 'u_jisu1', 'home').body, get(s, 'u_me', 'projects/p2').body]);
  assert.ok(!all.includes('관리자 권한 예외 계정 내역'));
  assert.ok(!all.includes('"t11"'));
  assert.ok(get(s, 'u_jisu2', 'home').body.since.changes.some((c) => c.task_id === 't11' && /재검증 필요/.test(c.text)));
});

test('이력과 수정 번호가 없는 종전 저장 자료에서도 요구사항 요청이 동작한다', () => {
  const s = mk();
  s.changes.forEach((c) => { delete c.requirement_id; });
  const r = send(s, 'u_me', 'POST', 'requirements/r5/cancel', { rev: 1, reason: '범위 축소' }, 'k');
  assert.equal(r.status, 200);
  assert.equal(r.body.requirement.rev, 2);
  assert.deepEqual(r.body.requirement.history.map((h) => h.kind), ['cancel']);
});

/* ───────────── 요구사항 변경 뒤에도 사실대로 보이는가 ───────────── */
const cancel = (s, rid, rev = 1) => send(s, 'u_me', 'POST', `requirements/${rid}/cancel`, { rev, reason: '범위 축소' }, 'cx' + rid + rev);
const revise = (s, rid, title, rev = 1) => send(s, 'u_me', 'PATCH', 'requirements/' + rid, { rev, fields: { title }, reason: '내용 변경', reverify: true }, 'rv' + rid + rev);
const move = (s, rid, rev, fields) => send(s, 'u_me', 'PATCH', 'requirements/' + rid, { rev, fields, reason: '자리 변경' }, 'mv' + rid + rev);

test('취소된 요구사항의 업무에는 취소한 사람·때·사유가 실리고 할 수 있는 일이 모두 꺼진다', () => {
  const s = mk();
  const live = get(s, 'u_me', 'tasks/t5').body.task;
  assert.deepEqual([live.cancelled, live.can_edit, live.can_record, live.decision.can_decide], [null, true, true, true]);
  cancel(s, 'r4');
  const t = get(s, 'u_me', 'tasks/t5').body.task;
  assert.deepEqual([t.cancelled.by.id, t.cancelled.reason, !!t.cancelled.at], ['u_me', '범위 축소', true]);
  assert.deepEqual([t.can_edit, t.can_record, t.can_complete, t.may_complete, t.may_report_impl, t.decision.can_decide], [false, false, false, false, false, false]);
  // 검색과 AI 현황에서도 취소된 요구사항의 업무임을 알 수 있다.
  cancel(s, 'r3');
  assert.equal(get(s, 'u_me', 'search', { q: '되돌리기 버튼' }).body.results.find((x) => x.id === 't3').requirement.cancelled, true);
  assert.equal(get(s, 'u_me', 'agents').body.agents.find((a) => a.task.id === 't3').task.requirement.cancelled, true);
});

test('완료할 수 있던 업무도 요구사항이 취소되면 완료할 수 없다', () => {
  const s = mk();
  send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'impl', body: '구현', criteria_version: 1 }, 'a');
  send(s, 'u_jisu1', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'pass', body: '확인', evidence: 'x', criteria_version: 1 }, 'b');
  assert.equal(get(s, 'u_dev', 'tasks/t6').body.task.can_complete, true);
  cancel(s, 'r5');
  assert.equal(get(s, 'u_dev', 'tasks/t6').body.task.can_complete, false);
  assert.equal(send(s, 'u_dev', 'PATCH', 'tasks/t6', { rev: s.tasks.t6.rev, fields: { status: 'done' } }, 'c').status, 422);
});

test('취소되었거나 후순위인 요구사항의 업무는 변경 목록에서 이상으로도 내 처리 대상으로도 세지 않는다', () => {
  for (const off of [(s) => cancel(s, 'r3'), (s) => move(s, 'r3', 1, { later: true })]) {
    const s = mk();
    send(s, 'ai_codex', 'POST', 'tasks/t3/records', { kind: 'func', outcome: 'fail', body: '안 됨', evidence: 'x', criteria_version: 2 }, 'f');
    const g = (u) => get(s, u, 'home').body.since.requirements.find((x) => x.requirement.id === 'r3');
    assert.equal(g('u_dev').level, 'issue'); assert.equal(g('ai_claude').level, 'me');
    assert.equal(off(s).status, 200);
    assert.equal(g('u_dev').level, 'other'); assert.equal(g('ai_claude').level, 'other');
  }
});

test('현재 범위에 요구사항이 하나도 없는 프로젝트는 모두 완료가 아니라 없음이다', () => {
  for (const off of [(s, id) => cancel(s, id), (s, id) => move(s, id, 1, { later: true })]) {
    const s = mk();
    assert.equal(get(s, 'u_me', 'projects/p1').body.progress.state, 'open');
    ['r3', 'r4', 'r5', 'r6', 'r7'].forEach((id) => assert.equal(off(s, id).status, 200));
    assert.equal(get(s, 'u_me', 'projects/p1').body.progress.state, 'done');
    ['r1', 'r2'].forEach((id) => assert.equal(off(s, id).status, 200));
    const p = get(s, 'u_me', 'projects/p1').body;
    assert.deepEqual([p.progress.total, p.progress.state, p.pace.eta_days], [0, 'none', null]);
    assert.equal(get(s, 'u_me', 'home').body.projects.find((x) => x.id === 'p1').progress.state, 'none');
  }
});

test('재검증 대상이 된 업무는 시작하지 않은 업무와 구분되고, 완료가 풀린 것과 같은 무게로 알려진다', () => {
  const s = mk();
  assert.equal(revise(s, 'r1', '배포 전에 보안 검사까지 거친다').status, 200);
  const t = get(s, 'u_dev', 'tasks/t1').body.task, f = t.stages.find((x) => x.key === 'func');
  assert.deepEqual([f.state, f.lapsed, f.text], ['none', true, '재검증 필요']);
  assert.deepEqual(t.redo, ['제3자 기능 검증 재검증 필요']);
  assert.equal(t.criteria_cause, 'requirement');
  const row = get(s, 'u_dev', 'projects/p1').body.milestones[0].requirements[0];
  assert.equal(row.stages.find((x) => x.key === 'func').state, 'redo');
  const g = get(s, 'u_dev', 'home').body.since.requirements.find((x) => x.requirement.id === 'r1');
  assert.deepEqual([g.level, g.headline], ['issue', '제3자 기능 검증 재검증 필요']);
  // 완료 조건이 바뀌었을 때도 같은 모양이고, 까닭만 다르다.
  const c = send(s, 'ai_claude', 'PATCH', 'tasks/t2', { rev: s.tasks.t2.rev, fields: { status: 'doing', next_owner_id: 'ai_claude', next_action: '현행 기준으로 제3자 기능 검증을 요청한다', done_criteria: ['새 조건'] } }, 'c').body.task;
  assert.deepEqual([c.criteria_cause, c.redo.length, c.next_action], ['criteria', 1, '바뀐 완료 조건을 반영해 구현 완료를 보고하고 제3자 기능 검증을 요청한다']);
  // 한 번도 검증하지 않은 업무에는 붙지 않는다.
  assert.deepEqual(get(s, 'u_dev', 'tasks/t6').body.task.redo, []);
});

test('기준이 바뀌면 회신 전인 검증 요청이 풀려 업무 담당자 차례가 되고, 종전 기준의 통과는 받지 않는다', () => {
  const setup = () => {
    const s = mk();
    const r = send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'impl', body: '구현', criteria_version: 1, rev: s.tasks.t6.rev, handoff: { purpose: 'review', next_owner_id: 'u_jisu1', next_action: '결과를 검증한다' } }, 'a');
    assert.equal(r.body.task.next_owner.id, 'u_jisu1');
    return s;
  };
  const check = (s, name) => {
    const t = get(s, 'u_dev', 'tasks/t6').body.task;
    assert.equal(t.next_owner.id, 'u_dev');
    assert.equal(t.next_action, `바뀐 ${name}을 반영해 구현 완료를 보고하고 제3자 기능 검증을 요청한다`);
    assert.equal(t.stages.find((x) => x.key === 'func').requested_to, null);
    assert.ok(!get(s, 'u_jisu1', 'home').body.handoffs.some((x) => x.id === 't6'));
    assert.ok(get(s, 'u_dev', 'home').body.handoffs.some((x) => x.id === 't6'));
    assert.match(s.changes.filter((c) => c.task_id === 't6').pop().text, /검증 요청이 풀림/);
    const late = send(s, 'u_jisu1', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'pass', body: '통과', evidence: 'x', criteria_version: 1 }, 'late');
    assert.equal(late.status, 409); assert.ok(late.body.error.startsWith(name + '이 바뀌었습니다'));
  };
  const a = setup();
  assert.equal(revise(a, 'r5', '배포 결과를 팀장과 팀원에게 알린다').body.saved.reverified_tasks, 1);
  check(a, '상위 요구사항');
  const b = setup(), pre = get(b, 'u_dev', 'tasks/t6').body.task;
  assert.equal(pre.next_owner_if_criteria_change.id, 'u_dev');
  const e = send(b, 'u_dev', 'PATCH', 'tasks/t6', { rev: b.tasks.t6.rev, fields: { done_criteria: ['새 조건'] } }, 'e');
  assert.equal(e.body.task.next_action, pre.next_if_criteria_change); // 저장 전에 알린 그대로다
  assert.ok(e.body.saved.changes.some((c) => c.field === 'next_owner_id'));
  check(b, '완료 조건');
  // 다음 조치 담당자를 함께 정했으면 그 선택을 따른다.
  const c = setup();
  assert.equal(send(c, 'u_dev', 'PATCH', 'tasks/t6', { rev: c.tasks.t6.rev, fields: { done_criteria: ['새 조건'], next_owner_id: 'ai_claude' } }, 'e').body.task.next_owner.id, 'ai_claude');
});

test('효력을 잃을 것이 없는 업무에는 재검증을 말하지 않는다', () => {
  const s = mk(), before = JSON.stringify(s.tasks);
  const r = revise(s, 'r5', '배포 결과를 팀장과 팀원에게 알린다');
  assert.equal(r.body.saved.reverified_tasks, 0);
  assert.match(r.body.saved.summary, /재검증할 업무가 없습니다/);
  assert.equal(JSON.stringify(s.tasks), before);
  assert.equal(get(s, 'u_dev', 'tasks/t6').body.task.has_basis, false);
  const e = send(s, 'u_dev', 'PATCH', 'tasks/t6', { rev: s.tasks.t6.rev, fields: { done_criteria: ['새 조건'] } }, 'e');
  assert.equal(e.body.task.criteria_version, 2); // 완료 조건 자체가 바뀌었으므로 차수는 올라간다
  assert.ok(!JSON.stringify([e.body.saved, e.body.task.records[0]]).includes('종전 기준'));
});

test('같은 제목으로 바꾸거나, 같은 제목이 새로 생긴 뒤 복원하는 것은 거절한다', () => {
  const s = mk(), other = reqOf(s, 'u_me', 'r4').title, mineT = reqOf(s, 'u_me', 'r3').title;
  const dup = send(s, 'u_me', 'PATCH', 'requirements/r3', { rev: 1, fields: { title: other }, reason: 'x', reverify: false }, 'a');
  assert.equal(dup.status, 409); assert.match(dup.body.error, /같은 제목/);
  assert.equal(reqOf(s, 'u_me', 'r3').title, mineT);
  cancel(s, 'r3');
  const n = send(s, 'u_me', 'POST', 'projects/p1/requirements', { milestone_id: 'm1', title: mineT }, 'b').body.saved.requirement_id;
  const back = send(s, 'u_me', 'POST', 'requirements/r3/restore', { rev: 2 }, 'c');
  assert.equal(back.status, 409); assert.match(back.body.error, /같은 제목.*복원할 수 없습니다/);
  assert.ok(reqOf(s, 'u_me', 'r3').cancelled);
  cancel(s, n);
  assert.equal(send(s, 'u_me', 'POST', 'requirements/r3/restore', { rev: 2 }, 'd').status, 200);
});

test('완료한 요구사항을 취소하거나 후순위로 돌려도 완성 예상은 흔들리지 않는다', () => {
  const s = core.seed(); // 속도는 지금부터 14일을 본다
  const pace = () => get(s, 'u_me', 'projects/p1').body.pace, a = pace();
  assert.ok(a.done_recent >= 1 && a.eta_days);
  const done = get(s, 'u_me', 'projects/p1').body.milestones.flatMap((m) => m.requirements).filter((r) => r.status === 'done').map((r) => r.id);
  cancel(s, done[0]); move(s, done[1], 1, { later: true });
  const b = pace();
  assert.deepEqual([b.eta_days, b.done_recent, b.remaining], [a.eta_days, a.done_recent, a.remaining]);
  assert.deepEqual([a.done_recent_out, b.done_recent_out], [0, a.done_recent]);
});

test('요구사항 저장 뒤 다른 사람이 바꾸면 반영 여부 조회와 다시 보낸 저장이 모두 그 사실을 알린다', () => {
  const s = mk();
  const body = { rev: 1, fields: { note: '메모' }, reason: 'x', reverify: false };
  const first = send(s, 'u_me', 'PATCH', 'requirements/r3', body, 'k');
  assert.equal(get(s, 'u_me', 'saves/k').body.changed_since, false);
  assert.equal(send(s, 'u_me', 'PATCH', 'requirements/r3', body, 'k').body.changed_since, false);
  send(s, 'u_dev', 'PATCH', 'requirements/r3', { rev: 2, fields: { note: '다른 메모' }, reason: 'y', reverify: false }, 'k2');
  assert.equal(get(s, 'u_me', 'saves/k').body.changed_since, true);
  const again = send(s, 'u_me', 'PATCH', 'requirements/r3', body, 'k').body;
  assert.equal(again.changed_since, true);
  assert.deepEqual(again.saved, first.body.saved);
  assert.equal(again.requirement.note, '다른 메모');
});

test('요구사항의 글 항목에 글이 아닌 값이나 모르는 항목을 보내면 거절한다', () => {
  const s = mk(), snap = JSON.stringify(s.projects);
  const patch = (fields, k, more) => send(s, 'u_me', 'PATCH', 'requirements/r3', Object.assign({ rev: 1, fields, reason: 'x', reverify: false }, more), k);
  [[{ note: 5 }, /메모는 글로/], [{ note: null }, /메모는 글로/], [{ title: ['a'] }, /제목은 글로/], [{ title: '새 제목', titel: 'x' }, /titel/], [{ status: 'done' }, /status/]]
    .forEach(([f, re], i) => { const r = patch(f, 'p' + i); assert.equal(r.status, 422); assert.match(r.body.error, re); });
  assert.equal(patch({ title: '새 제목' }, 'q', { reason: { a: 1 } }).status, 422);
  assert.equal(send(s, 'u_me', 'POST', 'projects/p1/requirements', { milestone_id: 'm1', title: '제목', note: { a: 1 } }, 'n1').status, 422);
  assert.equal(send(s, 'u_me', 'POST', 'projects/p1/requirements', { milestone_id: 'm1', title: 12 }, 'n2').status, 422);
  assert.equal(send(s, 'u_me', 'POST', 'requirements/r3/cancel', { rev: 1, reason: 7 }, 'n3').status, 422);
  assert.equal(JSON.stringify(s.projects), snap);
});

test('업무가 없는 요구사항도 제목으로 찾고, 구성원이 아니면 나오지 않는다', () => {
  const s = mk();
  const title = '감사 기록을 분기마다 내보낸다';
  const id = send(s, 'u_me', 'POST', 'projects/p3/requirements', { milestone_id: 'm31', title }, 'a').body.saved.requirement_id;
  const r = get(s, 'u_me', 'search', { q: '분기마다 내보' }).body;
  assert.deepEqual([r.results.length, r.requirements.map((x) => x.id), r.requirements[0].cancelled], [0, [id], false]);
  assert.deepEqual(get(s, 'u_dev', 'search', { q: '분기마다 내보' }).body.requirements, []);
  cancel(s, id);
  assert.equal(get(s, 'u_me', 'search', { q: '분기마다 내보' }).body.requirements[0].cancelled, true);
  // 업무로 걸린 요구사항은 두 번 나오지 않는다.
  const q = get(s, 'u_me', 'search', { q: reqOf(s, 'u_me', 'r3').title }).body;
  assert.ok(q.results.length && !q.requirements.some((x) => x.id === 'r3'));
  // 볼 수 없는 업무는 드러나지 않는다.
  assert.ok(!JSON.stringify(get(s, 'u_me', 'search', { q: reqOf(s, 'u_me', 'r24').title }).body).includes('t11'));
});

test('요구사항을 옮겼다가 되돌리면 원래 자리로 돌아온다', () => {
  const s = mk(), order = () => get(s, 'u_me', 'projects/p1').body.milestones.map((m) => m.requirements.map((r) => r.id));
  const before = order();
  move(s, 'r3', 1, { milestone_id: 'm3' }); move(s, 'r4', 1, { later: true });
  send(s, 'u_me', 'POST', 'projects/p1/requirements', { milestone_id: 'm2', title: '새 요구사항' }, 'n');
  move(s, 'r4', 2, { milestone_id: 'm2' }); move(s, 'r3', 2, { milestone_id: 'm2' });
  const after = order();
  assert.deepEqual([after[0], after[2]], [before[0], before[2]]);
  assert.deepEqual(after[1].slice(0, 3), before[1]); assert.equal(after[1].length, 4);
});

test('후순위로 돌린 요구사항의 업무는 처리할 업무에서 빠지지만 기록과 수정은 할 수 있다', () => {
  const s = mk(), ids = () => { const h = get(s, 'u_me', 'home').body; return h.decisions.concat(h.handoffs).map((t) => t.id).sort(); };
  const before = ids();
  assert.ok(before.includes('t5') && before.includes('t4'));
  assert.match(move(s, 'r4', 1, { later: true }).body.saved.summary, /끝나지 않은 업무 1건은 처리할 업무에서 빠집니다/);
  move(s, 'r3', 1, { later: true });
  assert.ok(!ids().includes('t5') && !ids().includes('t4'));
  assert.equal(get(s, 'u_me', 'tasks/t4').body.task.can_record, true);
  assert.equal(send(s, 'u_me', 'POST', 'tasks/t4/records', { kind: 'note', body: '메모' }, 'n').status, 200);
  assert.match(move(s, 'r4', 2, { milestone_id: 'm2' }).body.saved.summary, /끝나지 않은 업무 1건이 처리할 업무로 돌아옵니다/);
  move(s, 'r3', 2, { milestone_id: 'm2' });
  assert.deepEqual(ids(), before);
});

test('근거가 빠진 검증 결과가 낡은 구현이나 완료 조건을 두고 온 것이면 두 까닭을 한 번에 알린다', () => {
  const s = mk();
  send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'impl', body: '1차', criteria_version: 1 }, 'a');
  const seen = s.records[s.records.length - 1].id;
  const put = (b, k) => send(s, 'u_jisu1', 'POST', 'tasks/t6/records', Object.assign({ kind: 'func', outcome: 'pass', body: '확인', criteria_version: 1, seen_impl: seen }, b), k);
  assert.equal(put({}, 'b').status, 422);
  send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'impl', body: '2차', criteria_version: 1 }, 'c');
  const r = put({}, 'd');
  assert.equal(r.status, 409); assert.match(r.body.error, /구현이 다시 보고되었습니다.*근거를 적어 주세요/); assert.match(r.body.also, /근거/);
  assert.equal(put({ evidence: 'x' }, 'e').body.also, undefined);
  assert.match(put({ criteria_version: 0 }, 'f').body.error, /완료 조건이 바뀌었습니다.*근거를 적어 주세요/);
});

test('완료된 업무의 다음 조치만 고치면 인계가 아니라 다음 조치를 들어 거절한다', () => {
  const s = mk(), edit = (fields, k) => send(s, 'u_me', 'PATCH', 'tasks/t1', { rev: s.tasks.t1.rev, fields }, k);
  const locked = get(s, 'u_me', 'tasks/t1').body.task.next_locked;
  const a = edit({ next_action: '다시 본다' }, 'a'), b = edit({ next_owner_id: 'u_dev' }, 'b');
  assert.equal(a.status, 422); assert.equal(a.body.error, locked.action); assert.ok(!/인계/.test(a.body.error));
  assert.equal(b.body.error, locked.owner);
  assert.equal(edit({ current_state: '보완 설명' }, 'c').status, 200);
});

test('완료 처리로 진행 상황이 바뀌는 것도 저장 전 안내와 저장 결과에 나온다', () => {
  const s = mk();
  send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'impl', body: '구현', criteria_version: 1 }, 'a');
  send(s, 'u_jisu1', 'POST', 'tasks/t6/records', { kind: 'func', outcome: 'pass', body: '확인', evidence: 'x', criteria_version: 1 }, 'b');
  const t = get(s, 'u_dev', 'tasks/t6').body.task;
  const r = send(s, 'u_dev', 'PATCH', 'tasks/t6', { rev: t.rev, fields: { status: 'done' } }, 'c');
  const c = r.body.saved.changes.find((x) => x.field === 'current_state');
  assert.deepEqual([c.from, c.to, r.body.task.current_state], [t.current_state, t.state_if_done, t.state_if_done]);
});

test('보지 못한 통과나 완료가 있으면 구현 재보고를 한 번 멈추고 무엇이 되돌아가는지 알린다', () => {
  const s = mk(), rec = (u, b, k) => send(s, u, 'POST', 'tasks/t6/records', b, k);
  const impl = (rev, k) => rec('u_dev', { kind: 'impl', body: '다시 구현', criteria_version: 1, rev }, k);
  rec('u_dev', { kind: 'impl', body: '구현', criteria_version: 1 }, 'a');
  const saw = s.tasks.t6.rev;
  rec('u_jisu1', { kind: 'func', outcome: 'pass', body: '확인', evidence: 'x', criteria_version: 1 }, 'b');
  const n = s.records.length, a = impl(saw, 'c');
  assert.equal(a.status, 409); assert.equal(s.records.length, n);
  assert.match(a.body.error, /그 사이 제3자 기능 검증 통과가 있었습니다\. 지금 저장하면 제3자 기능 검증 통과는 효력을 잃습니다\./);
  send(s, 'u_me', 'PATCH', 'tasks/t6', { rev: s.tasks.t6.rev, fields: { status: 'done' } }, 'd');
  const b = impl(saw, 'e');
  assert.equal(b.status, 409); assert.equal(s.tasks.t6.status, 'done');
  assert.match(b.body.error, /제3자 기능 검증 통과와 완료 처리가 있었습니다.*효력을 잃고 업무가 진행 중으로 돌아갑니다/);
  assert.deepEqual(b.body.changes_since, { count: 2, lines: ['김지수(품질관리팀) 님이 제3자 기능 검증 결과를 ‘통과’로 기록', '한서윤(플랫폼기획팀) 님이 상태를 시작 전 → 완료로 변경'] });
  // 저장 전 미리 보기와 실제 저장이 같다. 수정 번호를 밝히지 않은 요청도 되돌아갈 것이 있으면 멈춘다.
  const pre = b.body.task.after_save.impl;
  assert.equal(impl(undefined, 'f').status, 409);
  const c = impl(b.body.task.rev, 'g');
  assert.equal(c.status, 200);
  assert.deepEqual([pre.status, pre.next_owner.id, pre.next_action], [c.body.task.status, c.body.task.next_owner.id, c.body.task.next_action]);
  assert.equal(c.body.task.stages[1].state, 'redo');
  // 되돌아갈 것이 없는 변경(메모, 담당자 아닌 항목)만 있었으면 멈추지 않는다.
  const now = s.tasks.t6.rev; rec('u_me', { kind: 'note', body: '메모' }, 'h');
  assert.equal(impl(now, 'i').status, 200);
});

test('거절된 저장은 보던 화면 뒤에 누가 무엇을 바꿨는지 알리고, 볼 수 없는 업무의 변경은 새지 않는다', () => {
  const s = mk(), edit = (u, t, rev, fields, k) => send(s, u, 'PATCH', 'tasks/' + t, { rev, fields }, k);
  edit('u_jisu1', 't6', 1, { next_owner_id: 'u_jisu1' }, 'a');
  const r = edit('u_dev', 't6', 1, { title: '새 제목' }, 'b');
  assert.equal(r.status, 409);
  assert.deepEqual(r.body.changes_since, { count: 1, lines: ['김지수(품질관리팀) 님이 다음 조치 담당자와 업무 담당자를 박도현 → 김지수(품질관리팀)로 변경'] });
  // 규칙에 걸린 거절에도 붙는다.
  const i = send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'impl', body: 'x', criteria_version: 1, rev: 1 }, 'c');
  assert.equal(i.status, 422); assert.equal(i.body.changes_since.count, 1);
  // 여러 항목은 한 줄에, 세 건이 넘으면 최근 세 건과 나머지 건수로 줄인다.
  edit('u_me', 't6', 2, { status: 'blocked', blocked_reason: '서버 점검', current_state: '긴 글' }, 'd');
  ['e', 'f', 'g'].forEach((k) => send(s, 'u_me', 'POST', 'tasks/t6/records', { kind: 'note', body: k }, k));
  const m = edit('u_dev', 't6', 2, { title: '새 제목' }, 'h').body.changes_since;
  assert.equal(m.count, 4); assert.equal(m.lines.length, 4); assert.equal(m.lines[3], '외 1건'); assert.match(m.lines[0], /메모를 추가$/);
  assert.equal(edit('u_dev', 't6', 5, { title: '새 제목' }, 'i').body.changes_since.count, 1);
  // 최신 화면에서 난 거절에는 붙지 않는다.
  assert.equal(edit('u_dev', 't6', s.tasks.t6.rev, { title: '' }, 'j').body.changes_since, undefined);
  // 열람 제한 업무: 볼 수 없는 사람에게는 없는 업무로만 답하고, 다른 업무의 거절에도 섞이지 않는다.
  send(s, 'u_dev', 'POST', 'tasks/t11/records', { kind: 'note', body: '제한된 메모' }, 'k');
  const no = edit('u_jisu1', 't11', 1, { title: 'x' }, 'l');
  assert.equal(no.status, 404); assert.deepEqual(Object.keys(no.body), ['error']);
  assert.ok(!JSON.stringify(edit('u_jisu1', 't6', 1, { title: 'x' }, 'm').body).includes('제한된'));
});

test('결정과 요구사항 변경도 보던 화면 뒤의 변경으로 알린다', () => {
  const s = mk();
  send(s, 'ai_claude', 'PATCH', 'tasks/t5', { rev: 1, fields: { next_action: '기준을 정한다' } }, 'a');
  const d = send(s, 'u_me', 'POST', 'tasks/t5/decision', { option: 'a', rev: 1 }, 'b');
  assert.equal(d.status, 409); assert.deepEqual(d.body.changes_since.lines, ['Claude(AI · 구현) 님이 다음 조치를 ‘기준을 정한다’로 변경']);
  const q = get(s, 'u_me', 'requirements/r3').body.requirement;
  send(s, 'u_me', 'PATCH', 'requirements/r3', { rev: q.rev, fields: { title: '새 이름' }, reason: '범위 축소', reverify: true }, 'c');
  const t = get(s, 'u_dev', 'tasks/t3').body.task;
  assert.deepEqual(t.requirement_change.changes, [{ label: '제목', from: q.title, to: '새 이름' }]); assert.equal(t.requirement_change.reason, '범위 축소');
  assert.equal(get(s, 'u_dev', 'tasks/t6').body.task.requirement_change, null);
  assert.match(send(s, 'u_dev', 'PATCH', 'tasks/t3', { rev: 1, fields: { title: 'x' } }, 'd').body.changes_since.lines[0], /^한서윤\(플랫폼기획팀\) 님이 상위 요구사항을 변경/);
});

test('후순위 요구사항의 업무를 넘기면 저장은 되지만 받는 사람의 목록에 나오지 않는다고 알린다', () => {
  const s = mk();
  assert.equal(get(s, 'u_dev', 'tasks/t6').body.task.later_notice, null);
  move(s, 'r5', 1, { later: true });
  const t = get(s, 'u_dev', 'tasks/t6').body.task;
  assert.equal(t.requirement.later, true); assert.match(t.later_notice, /후순위.*처리할 업무에 표시되지 않습니다/);
  const inbox = (u) => get(s, u, 'home').body.handoffs.map((x) => x.id);
  const a = send(s, 'u_dev', 'POST', 'tasks/t6/records', { kind: 'note', body: '요청', rev: t.rev, handoff: { next_owner_id: 'u_jisu1', next_action: '검증한다', purpose: 'review' } }, 'a');
  assert.equal(a.status, 200); assert.ok(a.body.saved.summary.includes('검증을 요청했습니다') && a.body.saved.summary.includes(t.later_notice));
  assert.ok(!inbox('u_jisu1').includes('t6'));
  const b = send(s, 'u_dev', 'PATCH', 'tasks/t6', { rev: a.body.task.rev, fields: { next_owner_id: 'u_me' } }, 'b');
  assert.ok(b.body.saved.changes.some((c) => c.field === 'later'));
  // 넘기지 않는 저장에는 덧붙이지 않는다. 현재 범위로 돌아오면 받는 사람의 목록에 나온다.
  assert.ok(!send(s, 'u_me', 'POST', 'tasks/t6/records', { kind: 'note', body: '메모' }, 'c').body.saved.summary.includes('후순위'));
  move(s, 'r5', 2, { milestone_id: 'm2' });
  assert.ok(inbox('u_me').includes('t6')); assert.equal(get(s, 'u_me', 'tasks/t6').body.task.later_notice, null);
  assert.ok(get(s, 'u_me', 'search', { q: '알림' }).body.results.every((x) => x.requirement.later === false));
});

test('뒤 단계의 실패로 다음 조치가 바뀌는 것을 저장 전에 알 수 있고, 저장 결과와 같다', () => {
  const s = mk(), rec = (u, b, k) => send(s, u, 'POST', 'tasks/t6/records', Object.assign({ body: 'x', evidence: 'x', criteria_version: 1 }, b), k);
  rec('u_dev', { kind: 'impl' }, 'a'); rec('u_jisu1', { kind: 'func', outcome: 'pass' }, 'b');
  for (const [kind, k] of [['field', 'c'], ['deploy', 'd']]) {
    const t = get(s, 'u_me', 'tasks/t6').body.task, was = JSON.stringify(s), p = t.after_save[kind + ':fail'];
    get(s, 'u_me', 'tasks/t6'); assert.equal(JSON.stringify(s), was); // 미리 보기는 아무것도 저장하지 않는다
    const r = rec('u_me', { kind, outcome: 'fail' }, k).body.task;
    assert.equal(p.next_action || t.next_action, r.next_action);
    if (kind === 'field') assert.match(p.next_action, /^실사용자 검증에서 지적된 내용을 보완하고/);
  }
  // 남길 수 없는 종류에는 까닭이 있고 미리 보기는 없다.
  const c = get(s, 'ai_claude', 'tasks/t6').body.task;
  assert.match(c.record_refusals.impl, /업무 담당자 박도현\(플랫폼개발팀\) 님만/); assert.ok(c.record_refusals.field && !('impl' in c.after_save) && !('field:fail' in c.after_save));
  assert.equal(c.record_refusals.func, null);
});
