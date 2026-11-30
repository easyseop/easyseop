/*
 * Thread core — 업무 규칙 한 벌.
 * 서버(server.js)와 브라우저 시연본이 같은 파일을 쓴다. 화면에서 본 규칙과 검증한 규칙이 갈라지지 않게 하기 위해서다.
 * 모든 요청은 handle(state, req) 하나로 들어온다. 열람 권한은 여기서만 판단한다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ThreadCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const STATUS = { todo: '시작 전', doing: '진행 중', blocked: '막힘', hold: '보류', done: '완료' };
  const KINDS = {
    review_req: '검증·검수 요청', note: '메모', impl: '구현 완료 보고', func: '제3자 기능 검증', field: '실사용자 검증',
    deploy: '운영 배포', decision: '결정', handoff: '인계', edit: '수정',
  };
  const STAGES = [
    { key: 'impl', label: '구현', pass: '구현 완료', fail: '미완료', none: '미실시' },
    { key: 'func', label: '제3자 기능 검증', pass: '통과', fail: '실패', none: '미실시' },
    { key: 'field', label: '실사용자 검증', pass: '통과', fail: '실패', none: '미실시' },
    { key: 'deploy', label: '운영 배포', pass: '배포됨', fail: '배포 실패', none: '미실시' },
  ];
  const EDITABLE = {
    title: '제목', status: '상태', next_owner_id: '다음 조치 담당자', next_action: '다음 조치',
    blocked_reason: '막힘 사유', current_state: '진행 상황', done_criteria: '완료 조건',
  };

  /* ───────────── 가상 데이터 ───────────── */
  function seed(nowMs) {
    const t0 = nowMs || Date.now();
    const ago = (h) => new Date(t0 - h * 3600e3).toISOString();
    const users = {};
    [
      ['u_me', '한서윤', 'human', '제품기획팀'],
      ['u_dev', '박도현', 'human', '플랫폼개발팀'],
      ['u_jisu1', '김지수', 'human', '디자인팀'],
      ['u_jisu2', '김지수', 'human', '재무팀'],
      ['u_new', '이하람', 'human', '매장운영팀'],
      ['ai_claude', 'Claude', 'ai', 'AI · 구현'],
      ['ai_codex', 'Codex', 'ai', 'AI · 검증'],
      ['ai_verifier', '제3자 검증자', 'ai', 'AI · 독립 검증'],
    ].forEach(([id, name, kind, team]) => { users[id] = { id, name, kind, team }; });

    const projects = [
      {
        id: 'p1', name: '예약 알림 개편',
        goal: '예약 고객이 알림을 받고 직접 변경·취소할 수 있게 해 노쇼율을 12%에서 6%로 낮춘다',
        start: '노쇼율 12%', finish: '노쇼율 6%',
        members: ['u_me', 'u_dev', 'u_jisu1', 'u_jisu2', 'u_new', 'ai_claude', 'ai_codex'],
        milestones: [
          { id: 'm1', title: '알림이 제때 도착한다', requirements: [
            { id: 'r1', title: '예약 24시간 전과 2시간 전에 알림을 보낸다' },
            { id: 'r2', title: '카카오 알림톡이 실패하면 문자로 대신 보낸다' },
          ] },
          { id: 'm2', title: '고객이 직접 변경·취소한다', requirements: [
            { id: 'r3', title: '알림 안의 링크로 로그인 없이 예약을 변경한다' },
            { id: 'r4', title: '취소할 때 위약금을 미리 안내한다' },
            { id: 'r5', title: '변경·취소 결과를 매장 관리자에게 알린다' },
          ] },
          { id: 'm3', title: '효과를 확인한다', requirements: [
            { id: 'r6', title: '매장별 노쇼율을 개편 전후로 비교한다' },
            { id: 'r7', title: '매장 2곳에서 2주간 시범 운영한다' },
          ] },
        ],
        later: [
          { id: 'r8', title: '알림 문구를 두 가지로 나눠 효과를 비교한다', own_status: 'hold', note: '시범 운영 결과가 나온 뒤 다시 검토' },
          { id: 'r9', title: '영어·중국어 알림을 지원한다', own_status: 'hold', note: '외국인 예약 비율 3% 미만. 다음 분기 검토' },
        ],
      },
      {
        id: 'p2', name: '정산 리포트 자동화',
        goal: '매달 3일 걸리던 매장 정산 리포트를 하루 안에 검수까지 끝낸다',
        start: '수작업 3일', finish: '하루 안에 확정',
        members: ['u_me', 'u_dev', 'u_jisu1', 'u_jisu2', 'ai_codex'],
        milestones: [
          { id: 'm21', title: '초안이 자동으로 만들어진다', requirements: [
            { id: 'r21', title: '매출·환불 데이터를 매일 모은다' },
            { id: 'r22', title: '정산 리포트 초안을 자동으로 만든다' },
          ] },
          { id: 'm22', title: '검수하고 확정한다', requirements: [
            { id: 'r23', title: '환불·부분취소가 두 번 집계되지 않는지 검수한다' },
            { id: 'r24', title: '급여성 정산 예외를 따로 검토한다' },
            { id: 'r25', title: '확정본을 매장에 보낸다' },
          ] },
        ],
        later: [
          { id: 'r26', title: '매장의 정산 문의에 자동으로 답한다', own_status: 'hold', note: '확정본 발송이 안정된 뒤 검토' },
        ],
      },
    ];

    const tasks = {};
    const T = (o) => {
      tasks[o.id] = Object.assign({
        assignee_id: null, next_owner_id: null, next_action: '', blocked_reason: '', goal: '',
        done_criteria: [], criteria_version: 1, criteria_log: [], current_state: '', rationale: [],
        restricted: null, decision: null, track: 'build', workers: [], handoff_from: null, handed_at: null, rev: 1, updated_at: ago(24),
      }, o);
      const tk = tasks[o.id];
      tk.state_at = tk.updated_at;
      if (tk.handoff_from && tk.handoff_from !== tk.assignee_id && !tk.workers.includes(tk.handoff_from)) tk.workers = tk.workers.concat([tk.handoff_from]);
      if (!tasks[o.id].criteria_log.length) {
        tasks[o.id].criteria_log = [{ version: 1, items: tasks[o.id].done_criteria.slice(), at: ago(120), by: 'u_me' }];
      }
    };

    T({ id: 't1', project_id: 'p1', requirement_id: 'r1', title: '알림 발송 시각을 예약 24시간 전·2시간 전으로 맞춘다',
      status: 'done', assignee_id: 'ai_claude', goal: '고객이 예약을 잊지 않게 한다',
      done_criteria: ['예약 24시간 전과 2시간 전에 각각 한 번 발송된다', '이미 취소된 예약에는 발송되지 않는다'],
      current_state: '운영에 배포되어 사용 중.', updated_at: ago(200) });
    T({ id: 't2', project_id: 'p1', requirement_id: 'r2', title: '알림톡 실패 시 문자로 대신 보낸다',
      status: 'done', assignee_id: 'ai_claude', goal: '알림톡을 못 받는 고객도 알림을 받게 한다',
      done_criteria: ['알림톡 실패 후 1분 안에 문자가 발송된다', '같은 알림이 두 번 가지 않는다'],
      current_state: '운영에 배포되어 사용 중.', updated_at: ago(150) });
    T({ id: 't3', project_id: 'p1', requirement_id: 'r3', title: '알림 링크로 로그인 없이 예약을 변경하게 한다',
      status: 'doing', assignee_id: 'ai_claude', next_owner_id: 'ai_claude',
      next_action: '만료 시각을 서버에서 다시 검사하도록 고치고 Codex에게 재검증을 요청한다',
      goal: '고객이 매장에 전화하지 않고도 예약을 바꿀 수 있게 한다',
      done_criteria: ['알림 안의 링크로 로그인 없이 예약 시간을 바꿀 수 있다', '변경하면 확인 문자가 온다', '링크는 한 번만 쓸 수 있고 24시간 뒤 만료된다'],
      criteria_version: 2,
      criteria_log: [
        { version: 1, items: ['알림 안의 링크로 로그인 없이 예약 시간을 바꿀 수 있다', '변경하면 확인 문자가 온다'], at: ago(120), by: 'u_me' },
        { version: 2, items: ['알림 안의 링크로 로그인 없이 예약 시간을 바꿀 수 있다', '변경하면 확인 문자가 온다', '링크는 한 번만 쓸 수 있고 24시간 뒤 만료된다'], at: ago(30), by: 'u_me' },
      ],
      current_state: '구현은 끝났지만 현행 기준(2차) 제3자 기능 검증에서 실패했다. 만료된 링크로도 예약이 변경된다.',
      rationale: [
        { text: '보안 검토에서 링크가 유출되면 타인이 예약을 바꿀 수 있다는 지적이 나와 완료 조건에 만료를 추가했다', ref: { type: 'record', id: 'c3' } },
      ],
      updated_at: ago(5) });
    T({ id: 't4', track: 'check', project_id: 'p1', requirement_id: 'r3', title: '시범 매장 2곳에 예약 변경 링크 안내문을 전달한다',
      status: 'todo', assignee_id: 'u_me', next_owner_id: 'u_me',
      next_action: '강남점·판교점 점주에게 안내문 v3을 보내고, 수신 확인을 이 업무에 기록한다',
      goal: '시범 운영 전에 점주가 고객 문의에 답할 수 있게 한다',
      done_criteria: ['강남점·판교점 점주가 안내문을 받았다', '두 점주의 수신 확인이 이 업무에 기록되어 있다'],
      current_state: '안내문 초안 v3 완성. 디자인 검수 통과. 아직 발송 전.',
      rationale: [
        { text: '안내문은 점주 5명 사전 인터뷰에서 가장 많이 나온 질문 3가지를 기준으로 썼다', ref: { type: 'material', id: 'mt1' } },
        { text: '문구와 레이아웃은 디자인팀 검수를 통과했다', ref: { type: 'record', id: 'c7' } },
        { text: '점주에게 직접 연락하는 일이라 발송은 사람이 맡는다', ref: { type: 'record', id: 'c8' } },
      ],
      handoff_from: 'ai_claude', handed_at: ago(2), updated_at: ago(2) });
    T({ id: 't5', project_id: 'p1', requirement_id: 'r4', title: '취소 화면에 위약금 안내를 넣는다',
      status: 'blocked', assignee_id: 'ai_claude', next_owner_id: 'u_me',
      next_action: '위약금 안내 기준을 결정한다',
      blocked_reason: '매장마다 위약금 기준이 달라 안내할 금액을 정할 수 없다',
      goal: '고객이 취소 전에 비용을 알고 결정하게 한다',
      done_criteria: ['취소 버튼을 누르기 전에 위약금 안내가 보인다', '안내 금액이 정해진 기준과 일치한다'],
      current_state: '취소 화면 틀은 구현됨. 안내할 금액 기준이 없어 멈춤.',
      rationale: [
        { text: '14개 매장 중 11곳은 본사 표준 기준을 쓰고, 3곳만 자체 기준을 쓴다', ref: { type: 'material', id: 'mt4' } },
      ],
      decision: {
        question: '위약금 안내 기준을 무엇으로 할까요?',
        why: '고객 정책과 일정에 영향을 줍니다',
        owner_id: 'u_me', requested_by: 'ai_claude', requested_at: ago(9), recommended: 'a', unblocks: true,
        options: [
          { id: 'a', label: '본사 표준 기준으로 안내한다', effect: '모든 매장에 같은 기준을 보여 준다. 추가 개발 없음. 자체 기준을 쓰는 3곳은 문의가 늘 수 있다.', next_action: '본사 표준 위약금 기준으로 안내 화면을 구현한다', next_owner_id: 'ai_claude' },
          { id: 'b', label: '매장별 기준을 입력받아 안내한다', effect: '매장마다 정확한 금액을 보여 준다. 입력 화면 개발에 약 2주가 더 든다.', next_action: '매장별 위약금 입력 화면의 요구사항을 정리한다', next_owner_id: 'u_dev' },
          { id: 'c', label: '금액 없이 위약금이 있을 수 있다고만 안내한다', effect: '가장 빨리 끝난다. 고객이 금액을 몰라 매장 문의가 늘 수 있다.', next_action: '금액 없는 위약금 안내 문구를 넣는다', next_owner_id: 'ai_claude' },
        ],
        chosen: null, chosen_at: null,
      },
      updated_at: ago(9) });
    T({ id: 't6', project_id: 'p1', requirement_id: 'r5', title: '예약이 바뀌면 매장 관리자에게 알림을 보낸다',
      status: 'todo', assignee_id: 'u_dev', next_owner_id: 'u_dev', next_action: '알림을 받을 관리자 범위(점주만, 또는 직원 포함)를 정한다',
      goal: '매장이 바뀐 예약을 놓치지 않게 한다', done_criteria: ['변경·취소 후 1분 안에 관리자 알림이 간다'],
      current_state: '아직 시작하지 않음.', updated_at: ago(70) });
    T({ id: 't8', track: 'check', project_id: 'p1', requirement_id: 'r7', title: '시범 운영 점검표를 새 화면 시안에 맞춰 고친다',
      status: 'doing', assignee_id: 'u_jisu1', next_owner_id: 'u_jisu1', next_action: '점검표의 화면 캡처 4장을 새 시안으로 바꾼다',
      goal: '점주가 점검표만 보고 시범 운영을 준비하게 한다', done_criteria: ['점검표의 모든 화면이 최신 시안과 같다'],
      current_state: '점검표 문구는 확정. 화면 캡처만 이전 시안이다.',
      handoff_from: 'u_me', handed_at: ago(26), updated_at: ago(26) });
    T({ id: 't13', track: 'check', project_id: 'p1', requirement_id: 'r7', title: '시범 운영 매장 2곳의 시작 일정을 확정한다',
      status: 'todo', assignee_id: 'u_new', next_owner_id: 'u_new',
      next_action: '강남점·판교점 점주와 통화해 시작일을 12월 둘째 주 안에서 정하고 이 업무에 기록한다',
      goal: '시범 운영을 12월 안에 시작한다', done_criteria: ['두 매장의 시작일이 정해졌다', '시작일이 이 업무에 기록되어 있다'],
      current_state: '두 매장 모두 참여에 동의함. 시작일만 미정.',
      rationale: [{ text: '두 점주 모두 12월 둘째 주가 가능하다고 답했다', ref: { type: 'record', id: 'c12' } }],
      handoff_from: 'u_dev', handed_at: ago(8), updated_at: ago(8) });
    T({ id: 't9', project_id: 'p1', requirement_id: 'r6', title: '매장별 노쇼율 비교 화면을 만든다',
      status: 'hold', assignee_id: 'u_dev', next_owner_id: 'u_dev', next_action: '데이터팀의 집계 기준이 확정되면 다시 시작한다',
      blocked_reason: '데이터팀이 노쇼 집계 기준을 12월 중순에 확정할 예정',
      goal: '개편 효과를 숫자로 확인한다', done_criteria: ['매장별로 개편 전후 노쇼율이 나란히 보인다'],
      current_state: '화면 구성안만 있음.', updated_at: ago(90) });

    T({ id: 't20', project_id: 'p2', requirement_id: 'r21', title: '매출·환불 데이터를 매일 새벽에 모은다',
      status: 'done', assignee_id: 'ai_codex', goal: '리포트가 항상 전날까지의 데이터를 쓰게 한다',
      done_criteria: ['매일 06시 전에 전날 데이터가 들어온다'], current_state: '운영에 배포되어 사용 중.', updated_at: ago(300) });
    T({ id: 't12', project_id: 'p2', requirement_id: 'r22', title: '정산 리포트 초안을 자동으로 만든다',
      status: 'doing', assignee_id: 'ai_codex', next_owner_id: 'ai_codex', next_action: '남은 2단계(수수료 계산, 매장별 합계)를 구현한다',
      goal: '사람이 표를 만드는 시간을 없앤다', done_criteria: ['초안의 매장별 합계가 수작업 리포트와 1원 단위까지 같다'],
      current_state: '5단계 중 3단계까지 구현. 연결이 끊겨 이후 진행은 확인되지 않았다.', updated_at: ago(3) });
    T({ id: 't10', track: 'check', project_id: 'p2', requirement_id: 'r23',
      title: '10월 정산 리포트에서 환불·부분취소 건이 두 번 집계되는지 재무팀 기준으로 검수 항목을 정리한다',
      status: 'todo', assignee_id: 'u_me', next_owner_id: 'u_me',
      next_action: '재무팀 검수표 초안의 7개 항목 중 자동 검수로 바꿀 항목을 고른다',
      goal: '검수를 사람 기억이 아니라 정해진 항목으로 한다',
      done_criteria: ['검수 항목이 목록으로 정리되어 있다', '각 항목에 자동·수동 여부가 적혀 있다'],
      current_state: '재무팀이 검수표 초안(7개 항목)을 올림. 자동·수동 구분 전.',
      rationale: [{ text: '10월 리포트에서 부분취소 4건이 두 번 집계된 사례가 있었다', ref: { type: 'material', id: 'mt5' } }],
      handoff_from: 'u_jisu2', handed_at: ago(20), updated_at: ago(20) });
    T({ id: 't11', track: 'check', project_id: 'p2', requirement_id: 'r24', title: '급여성 정산 예외 내역을 검토한다',
      status: 'todo', assignee_id: 'u_jisu2', next_owner_id: 'u_jisu2', next_action: '11월 예외 6건의 지급 근거를 확인한다',
      goal: '급여성 지급이 리포트에 섞이지 않게 한다', done_criteria: ['예외 6건의 근거가 확인되었다'],
      current_state: '예외 6건 목록 확보.', restricted: ['u_jisu2', 'u_dev'],
      handoff_from: 'u_dev', handed_at: ago(12), updated_at: ago(12) });

    // Thread 자체의 요구사항. 가상 프로젝트와 달리 실제 개발·검증 현황을 적는다.
    projects.unshift({
      id: 'p0', name: 'Thread 만들기', real: true,
      goal: '처음 온 사람이 설명 없이 목표·진행 중인 일·근거·다음 행동을 파악하고 바로 이어서 일한다',
      start: '기존 자료 없음', finish: '첫 사용자 세 유형 통과',
      members: ['u_me', 'u_dev', 'ai_claude', 'ai_verifier'],
      milestones: [
        { id: 'm01', title: '홈에서 찾고 상세에서 확인한다', requirements: [
          { id: 'r01', title: '홈에서 판단 대기 업무와 인계받은 업무를 구분해 보여 준다' },
          { id: 'r02', title: '업무 상세를 읽기 상태로 열고 상태·담당자·다음 조치를 먼저 보여 준다' },
          { id: 'r03', title: '저장 전에는 바뀌는 내용을, 저장 후에는 반영 여부와 다음 조치를 보여 준다' },
          { id: 'r18', title: '마지막 확인 이후의 변경을 홈에서 먼저 보여 준다' },
        ] },
        { id: 'm02', title: '요구사항으로 진척을 본다', requirements: [
          { id: 'r04', title: '프로젝트 목표에서 중간 목표, 요구사항, 업무로 내려가며 진척을 본다' },
          { id: 'r05', title: '검색 결과에서 상위 요구사항과 검증 이력을 연다' },
        ] },
        { id: 'm03', title: '인계와 검증을 믿을 수 있다', requirements: [
          { id: 'r06', title: '저장을 재시도해도 결과는 한 건만 남는다' },
          { id: 'r07', title: '열람 권한이 없는 사람과 이름이 같은 다른 사람에게 업무·자료를 보이지 않는다' },
          { id: 'r08', title: '구현·제3자 기능 검증·실사용자 검증·운영 배포와 종전 기준·현행 기준을 구분한다' },
          { id: 'r09', title: 'AI 현황에서 마지막으로 확인한 결과와 최근 조회 시각을 구분한다' },
          { id: 'r17', title: '근거를 확인할 수 있는 것(커밋, 시험 결과)과 서술만 있는 것으로 나눠 보여 준다' },
        ] },
        { id: 'm04', title: '실제 첫 사용자가 통과한다', requirements: [
          { id: 'r10', title: '비개발자·개발자·AI 도구 첫 사용자가 도움 없이 핵심 과제를 끝낸다' },
        ] },
      ],
      later: [
        { id: 'r11', title: '개인 공간과 팀 공간을 나누고 접근 권한을 관리한다', own_status: 'hold', note: '첫 작업 범위 밖. 지금은 프로젝트 구성원과 업무별 열람 제한만 있다' },
        { id: 'r12', title: 'AI마다 읽을 수 있는 자료 범위를 정한다', own_status: 'hold', note: '지금은 자료별 열람자 지정만 있다' },
        { id: 'r13', title: 'Claude·Codex 스킬 허브를 둔다', own_status: 'hold', note: '후순위' },
        { id: 'r14', title: '프로젝트 지식을 업무에 연결한다', own_status: 'hold', note: '후순위' },
        { id: 'r15', title: '일정과 담당자 부재를 관리한다', own_status: 'hold', note: '후순위' },
        { id: 'r19', title: '결정한 뒤에도 버린 대안과 이유를 남기고 프로젝트별 결정 목록을 둔다', own_status: 'hold', note: '조사 메모(2026-11-28)에서 나온 요구사항. 지금은 선택한 안만 남는다' },
        { id: 'r20', title: '완료·통과 뒤에 실패 기록이 들어오면 재확인 대상으로 알린다', own_status: 'hold', note: '조사 메모에서 나온 요구사항. 지금은 완료 조건이 바뀔 때만 종전 기준으로 내려간다' },
        { id: 'r22x', title: 'AI 세션이 끝나거나 압축되기 전에 인계 기록을 자동으로 남긴다', own_status: 'hold', note: '조사 메모에서 나온 요구사항. 스킬 허브와 함께 검토' },
        { id: 'r23x', title: '열람 제한이 없는 업무를 저장소의 읽기 전용 파일로 내보낸다', own_status: 'hold', note: '저장은 서버에 둔다. 열람 권한을 파일로는 지킬 수 없기 때문' },
        { id: 'r24x', title: '업무마다 이번에 하지 않는 일을 적는 칸을 둔다', own_status: 'hold', note: '유사 도구 조사에서 나온 요구사항. 범위가 임의로 넓어지는 것을 막는다' },
        { id: 'r25x', title: '검증 기록에 화면 사진을 근거로 붙인다', own_status: 'hold', note: '유사 도구 조사에서 나온 요구사항. 지금은 글과 코드 변경 번호·시험 결과만 근거로 남는다' },
        { id: 'r16', title: '테마를 바꾼다(캐릭터 테마 포함)', own_status: 'hold', note: '캐릭터 형태가 배경과 화면 구성에 녹아야 하고 업무 정보의 가독성을 해치지 않아야 한다' },
      ],
    });
    projects.splice(1, 0, {
      id: 'p3', name: 'AI 기록 도구', real: true,
      goal: 'AI가 일하면서 Thread를 직접 갱신해, 사람이 대화를 다시 읽지 않고도 진행 상황을 파악한다',
      start: '진행 상황이 대화 안에만 남음', finish: 'AI 작업 한 건의 여정이 Thread에 남음',
      members: ['u_me', 'ai_claude', 'ai_verifier'],
      milestones: [
        { id: 'm31', title: 'AI가 Thread를 읽고 쓴다', requirements: [
          { id: 'r31', title: 'AI가 자신에게 온 업무와 인계 내용을 명령 한 줄로 읽는다' },
          { id: 'r32', title: 'AI가 결과 기록, 인계, 검증 요청을 명령 한 줄로 남긴다' },
          { id: 'r33', title: '코드 변경 번호와 시험 결과를 저장소에서 직접 읽어 근거로 붙인다' },
        ] },
        { id: 'm32', title: 'AI가 업무를 등록하고 사람에게 묻는다', requirements: [
          { id: 'r34', title: 'AI가 요구사항 아래에 업무를 등록한다' },
          { id: 'r35', title: 'AI가 선택지와 함께 사람에게 결정을 요청한다' },
        ] },
        { id: 'm33', title: '사람이 따라갈 수 있게 보고한다', requirements: [
          { id: 'r36', title: 'Claude Code 스킬이 언제 무엇을 기록할지 안내하고, 보고에서는 업무를 번호가 아닌 제목으로 부른다' },
          { id: 'r37', title: '자잘한 메모는 업무 안에만 남기고, 사람이 알아야 할 변화만 변경 목록에 올린다' },
        ] },
        { id: 'm34', title: '이미 하던 작업을 이어 온다', requirements: [
          { id: 'r43', title: '기존 Claude Code 세션의 작업 내역을 읽어 업무와 기록으로 가져온다' },
          { id: 'r44', title: '검증 기록에 검증자가 실제로 본 코드 변경 번호를 남겨 구현 보고와 대조한다' },
        ] },
      ],
      later: [
        { id: 'r38', title: 'Codex용 지침을 같은 도구에 맞춘다', own_status: 'hold', note: 'Claude Code용을 먼저 만든다' },
        { id: 'r39', title: '세션이 끝나거나 압축되기 전에 인계 기록을 자동으로 남긴다', own_status: 'hold', note: '도구가 자리 잡은 뒤 검토' },
        { id: 'r40', title: '업무와 기록을 옵시디언 보관함에 마크다운으로 내보낸다', own_status: 'hold', note: '어떤 세션이든 파일만 읽고 이어받게 한다. 저장은 서버에 두고 한 방향으로 내보낸다' },
        { id: 'r41', title: 'Thread 서버를 실제 프로젝트에서 쓸 수 있게 배포한다', own_status: 'hold', note: '운영 배포는 별도 승인이 필요하다' },
        { id: 'r42', title: '같은 업무 한 건을 Intent와 Thread로 각각 수행해 비교한다', own_status: 'hold', note: '처음 온 기획자가 배포 가능 여부, 근거, 다음 담당자를 맞히는지로 비교' },
      ],
    });
    projects[0].milestones.slice(0, 3).forEach((m) => m.requirements.forEach((r) => {
      T({ id: 't' + r.id.slice(1) + '0', project_id: 'p0', requirement_id: r.id, title: r.title,
        status: 'doing', assignee_id: 'ai_claude', next_owner_id: 'ai_verifier',
        next_action: '실제 화면에서 정상 흐름과 영향이 큰 반례를 확인하고 결과를 남긴다',
        goal: projects[0].goal, done_criteria: [r.title],
        current_state: '구현은 끝났다. 개발 과정의 독립 검사(기능)는 16차에서 지장 0건이었다(핵심 규칙 기준). 이 업무의 제3자 기능 검증 기록과 실제 첫 사용자 검증은 아직 없다.', updated_at: ago(1) });
    }));
    T({ id: 't100', track: 'check', project_id: 'p0', requirement_id: 'r10', title: '첫 사용자 세 유형이 PC에서 직접 써 보게 한다',
      status: 'blocked', assignee_id: 'u_me', next_owner_id: 'u_me',
      next_action: '비개발자·개발자·AI 도구 첫 사용자를 한 명씩 정해, 목적만 알려 주고 PC에서 쓰게 한 뒤 첫 클릭과 헤맨 지점을 기록한다',
      blocked_reason: '실제 참가자를 확보하지 못했다. AI가 사용자 역할을 대신한 결과는 세지 않는다',
      goal: '설명 없이 쓸 수 있는지 실제 사람으로 확인한다',
      done_criteria: ['세 유형 모두 도움 없이 인계받은 업무과 근거를 찾고 다음 조치를 말했다', '첫 클릭·헤맨 지점·잘못 이해한 정보·도움 요청 여부가 기록되어 있다'],
      current_state: '미검증. 참가자가 정해지면 다시 시작한다.', updated_at: ago(1) });

    const records = [];
    // proof: 다른 사람이 다시 확인할 수 있는 근거(커밋 번호, 시험 실행 결과). 없으면 서술만 있는 기록이다.
    const R = (id, task_id, author_id, kind, outcome, body, evidence, v, h, proof) =>
      records.push({ id, task_id, author_id, kind, outcome, body, evidence: evidence || '', proof: proof || null, criteria_version: v, at: ago(h) });
    R('c20', 't1', 'ai_claude', 'impl', 'pass', '발송 시각 계산과 취소 예약 제외를 구현했다.', '시험 예약 40건 발송 기록', 1, 260);
    R('c21', 't1', 'ai_codex', 'func', 'pass', '두 시각 모두 한 번씩만 발송됐고 취소 예약에는 발송되지 않았다.', '시험 예약 40건 중 40건 정상, 취소 예약 6건 미발송 확인', 1, 250, { commit: '4be19a2', test_passed: 46, test_total: 46 });
    R('c22', 't1', 'u_new', 'field', 'pass', '강남점 실제 예약으로 3일간 확인했다.', '실제 예약 118건, 누락 0건', 1, 220);
    R('c23', 't1', 'u_dev', 'deploy', 'pass', '전 매장 운영에 배포했다.', '배포 기록 2026-11-19', 1, 200);
    R('c24', 't2', 'ai_claude', 'impl', 'pass', '알림톡 실패 응답을 받으면 문자로 다시 보내도록 구현했다.', '실패 응답 시험 15건', 1, 190);
    R('c25', 't2', 'ai_codex', 'func', 'pass', '실패 후 평균 22초 안에 문자가 발송됐고 중복 발송은 없었다.', '시험 15건 중 15건 정상', 1, 180, { commit: '9c03d7e', test_passed: 15, test_total: 15 });
    R('c26', 't2', 'u_new', 'field', 'pass', '알림톡 차단 고객 5명에게 실제로 문자가 도착했다.', '고객 5명 수신 확인', 1, 165);
    R('c27', 't2', 'u_dev', 'deploy', 'pass', '전 매장 운영에 배포했다.', '배포 기록 2026-11-22', 1, 150);
    R('c1', 't3', 'ai_claude', 'impl', 'pass', '변경 링크로 예약 시간을 바꾸는 흐름을 구현했다.', '변경 요청 시험 12건', 1, 50);
    R('c2', 't3', 'ai_codex', 'func', 'pass', '링크로 변경하고 확인 문자를 받는 흐름이 정상이다.', '시험 예약 8건 중 8건 변경 성공', 1, 46);
    R('c3', 't3', 'u_me', 'edit', null, '완료 조건을 바꿨다(1차 → 2차). 추가: 링크는 한 번만 쓸 수 있고 24시간 뒤 만료된다. 보안 검토 지적 반영.', '', 2, 30);
    R('c4', 't3', 'ai_claude', 'impl', 'pass', '링크 1회 사용과 24시간 만료를 추가로 구현했다.', '만료·재사용 시험 6건', 2, 20, { commit: 'e71f0b4', test_passed: null, test_total: null });
    R('c5', 't3', 'ai_codex', 'func', 'fail', '만료된 링크로 예약이 변경된다. 1회 사용 조건은 통과했다.', '만료 후 25시간 지난 링크 3건 중 3건이 동작(모두 거절되어야 정상). 사용한 링크 재사용 4건은 모두 거절됨.', 2, 5, { commit: 'e71f0b4', test_passed: 4, test_total: 7 });
    R('c6', 't4', 'ai_claude', 'note', null, '안내문 초안 v3을 작성했다. 점주가 자주 묻는 질문 3가지에 대한 답을 넣었다.', '', 1, 6);
    R('c7', 't4', 'u_jisu1', 'note', null, '문구와 레이아웃 검수 통과. 수정할 곳 없음.', '검수본: 안내문 초안 v3', 1, 3);
    R('c8', 't4', 'ai_claude', 'handoff', null, '한서윤 님에게 인계한다. 점주에게 직접 연락하는 일이라 발송은 사람이 맡는다.', '', 1, 2);
    R('c9', 't5', 'ai_claude', 'note', null, '매장별 위약금 기준을 조사했다. 기준이 통일되어 있지 않아 안내 금액을 정할 수 없다. 결정을 요청한다.', '14개 매장 조사표', 1, 9);
    R('c12', 't13', 'u_dev', 'handoff', null, '이하람 님에게 인계한다. 두 점주 모두 12월 둘째 주가 가능하다고 답했다. 날짜 확정 통화만 남았다.', '11월 26일 통화 메모', 1, 8);
    R('c13', 't10', 'u_jisu2', 'handoff', null, '한서윤 님에게 인계한다. 검수표 초안 7개 항목을 올렸다. 자동으로 바꿀 항목을 골라 주면 된다.', '검수표 초안', 1, 20);
    R('c14', 't12', 'ai_codex', 'note', null, '5단계 중 3단계(데이터 불러오기, 환불 차감, 부분취소 차감)를 구현했다.', '10월 데이터로 3단계까지 수작업 값과 일치', 1, 3);
    R('c15', 't20', 'ai_codex', 'impl', 'pass', '매일 05시 30분 수집을 구현했다.', '7일 연속 수집 기록', 1, 330);
    R('c16', 't20', 'u_dev', 'func', 'pass', '7일간 누락 없이 06시 전에 들어왔다.', '수집 기록 7일분', 1, 320);
    R('c17', 't20', 'u_jisu2', 'field', 'pass', '재무팀이 실제 마감에 사용했다.', '10월 마감 사용', 1, 310);
    R('c18', 't20', 'u_dev', 'deploy', 'pass', '운영에 배포했다.', '배포 기록 2026-11-12', 1, 300);
    R('c19', 't11', 'u_dev', 'handoff', null, '김지수(재무팀) 님에게 인계한다. 예외 6건 목록을 첨부했다.', '', 1, 12);

    Object.values(tasks).filter((t) => t.project_id === 'p0' && t.id !== 't100').forEach((t, i) =>
      R('c9' + i, t.id, 'ai_claude', 'impl', 'pass', '구현했다. 구현자의 자체 확인은 참고 자료이며 제3자 검증을 대신하지 않는다.', '자체 규칙 시험(test/core.test.js)', 1, 1, { commit: '2ec355d', test_passed: 13, test_total: 13 }));
    const materials = [
      { id: 'mt1', task_id: 't4', title: '점주 사전 인터뷰 요약', kind: '문서', summary: '점주 5명 인터뷰. 가장 많은 질문: 고객이 바꾼 예약은 어디서 보나, 변경 마감은 언제인가, 잘못 바꾸면 되돌릴 수 있나.', allowed: null },
      { id: 'mt2', task_id: 't4', title: '시범 매장 점주 연락처', kind: '연락처', summary: '강남점·판교점 점주 연락처.', allowed: ['u_me', 'u_dev', 'u_new'] },
      { id: 'mt3', task_id: 't4', title: '안내문 초안 v3', kind: '문서', summary: '점주용 1쪽 안내문. 변경 링크가 무엇인지, 고객이 바꾸면 매장에서 무엇이 보이는지 설명.', allowed: null },
      { id: 'mt4', task_id: 't5', title: '매장별 위약금 기준 조사표', kind: '표', summary: '14개 매장 중 11곳은 본사 표준(당일 취소 30%), 3곳은 자체 기준(10~50%).', allowed: null },
      { id: 'mt5', task_id: 't10', title: '10월 이중 집계 사례', kind: '표', summary: '부분취소 4건이 환불과 부분취소에 각각 한 번씩 집계됨. 차액 합계 312,000원.', allowed: null },
      { id: 'mt6', task_id: 't11', title: '11월 급여성 예외 6건', kind: '표', summary: '급여성 지급 예외 6건의 대상과 금액.', allowed: ['u_jisu2', 'u_dev'] },
      { id: 'mt7', task_id: 't13', title: '시범 매장 점주 연락처', kind: '연락처', summary: '강남점·판교점 점주 연락처.', allowed: ['u_me', 'u_dev', 'u_new'] },
    ];

    const agents = [
      { id: 'ai_claude', task_id: 't3', last_result: '만료 검사 수정 중. 시험 6건 중 4건 통과.', last_result_at: ago(0.7), last_polled_at: ago(0.04), connected: true, reachable: true },
      { id: 'ai_codex', task_id: 't12', last_result: '리포트 초안 5단계 중 3단계 통과.', last_result_at: ago(3), last_polled_at: ago(0.07), connected: false, reachable: false },
    ];

    const changes = [
      { id: 'g1', project_id: 'p1', task_id: 't3', text: '제3자 기능 검증 실패(현행 기준 2차)', actor_id: 'ai_codex', at: ago(5) },
      { id: 'g2', project_id: 'p1', task_id: 't4', text: '한서윤(제품기획팀) 님에게 인계', actor_id: 'ai_claude', at: ago(2) },
      { id: 'g3', project_id: 'p1', task_id: 't5', text: '막힘: 결정 요청', actor_id: 'ai_claude', at: ago(9) },
      { id: 'g4', project_id: 'p1', task_id: 't13', text: '이하람(매장운영팀) 님에게 인계', actor_id: 'u_dev', at: ago(8) },
      { id: 'g5', project_id: 'p2', task_id: 't10', text: '한서윤(제품기획팀) 님에게 인계', actor_id: 'u_jisu2', at: ago(20) },
      { id: 'g6', project_id: 'p2', task_id: 't12', text: 'Codex 연결 끊김. 현재 상태 확인 안 됨', actor_id: 'ai_codex', at: ago(0.07) },
      { id: 'g7', project_id: 'p2', task_id: 't11', text: '김지수(재무팀) 님에게 인계', actor_id: 'u_dev', at: ago(12) },
    ];

    // 완료한 시각은 사실로 적어 둔다(상태는 계산하지만, 언제 끝났는지는 뒤에 메모가 붙어도 바뀌면 안 된다).
    Object.values(tasks).forEach((t) => { if (t.status === 'done') t.done_at = t.updated_at; });
    const seen = {};
    Object.keys(users).forEach((id) => { seen[id] = ago(24); });
    return { users, projects, tasks, records, materials, agents, changes, seen, idem: {}, seq: 100 };
  }

  /* ───────────── 조회 도우미 ───────────── */
  const has = (o, k) => !!o && typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);
  // 요청 내용의 지문. 같은 키로 다른 내용이 왔는지 가릴 만큼이면 된다(보안용 아님).
  const crypto_free_hash = (str) => { let a = 0x811c9dc5, b = 0x01000193; for (let i = 0; i < str.length; i++) { a = Math.imul(a ^ str.charCodeAt(i), 16777619); b = Math.imul(b + str.charCodeAt(i), 2246822519) ^ (b >>> 13); } return str.length + ':' + (a >>> 0).toString(36) + (b >>> 0).toString(36); };
  // 저장하는 글에서 제어 문자를 뺀다. 한 줄 항목(제목, 다음 조치 등)은 줄바꿈도 받지 않고 한 줄로 합친다.
  const para = (v) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim() : '');
  const txt = (v) => para(v).replace(/\s*\n\s*/g, ' ');
  const ro = (w) => { const ch = w.charCodeAt(w.length - 1) - 0xac00; if (ch < 0 || ch > 11171) return '로'; const j = ch % 28; return j === 0 || j === 8 ? '로' : '으로'; };
  const err = (status, message, extra) => ({ status, body: Object.assign({ error: message }, extra || {}) });
  const ok = (body) => ({ status: 200, body });

  function pubUser(state, id) {
    const u = state.users[id];
    if (!u) return null;
    return { id: u.id, name: u.name, kind: u.kind, team: u.team };
  }
  const projectOf = (state, id) => state.projects.find((p) => p.id === id);
  const isMember = (state, pid, uid) => { const p = projectOf(state, pid); return !!p && p.members.includes(uid); };
  // 열람 권한: 프로젝트 구성원이면서, 제한 업무라면 지정된 사람만. 이름이 아니라 id로만 판단한다.
  function canSee(state, task, uid) {
    return !!task && isMember(state, task.project_id, uid) && (!task.restricted || task.restricted.includes(uid));
  }
  function findReq(state, rid) {
    for (const p of state.projects) {
      for (const m of p.milestones) for (const r of m.requirements) if (r.id === rid) return { project: p, milestone: m, req: r };
      for (const r of p.later) if (r.id === rid) return { project: p, milestone: null, req: r };
    }
    return null;
  }
  const tasksOfReq = (state, rid) => Object.values(state.tasks).filter((t) => t.requirement_id === rid);
  function reqStatus(state, req) {
    const ts = tasksOfReq(state, req.id);
    if (!ts.length) return req.own_status || 'todo';
    if (ts.every((t) => t.status === 'done')) return 'done';
    if (ts.some((t) => t.status === 'blocked')) return 'blocked';
    if (ts.every((t) => t.status === 'hold')) return 'hold';
    if (ts.some((t) => t.status === 'doing' || t.status === 'done')) return 'doing';
    return 'todo';
  }

  function proofView(pr) {
    if (!pr) return null;
    const out = {};
    if (pr.commit) out.commit = pr.commit;
    if (pr.test_total != null) { out.test_passed = pr.test_passed; out.test_total = pr.test_total; }
    return Object.keys(out).length ? out : null;
  }
  // 근거 수준: 다시 확인할 수 있는 근거가 있으면 checkable, 글로 적은 것뿐이면 stated, 아무것도 없으면 none.
  const evidenceLevel = (r) => (proofView(r.proof) ? 'checkable' : r.evidence ? 'stated' : 'none');

  // 만드는 업무는 네 단계를 모두 쓴다. 전달·조율 같은 업무는 다른 사람의 확인 한 단계만 쓴다.
  const eulCore = (w) => { const c = w.charCodeAt(w.length - 1); return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 ? '을' : '를'; };
  // 완료 처리는 업무 담당자와 프로젝트 책임자(구성원 목록의 첫 사람)만 할 수 있다.
  const projectOwner = (state, task) => { const p = state.projects.find((x) => x.id === task.project_id); return p ? (p.owner_id || p.members[0]) : null; };
  const mayComplete = (state, task, uid) => uid === task.assignee_id || uid === projectOwner(state, task);
  // 만드는 업무는 현행 기준의 구현 완료 보고가 있어야 완료할 수 있다.
  const implMissing = (st, task) => task.track !== 'check' && !st.some((x) => x.key === 'impl' && x.state === 'pass');
  // 시스템이 만드는 다음 조치 문구들. 이 모양이 아니면 사람이 쓴 것으로 보고 고치지 않는다.
  const SYS_NEXT = [/통과를 확인하고 업무를 완료 처리한다$/, /통과를 확인하고 남은 조치를 정한다$/, /에서 지적된 내용을 보완하고 (.+ )?다시 요청한다$/, /실패 원인을 확인하고 고친 뒤 다시 검증을 요청한다$/,
    /^다시 구현한 내용의 검증을 요청한다$/, /^구현 완료를 보고하고 제3자 기능 검증을 (다시 )?요청한다$/, /^바뀐 완료 조건을 반영해 구현 완료를 보고하고 제3자 기능 검증을 요청한다$/, /^현행 기준으로 제3자 (기능 검증을|검수를) 요청한다$/, /^제3자 (기능 검증을|검수를) 다시 요청한다$/];
  // 시스템이 써 둔 다음 조치를 지금 단계 상태(st)에 맞춰 다시 정한다. 사람이 직접 쓴 다음 조치와, 다른 사람에게 요청이 가 있는 동안의 문구는 건드리지 않는다(null).
  function sysNext(task, st) {
    if (task.status === 'done' || (task.decision && !task.decision.chosen) || task.next_owner_id !== task.assignee_id || !SYS_NEXT.some((re) => re.test(task.next_action))) return null;
    const f = st.find((x) => x.key === 'func'), bad = st.find((x) => x.state === 'fail' && x.key !== 'func');
    if (!f) return null;
    const noImpl = implMissing(st, task), e = eulCore(f.label);
    return noImpl ? (task.criteria_version > 1 && f.state === 'none' ? `바뀐 완료 조건을 반영해 구현 완료를 보고하고 ${f.label}${e} 요청한다` : `구현 완료를 보고하고 ${f.label}${e} ${f.state === 'none' ? '요청한다' : '다시 요청한다'}`)
      : f.state === 'fail' ? `${f.label}에서 지적된 내용을 보완하고 다시 요청한다`
      : f.state === 'redo' ? `${f.label}${e} 다시 요청한다`
      : f.state === 'none' ? `현행 기준으로 ${f.label}${e} 요청한다`
      : bad ? `${bad.label}에서 지적된 내용을 보완하고 ${bad.label}${eulCore(bad.label)} 다시 요청한다`
      : `${f.label} 통과를 확인하고 업무를 완료 처리한다`;
  }
  const stage_label = (defs, key) => (defs.find((d) => d.key === key) || {}).label || '검증';
  const stageDefs = (task) => (task.track === 'check' ? [Object.assign({}, STAGES[1], { label: '제3자 검수', pass: '검수 통과', fail: '반려', none: '미실시' })] : STAGES);
  const kindLabel = (task, kind) => { const d = stageDefs(task).find((x) => x.key === kind); return d ? (kind === 'impl' ? KINDS.impl : d.label) : KINDS[kind]; };
  // 이 업무를 맡아 한 사람들: 지금 담당자, 예전 담당자, 구현 완료를 보고한 사람. 이들은 제3자 검증·검수를 남길 수 없다.
  function didWork(state, task, uid) {
    return task.assignee_id === uid || (task.workers || []).includes(uid) || state.records.some((r) => r.task_id === task.id && r.kind === 'impl' && r.author_id === uid);
  }
  // 일을 넘기면 담당자가 바뀌고, 넘긴 사람은 '맡았던 사람'으로 남는다.
  function passWork(task, to) {
    if (task.assignee_id && task.assignee_id !== to && !(task.workers || []).includes(task.assignee_id)) task.workers = (task.workers || []).concat([task.assignee_id]);
    task.assignee_id = to;
  }
  const latestImplId = (state, task) => {
    const p = lastImplPos(state, task);
    return p >= 0 ? state.records[p].id : null;
  };
  // 순서는 저장된 차례로 판단한다. 같은 밀리초에 들어온 기록도 차례가 있다.
  const lastImplPos = (state, task) => { let p = -1; state.records.forEach((x, i) => { if (x.task_id === task.id && x.kind === 'impl' && x.criteria_version === task.criteria_version) p = i; }); return p; };
  function stagesOf(state, task) {
    const recs = state.records.filter((r) => r.task_id === task.id);
    const lastImpl = lastImplPos(state, task);
    return stageDefs(task).map((s) => {
      const mine = recs.filter((r) => r.kind === s.key).reverse();
      let cur = mine.find((r) => r.criteria_version === task.criteria_version) || null;
      let prev = mine.find((r) => r.criteria_version < task.criteria_version) || null;
      let why = '';
      if (cur && s.key !== 'impl' && state.records.indexOf(cur) < lastImpl) why = '구현이 다시 보고되어 이 결과는 효력이 없습니다. 다시 검증해야 합니다.';
      else if (cur && s.key === 'func' && didWork(state, task, cur.author_id)) why = '결과를 남긴 사람이 이 업무를 맡게 되어 이 결과는 효력이 없습니다. 맡지 않은 사람이 다시 남겨야 합니다.';
      if (why) { prev = cur; cur = null; }
      const st = cur ? cur.outcome : why ? 'redo' : 'none';
      const redoText = task.track === 'check' ? '재검수 필요' : '재검증 필요';
      const asked = s.key === (task.review_stage || 'func') && st !== 'pass' && task.handoff_kind === 'review' && task.next_owner_id && task.next_owner_id !== task.assignee_id && task.status !== 'done';
      return {
        requested_to: asked ? pubUser(state, task.next_owner_id) : null,
        key: s.key, label: s.label, state: st, text: st === 'redo' ? redoText : asked && st === 'none' ? '요청됨' : s[st],
        current: cur ? { record_id: cur.id, summary: cur.body.split(/(?<=[.。!?])\s/)[0].slice(0, 120), at: cur.at, by: pubUser(state, cur.author_id), evidence: cur.evidence, proof: proofView(cur.proof), evidence_level: evidenceLevel(cur) } : null,
        previous: prev ? { record_id: prev.id, at: prev.at, version: prev.criteria_version, text: s[prev.outcome], outcome: prev.outcome, void_reason: why } : null,
      };
    });
  }

  function taskSummary(state, t) {
    const fr = findReq(state, t.requirement_id);
    return {
      id: t.id, title: t.title, status: t.status,
      project: { id: fr.project.id, name: fr.project.name },
      milestone: fr.milestone ? { id: fr.milestone.id, title: fr.milestone.title } : null,
      requirement: { id: fr.req.id, title: fr.req.title },
      assignee: pubUser(state, t.assignee_id), next_owner: pubUser(state, t.next_owner_id),
      next_action: t.next_action, blocked_reason: t.blocked_reason, current_state: t.current_state,
      handoff_from: pubUser(state, t.handoff_from), handed_at: t.handed_at, handoff_kind: t.handoff_kind || 'work', review_stage: t.handoff_kind === 'review' ? (t.review_stage || 'func') : null, updated_at: t.updated_at,
      criteria_version: t.criteria_version,
      stages: stagesOf(state, t).map((s) => ({ key: s.key, label: s.label, state: s.state, text: s.text, previous: s.previous && { version: s.previous.version, text: s.previous.text, void_reason: s.previous.void_reason } })),
      decision_open: !!(t.decision && !t.decision.chosen), track: t.track,
      failing: stagesOf(state, t).filter((x) => x.state === 'fail').map((x) => `${x.label} ${x.text.replace(/^배포 /, '')}`),
      redo: stagesOf(state, t).filter((x) => x.state === 'redo').map((x) => `${x.label} ${x.text}`),
    };
  }

  function taskDetail(state, t, uid) {
    const base = taskSummary(state, t);
    const d = t.decision;
    return Object.assign(base, {
      goal: t.goal, done_criteria: t.done_criteria.slice(), rev: t.rev,
      state_at: t.state_at || null, records_after_state: t.state_at ? state.records.filter((r) => r.task_id === t.id && r.at > t.state_at && r.kind !== 'edit').length : 0,
      can_complete: mayComplete(state, t, uid) && t.status !== 'done' && !(t.decision && !t.decision.chosen) && stagesOf(state, t).some((x) => x.key === 'func' && x.state === 'pass') && !stagesOf(state, t).some((x) => x.state === 'fail') && !implMissing(stagesOf(state, t), t),
      may_complete: mayComplete(state, t, uid), project_owner: pubUser(state, projectOwner(state, t)),
      latest_impl: latestImplId(state, t),
      // 완료 조건을 지금 바꾸면 시스템이 다시 쓸 다음 조치(저장 전 안내용). 다시 쓰지 않으면 null.
      next_if_criteria_change: (() => { const nt = Object.assign({}, t, { criteria_version: t.criteria_version + 1 }); const na = sysNext(nt, stagesOf(state, nt)); return na && na !== t.next_action ? na : null; })(),
      criteria_log: t.criteria_log.map((c) => ({ version: c.version, items: c.items.slice(), at: c.at, by: pubUser(state, c.by) })),
      rationale: t.rationale.map((r) => {
        // 근거가 가리키는 자료를 볼 수 없으면 연결만 뺀다.
        let ref = r.ref || null;
        if (ref && ref.type === 'material') {
          const m = state.materials.find((x) => x.id === ref.id);
          if (!m || (m.allowed && !m.allowed.includes(uid))) ref = null;
        }
        return { text: r.text, ref };
      }),
      materials: state.materials.filter((m) => m.task_id === t.id && (!m.allowed || m.allowed.includes(uid))).map((m) => ({
        id: m.id, title: m.title, kind: m.kind, summary: m.summary,
        readers: m.allowed ? m.allowed.map((id) => pubUser(state, id)) : null,
      })),
      decision: d ? {
        question: d.question, why: d.why, owner: pubUser(state, d.owner_id), requested_by: pubUser(state, d.requested_by),
        requested_at: d.requested_at, recommended: d.recommended, chosen: d.chosen, chosen_at: d.chosen_at,
        options: d.options.map((o) => ({ id: o.id, label: o.label, effect: o.effect, next_action: o.next_action, next_owner: pubUser(state, o.next_owner_id) })),
        can_decide: d.owner_id === uid && !d.chosen,
      } : null,
      stages: stagesOf(state, t),
      records: state.records.filter((r) => r.task_id === t.id).sort((a, b) => (a.at < b.at ? 1 : -1)).map((r) => ({
        void: r.criteria_version === t.criteria_version && ['func', 'field', 'deploy'].includes(r.kind) && stageDefs(t).some((x) => x.key === r.kind)
          && (state.records.indexOf(r) < lastImplPos(state, t) || (r.kind === 'func' && didWork(state, t, r.author_id))),
        id: r.id, kind: r.kind, kind_label: kindLabel(t, r.kind), is_stage: stageDefs(t).some((x) => x.key === r.kind), outcome: r.outcome, body: r.body, evidence: r.evidence, proof: proofView(r.proof), evidence_level: evidenceLevel(r),
        criteria_version: r.criteria_version, is_current_criteria: r.criteria_version === t.criteria_version,
        at: r.at, author: pubUser(state, r.author_id),
      })),
      did_work: projectOf(state, t.project_id).members.filter((id) => didWork(state, t, id)),
      members: projectOf(state, t.project_id).members.filter((id) => !t.restricted || t.restricted.includes(id)).map((id) => pubUser(state, id)),
      restricted: !!t.restricted,
    });
  }

  function progressOf(state, p) {
    let done = 0, total = 0;
    const milestones = p.milestones.map((m) => {
      const sts = m.requirements.map((r) => reqStatus(state, r));
      const d = sts.filter((s) => s === 'done').length;
      done += d; total += sts.length;
      return { id: m.id, title: m.title, done: d, total: sts.length };
    });
    let seen = false;
    milestones.forEach((m) => {
      if (m.done === m.total) m.state = 'done';
      else if (!seen) { m.state = 'current'; seen = true; } else m.state = 'upcoming';
    });
    return { done, total, milestones, later_count: p.later.length };
  }

  /* ───────────── 화면별 조회 ───────────── */
  function home(state, uid) {
    const visible = Object.values(state.tasks).filter((t) => canSee(state, t, uid));
    const decisions = visible.filter((t) => t.decision && !t.decision.chosen && t.decision.owner_id === uid);
    const decIds = new Set(decisions.map((t) => t.id));
    const handoffs = visible.filter((t) => t.next_owner_id === uid && t.status !== 'done' && !decIds.has(t.id))
      .sort((a, b) => ((a.handed_at || a.updated_at) < (b.handed_at || b.updated_at) ? 1 : -1));
    const projects = state.projects.filter((p) => p.members.includes(uid)).map((p) => {
      const reqs = p.milestones.flatMap((m) => m.requirements);
      return {
        id: p.id, name: p.name, goal: p.goal, start: p.start, finish: p.finish, progress: progressOf(state, p),
        blocked: reqs.filter((r) => reqStatus(state, r) === 'blocked').length,
        doing: reqs.filter((r) => reqStatus(state, r) === 'doing').map((r) => r.title),
        changes: state.changes.filter((c) => c.project_id === p.id && canSee(state, state.tasks[c.task_id], uid))
          .sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 3)
          .map((c) => ({ id: c.id, task_id: c.task_id, task_title: state.tasks[c.task_id].title, text: c.text, actor: pubUser(state, c.actor_id), at: c.at })),
      };
    });
    const seenAt = (state.seen && state.seen[uid]) || null;
    const feed = state.changes.filter((c) => canSee(state, state.tasks[c.task_id], uid) && c.actor_id !== uid)
      .sort((a, b) => (a.at < b.at ? 1 : -1));
    const fresh = seenAt ? feed.filter((c) => c.at > seenAt) : feed.slice(0, 5);
    const since = {
      at: seenAt, total: fresh.length,
      until: fresh.length ? fresh[0].at : seenAt,
      changes: fresh.map((c) => ({ id: c.id, task_id: c.task_id, task_title: state.tasks[c.task_id].title,
        project: { id: c.project_id, name: projectOf(state, c.project_id).name }, text: c.text, actor: pubUser(state, c.actor_id), at: c.at })),
    };
    return ok({
      me: pubUser(state, uid), since,
      decisions: decisions.map((t) => Object.assign(taskSummary(state, t), {
        question: t.decision.question, why: t.decision.why, option_count: t.decision.options.length,
        requested_by: pubUser(state, t.decision.requested_by), requested_at: t.decision.requested_at,
      })),
      handoffs: handoffs.map((t) => taskSummary(state, t)),
      projects,
    });
  }

  function projectView(state, uid, pid) {
    const p = projectOf(state, pid);
    if (!p || !p.members.includes(uid)) return err(404, '프로젝트를 찾을 수 없습니다.');
    const reqView = (r) => {
      const ts = tasksOfReq(state, r.id).filter((t) => canSee(state, t, uid));
      // 요구사항 상태는 구성원 모두에게 사실대로 보인다. 볼 수 없는 업무는 내용 없이 건수만 알린다.
      // 요구사항 단위로 본 검증 단계: 볼 수 있는 업무들의 단계를 합친다. 한 건이라도 실패면 실패, 모두 통과여야 통과.
      const stages = ['impl', 'func', 'field', 'deploy'].map((key) => {
        const sts = ts.map((t) => stagesOf(state, t).find((x) => x.key === key)).filter(Boolean).map((x) => x.state);
        const state1 = !sts.length ? 'na' : sts.includes('fail') ? 'fail' : sts.includes('redo') ? 'redo' : sts.every((x) => x === 'pass') ? 'pass' : sts.includes('pass') ? 'part' : 'none';
        return { key, state: state1 };
      });
      const st = reqStatus(state, r);
      const doneAt = st === 'done' ? ts.map((t) => { return t.done_at || t.updated_at; }).sort().pop() || null : null;
      return { id: r.id, title: r.title, status: st, note: r.note || '', stages, done_at: doneAt, tasks: ts.map((t) => taskSummary(state, t)), hidden_tasks: tasksOfReq(state, r.id).length - ts.length };
    };
    // 완성 예상: 최근 14일 동안 완료된 요구사항 수로 속도를 잰다. 근거를 함께 돌려주고, 자료가 없으면 예상하지 않는다.
    const milestonesV = p.milestones.map((m) => ({ id: m.id, title: m.title, requirements: m.requirements.map(reqView) }));
    const allR = milestonesV.flatMap((m) => m.requirements), nowMs = Date.now(), DAYS = 14;
    const recent = allR.filter((r) => r.done_at && nowMs - Date.parse(r.done_at) <= DAYS * 864e5).length;
    const remain = allR.filter((r) => r.status !== 'done').length;
    const pace = { window_days: DAYS, done_recent: recent, remaining: remain, eta_days: recent && remain ? Math.ceil(remain / (recent / DAYS)) : null,
      blocked: allR.filter((r) => r.status === 'blocked').length, hold: allR.filter((r) => r.status === 'hold').length };
    return ok({
      id: p.id, name: p.name, goal: p.goal, start: p.start, finish: p.finish, progress: progressOf(state, p),
      members: p.members.map((id) => pubUser(state, id)),
      milestones: milestonesV, pace,
      later: p.later.map(reqView),
    });
  }

  function search(state, uid, q) {
    q = String(q || '').trim().toLowerCase();
    if (!q) return ok({ q: '', results: [] });
    const snip = (text) => {
      const i = text.toLowerCase().indexOf(q);
      if (i < 0) return null;
      let s = Math.max(0, i - 24);
      if (s > 0) { const sp = text.indexOf(' ', s); if (sp >= 0 && sp < i) s = sp + 1; } // 낱말 중간에서 시작하지 않는다
      return (s > 0 ? '…' : '') + text.slice(s, i + q.length + 40) + (i + q.length + 40 < text.length ? '…' : '');
    };
    const results = [];
    Object.values(state.tasks).filter((t) => canSee(state, t, uid)).forEach((t) => {
      const hits = [];
      const fr = findReq(state, t.requirement_id);
      [['제목', t.title], ['상위 요구사항', fr.req.title], ['다음 조치', t.next_action], ['진행 상황', t.current_state], ['막힘 사유', t.blocked_reason], ['완료 조건', t.done_criteria.join(' / ')]]
        .forEach(([label, text]) => { const s = text && snip(text); if (s) hits.push({ where: label, text: s }); });
      state.records.filter((r) => r.task_id === t.id).forEach((r) => {
        const s = snip(r.body + ' ' + r.evidence);
        if (s) hits.push({ where: KINDS[r.kind], text: s });
      });
      if (hits.length) {
        results.push(Object.assign(taskSummary(state, t), {
          hits: hits.slice(0, 3),
          verify_count: state.records.filter((r) => r.task_id === t.id && ['impl', 'func', 'field', 'deploy'].includes(r.kind)).length,
        }));
      }
    });
    return ok({ q, results });
  }

  function agentsView(state, uid) {
    return ok({
      agents: state.agents.filter((a) => canSee(state, state.tasks[a.task_id], uid)).map((a) => ({
        agent: pubUser(state, a.id), task: taskSummary(state, state.tasks[a.task_id]),
        connected: a.connected, state_text: a.connected ? '연결됨' : '확인 안 됨',
        last_result: a.last_result, last_result_at: a.last_result_at, last_polled_at: a.last_polled_at,
      })),
    });
  }

  /* ───────────── 변경 ───────────── */
  // 번호는 하나의 일련번호를 쓰되, 이미 있는 id(처음부터 들어 있던 업무·기록 포함)와는 겹치지 않게 건너뛴다.
  const nextId = (state, prefix) => {
    for (;;) {
      const id = prefix + (++state.seq);
      if (prefix === 't' ? !has(state.tasks, id) : prefix === 'c' ? !state.records.some((r) => r.id === id) : true) return id;
    }
  };
  function logChange(state, task, text, actor, now) {
    state.changes.push({ id: nextId(state, 'g'), project_id: task.project_id, task_id: task.id, text, actor_id: actor, at: now });
  }
  const nameOf = (state, id) => { const u = state.users[id]; return u ? `${u.name}(${u.team})` : '없음'; };

  function addRecord(state, uid, task, body, now) {
    if (!body || typeof body !== 'object') return err(422, '기록 내용이 올바르지 않습니다.');
    const kind = body.kind;
    const text = para(body.body);
    const evidence = txt(body.evidence);
    let outcome = body.outcome;
    const me = state.users[uid];
    const defs = stageDefs(task);
    if (kind !== 'note' && !defs.some((d) => d.key === kind)) return err(422, '기록 종류를 선택해 주세요.');
    // 검증 결과는 기록하는 사람이 본 완료 조건 기준으로만 남긴다.
    if (kind !== 'note' && body.criteria_version !== task.criteria_version) {
      return err(409, `완료 조건이 바뀌었습니다(현행 기준 ${task.criteria_version}차). 새 완료 조건을 확인한 뒤 다시 저장해 주세요.`, { task: taskDetail(state, task, uid) });
    }
    if (!text) return err(422, '내용을 입력해 주세요.');
    if (text.length > 2000 || evidence.length > 2000) return err(422, '내용과 근거는 각각 2,000자까지 입력할 수 있습니다.');
    if (kind === 'note') outcome = null;
    else if (kind === 'impl') { if (outcome === 'fail') return err(422, '구현 완료 보고에는 실패 결과를 남길 수 없습니다. 메모로 남겨 주세요.'); outcome = 'pass'; }
    else if (!['pass', 'fail'].includes(outcome)) return err(422, '결과(통과 또는 실패)를 선택해 주세요.');
    let proof = null;
    if (body.proof != null && (typeof body.proof !== 'object' || Array.isArray(body.proof))) return err(422, '근거 형식이 올바르지 않습니다.');
    const pin = body.proof || {};
    if (pin.commit != null && typeof pin.commit !== 'string') return err(422, '커밋 번호는 7~40자의 16진수로 적어 주세요. 예: 2ec355d');
    const commit = txt(pin.commit).toLowerCase();
    const given = (v) => v !== undefined && v !== null && v !== '';
    const hasTest = given(pin.test_total) || given(pin.test_passed);
    if (commit && !/^[0-9a-f]{7,40}$/.test(commit)) return err(422, '커밋 번호는 7~40자의 16진수로 적어 주세요. 예: 2ec355d');
    if (hasTest) {
      const tp = pin.test_passed, tt = pin.test_total;
      if (typeof tp !== 'number' || typeof tt !== 'number' || !Number.isInteger(tp) || !Number.isInteger(tt) || tt < 1 || tp < 0 || tp > tt || tt > 1e6) return err(422, '시험 결과는 통과한 건수와 전체 건수를 숫자로 적어 주세요. 통과한 건수는 전체 건수보다 클 수 없습니다.');
      if (outcome === 'pass' && tp < tt) return err(422, `시험 ${tt}건 중 ${tp}건만 통과했습니다. 모두 통과하지 않았으면 결과를 통과로 남길 수 없습니다.`);
      proof = { commit: commit || null, test_passed: tp, test_total: tt };
    } else if (commit) proof = { commit, test_passed: null, test_total: null };
    if (['func', 'field'].includes(kind) && !evidence && !proof) return err(422, '검증 결과에는 확인한 근거를 적어 주세요.');
    // 검증·배포 결과는 기록하는 사람이 본 구현 보고에 대해서만 남긴다. 그 사이 구현이 다시 보고됐으면 받지 않는다.
    if (['func', 'field', 'deploy'].includes(kind) && (body.seen_impl || null) !== latestImplId(state, task)) {
      return err(409, '구현이 다시 보고되었습니다. 최신 구현을 확인한 뒤 다시 저장해 주세요.', { task: taskDetail(state, task, uid) });
    }
    if (kind === 'func') {
      if (didWork(state, task, uid)) return err(422, `이 업무를 맡아 한 사람은 ‘${defs.find((d) => d.key === 'func').label}’ 결과를 남길 수 없습니다. 맡지 않은 다른 사람이 남겨야 합니다.`);
    }
    if (kind === 'field' && me.kind === 'ai') return err(422, '실사용자 검증은 실제 사용자가 확인한 결과만 남길 수 있습니다.');
    if (kind === 'deploy' && me.kind === 'ai') return err(422, '운영 배포 결과는 사람이 남겨야 합니다.');
    // 결과를 남기면서 다음 사람에게 넘길 수 있다.
    let ho = null;
    if (body.handoff != null) {
      if (typeof body.handoff !== 'object') return err(422, '인계 내용이 올바르지 않습니다.');
      if (task.status === 'done') return err(422, '완료된 업무는 인계할 수 없습니다. 기록만 작성하거나, 수정에서 상태를 먼저 변경해 주세요.');
      // 넘기기는 다음 담당자를 바꾸므로, 그 사이 다른 사람이 업무를 바꿨으면 덮어쓰지 않는다.
      if (body.rev !== task.rev) return err(409, '다른 사람이 먼저 이 업무를 변경했습니다. 최신 내용을 확인한 뒤 다시 저장해 주세요.', { task: taskDetail(state, task, uid) });
      const to = body.handoff.next_owner_id, act = txt(body.handoff.next_action), purpose = body.handoff.purpose;
      if (!['work', 'review'].includes(purpose)) return err(422, '인계 목적을 선택해 주세요.');
      if (!has(state.users, to) || !canSee(state, task, to)) return err(422, '이 업무를 열람할 수 있는 구성원에게만 인계할 수 있습니다.');
      if (!act) return err(422, '인계 후 조치를 적어 주세요.');
      if (act.length > 500) return err(422, '다음 조치는 500자까지 입력할 수 있습니다.');
      // 요청하는 단계: 기본은 제3자 단계. 뒤 단계(실사용자 검증·운영 배포)가 실패했을 때는 그 단계를 다시 요청할 수 있다.
      const rs = purpose === 'review' && body.handoff.stage != null ? body.handoff.stage : 'func';
      if (purpose === 'review' && !defs.some((d) => d.key === rs && d.key !== 'impl')) return err(422, '요청할 단계가 올바르지 않습니다.');
      if (purpose === 'review' && rs === 'func' && didWork(state, task, to)) return err(422, '이 업무를 맡았던 사람에게는 검수를 요청할 수 없습니다. 맡지 않은 다른 사람을 선택해 주세요.');
      if (purpose === 'review' && rs !== 'func' && (state.users[to].kind === 'ai' || to === uid)) return err(422, '실사용자 검증과 운영 배포는 다른 사람(AI 제외)에게만 요청할 수 있습니다.');
      ho = { to, act, purpose, stage: rs };
    }
    const voids = kind === 'impl' ? stagesOf(state, task).filter((x) => x.key !== 'impl' && ['pass', 'fail'].includes(x.state)).map((x) => x.label) : [];
    const rec = { id: nextId(state, 'c'), task_id: task.id, author_id: uid, kind: kind === 'note' && ho ? (ho.purpose === 'review' ? 'review_req' : 'handoff') : kind, outcome, body: text, evidence, proof, criteria_version: task.criteria_version, at: now };
    state.records.push(rec);
    task.updated_at = now; task.rev += 1;
    const stage = defs.find((s) => s.key === kind);
    // 완료된 업무에 현행 기준의 검증 실패가 들어오면 완료를 풀고 담당자에게 돌려보낸다.
    let reopened = false;
    if (task.status === 'done' && (kind === 'impl' || (['func', 'field', 'deploy'].includes(kind) && outcome === 'fail'))) {
      reopened = true;
      task.status = 'doing'; task.done_at = null; task.next_owner_id = task.assignee_id;
      task.next_action = kind === 'impl' ? '다시 구현한 내용의 검증을 요청한다' : `${stage.label} 실패 원인을 확인하고 고친 뒤 다시 검증을 요청한다`;
      task.current_state = kind === 'impl' ? '완료 후 구현이 다시 보고되어 다시 열렸다. 이전 검증 결과는 효력이 없다.' : `완료 후 ${stage.label}에서 실패해 다시 열렸다.`;
      task.handoff_from = uid; task.handed_at = now; task.handoff_kind = 'reopen'; task.state_at = now;
    }
    let returned = false;
    // 요청받은 뒤 단계(실사용자 검증·운영 배포)의 결과를 남기면 업무 담당자에게 돌아간다.
    if (!ho && !reopened && ['field', 'deploy'].includes(kind) && task.handoff_kind === 'review' && task.next_owner_id === uid
      && task.assignee_id && task.assignee_id !== uid && task.status !== 'done' && !(task.decision && !task.decision.chosen)) {
      returned = true;
      task.next_owner_id = task.assignee_id; task.handoff_from = uid; task.handed_at = now; task.handoff_kind = outcome === 'pass' ? 'result' : 'fail';
      const stz = stagesOf(state, task), fz = stz.find((x) => x.key === 'func');
      task.next_action = outcome !== 'pass' ? `${stage.label}에서 지적된 내용을 보완하고 ${stage.label}${eulCore(stage.label)} 다시 요청한다`
        : fz && fz.state === 'pass' && !implMissing(stz, task) && !stz.some((x) => x.state === 'fail' || x.state === 'redo') ? `${fz.label} 통과를 확인하고 업무를 완료 처리한다` : `${stage.label} 통과를 확인하고 남은 조치를 정한다`;
    } else if (!ho && !reopened && kind === 'func' && task.assignee_id && task.assignee_id !== uid && task.status !== 'done' && !(task.decision && !task.decision.chosen)) {
      returned = true;
      task.next_owner_id = task.assignee_id; task.handoff_from = uid; task.handed_at = now; task.handoff_kind = 'result';
      task.next_action = outcome === 'pass' ? `${stage.label} 통과를 확인하고 업무를 완료 처리한다` : `${stage.label}에서 지적된 내용을 보완하고 다시 요청한다`;
    }
    if (ho && !reopened) {
      task.handoff_kind = ho.purpose;
      if (ho.purpose === 'review' && ho.stage !== 'func') task.review_stage = ho.stage; else delete task.review_stage;
      task.next_owner_id = ho.to; task.next_action = ho.act; task.handoff_from = uid; task.handed_at = now;
      if (ho.purpose === 'work') passWork(task, ho.to);
      if (task.status === 'todo') task.status = 'doing';
    }
    // 사람이 알아야 할 변화만 변경 목록에 올린다. 단순 메모는 업무 안에만 남는다.
    const moved = ho && !reopened ? (ho.purpose === 'work' ? `${nameOf(state, ho.to)} 님에게 인계` : `${nameOf(state, ho.to)} 님에게 ${ho.stage !== 'func' ? stage_label(defs, ho.stage) : task.track === 'check' ? '검수' : '검증'} 요청`) : returned ? `${nameOf(state, task.assignee_id)} 님에게 결과 회신` : '';
    const what = [stage ? `${stage.label}: ${stage[outcome]}` : '', reopened ? '완료가 풀림' : '', moved].filter(Boolean).join('. ');
    if (what) logChange(state, task, what, uid, now);
    const ag = state.agents.find((a) => a.id === uid && a.task_id === task.id);
    if (ag) { ag.last_result = text; ag.last_result_at = now; ag.last_polled_at = now; ag.connected = true; }
    return ok({
      saved: { record_id: rec.id, kept: kind === 'note' && !ho && task.status !== 'done' && !!task.next_owner_id, summary: (kind === 'impl' ? '구현 완료 보고가 기록되었습니다.' : stage ? `${stage.label} 결과가 ‘${stage[outcome]}’${ro(stage[outcome])} 기록되었습니다.` : '기록 1건이 추가되었습니다.') + (reopened ? ' 업무가 완료에서 진행 중으로 돌아갔습니다.' : '') + (returned ? ` 다음 조치 담당자가 업무 담당자 ${nameOf(state, task.assignee_id)} 님으로 변경되었습니다.` : '') + (ho && !reopened ? (ho.purpose === 'work' ? ` 업무 담당자와 다음 조치 담당자가 모두 ${nameOf(state, ho.to)} 님으로 변경되었습니다.` : ` ${nameOf(state, ho.to)} 님에게 ${ho.stage !== 'func' ? stage_label(defs, ho.stage) + eulCore(stage_label(defs, ho.stage)) : task.track === 'check' ? '검수를' : '검증을'} 요청했습니다.`) : '') },
      task: taskDetail(state, task, uid),
    });
  }

  function editTask(state, uid, task, body, now) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return err(422, '수정할 항목이 올바르지 않습니다.');
    if (body.rev !== task.rev) {
      return err(409, '다른 사람이 먼저 이 업무를 바꿨습니다. 최신 내용을 확인한 뒤 다시 수정해 주세요.', { task: taskDetail(state, task, uid) });
    }
    const fields = body.fields;
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return err(422, '수정할 항목이 올바르지 않습니다.');
    const patch = {};
    for (const k of Object.keys(EDITABLE)) if (has(fields, k)) patch[k] = fields[k];
    const str = txt;
    const next = Object.assign({}, task);
    if ('title' in patch) { next.title = str(patch.title); if (!next.title) return err(422, '제목을 입력해 주세요.'); if (next.title.length > 200) return err(422, '제목은 200자까지 입력할 수 있습니다.'); }
    if ('status' in patch) { if (!has(STATUS, patch.status)) return err(422, '상태를 선택해 주세요.'); next.status = patch.status; }
    if ('next_owner_id' in patch) {
      const id = patch.next_owner_id || null;
      if (id && !has(state.users, id)) return err(422, '다음 조치 담당자를 찾을 수 없습니다.');
      if (id && !(isMember(state, task.project_id, id) && (!task.restricted || task.restricted.includes(id)))) return err(422, '이 업무를 볼 수 있는 구성원만 다음 담당자로 지정할 수 있습니다.');
      next.next_owner_id = id;
    }
    if ('next_action' in patch) next.next_action = str(patch.next_action);
    if ('blocked_reason' in patch) next.blocked_reason = str(patch.blocked_reason);
    if ('current_state' in patch) next.current_state = str(patch.current_state);
    if (next.next_action.length > 500 || next.blocked_reason.length > 500) return err(422, '다음 조치와 이유는 각각 500자까지 입력할 수 있습니다.');
    if (next.current_state.length > 2000) return err(422, '진행 상황은 2,000자까지 입력할 수 있습니다.');
    if ('done_criteria' in patch) {
      if (!Array.isArray(patch.done_criteria)) return err(422, '완료 조건 형식이 올바르지 않습니다.');
      next.done_criteria = patch.done_criteria.map(str).filter(Boolean);
      if (!next.done_criteria.length) return err(422, '완료 조건을 한 줄 이상 적어 주세요.');
      if (next.done_criteria.length > 20 || next.done_criteria.some((x) => x.length > 300)) return err(422, '완료 조건은 20줄까지, 한 줄에 300자까지 입력할 수 있습니다.');
    }
    if (['blocked', 'hold'].includes(next.status) && !next.blocked_reason) return err(422, `${STATUS[next.status]} 상태에는 이유를 적어 주세요.`);
    if (!['blocked', 'hold'].includes(next.status)) next.blocked_reason = '';
    if (next.status !== 'done' && !next.next_action) return err(422, '다음 조치를 적어 주세요.');
    if (next.status !== 'done' && !next.next_owner_id) return err(422, '다음 조치 담당자를 지정해 주세요.');
    if (next.status === 'done' && task.status === 'done' && (next.next_owner_id !== task.next_owner_id || next.next_action !== task.next_action)) {
      return err(422, '완료된 업무는 인계할 수 없습니다. 상태를 먼저 변경해 주세요.');
    }
    const criteriaChanged = JSON.stringify(next.done_criteria) !== JSON.stringify(task.done_criteria);
    if (next.status === 'done' && task.status !== 'done') {
      if (!mayComplete(state, task, uid)) return err(422, `완료 처리는 업무 담당자와 프로젝트 책임자(${nameOf(state, projectOwner(state, task))})만 할 수 있습니다.`);
      if (task.decision && !task.decision.chosen) return err(422, '결정 대기 중인 업무는 완료로 바꿀 수 없습니다. 결정이 먼저 내려져야 합니다.');
      if (next.next_owner_id !== task.next_owner_id) return err(422, '완료로 바꾸면서 다음 조치 담당자를 함께 바꿀 수 없습니다. 따로 저장해 주세요.');
    }
    if (next.status === 'done' && (task.status !== 'done' || criteriaChanged)) {
      if (criteriaChanged) return err(422, '완료 조건을 바꾸면 새 기준으로 다시 검증해야 합니다. 상태를 진행 중으로 함께 바꿔 주세요.');
      const st = stagesOf(state, task), func = st.find((s) => s.key === 'func'), bad = st.find((s) => s.state === 'fail');
      if (bad) return err(422, `현행 기준에서 ‘${bad.label}’ 결과가 ‘${bad.text}’입니다. 이 결과가 바뀌기 전에는 완료로 바꿀 수 없습니다.`);
      if (func.state !== 'pass') return err(422, `‘${func.label}’ 단계가 통과해야 완료로 바꿀 수 있습니다. 이 업무를 맡지 않은 사람이 결과를 남겨야 합니다.`);
      if (implMissing(st, task)) return err(422, `현행 기준의 구현 완료 보고가 없습니다. 구현 완료를 보고하고 ‘${func.label}’${eulCore(func.label)} 받은 뒤 완료로 바꿀 수 있습니다.`);
    }
    const show = (k, v) => (k === 'status' ? STATUS[v] : k === 'next_owner_id' ? nameOf(state, v) : k === 'done_criteria' ? v.join(' / ') : v || '(비어 있음)');
    const changes = [];
    for (const k of Object.keys(EDITABLE)) {
      const label = k === 'blocked_reason' && (next.status === 'hold' || (task.status === 'hold' && next.status !== 'blocked')) ? '보류 사유' : EDITABLE[k];
      if (JSON.stringify(next[k]) !== JSON.stringify(task[k])) changes.push({ field: k, label, from: show(k, task[k]), to: show(k, next[k]) });
    }
    if (next.status === 'done' && task.status !== 'done') { for (let i = changes.length - 1; i >= 0; i--) if (['next_action', 'next_owner_id'].includes(changes[i].field)) changes.splice(i, 1); }
    if (!changes.length) return ok({ saved: { summary: '바뀐 항목이 없어 저장하지 않았습니다.', changes: [] }, task: taskDetail(state, task, uid) });
    if (next.status === 'done' && task.status !== 'done') { next.next_owner_id = null; next.next_action = ''; } // 완료된 업무에는 다음 조치가 없다
    if (next.status === 'done' && task.status !== 'done' && next.current_state === task.current_state) next.current_state = '완료 처리되었다.';
    if (next.current_state !== task.current_state) next.state_at = now;
    const moved0 = next.next_owner_id !== task.next_owner_id && next.next_owner_id;
    if (moved0) next.handoff_kind = 'work';
    if (moved0) { next.handoff_from = uid; next.handed_at = now; next.workers = (task.workers || []).slice(); passWork(next, next.next_owner_id); }
    if (criteriaChanged) {
      next.criteria_version = task.criteria_version + 1;
      next.criteria_log = task.criteria_log.concat([{ version: next.criteria_version, items: next.done_criteria.slice(), at: now, by: uid }]);
    }
    if (next.assignee_id !== task.assignee_id) changes.push({ field: 'assignee_id', label: '업무 담당자', from: nameOf(state, task.assignee_id), to: nameOf(state, next.assignee_id) });
    Object.assign(task, next, { rev: task.rev + 1, done_at: next.status === 'done' ? (task.status === 'done' ? task.done_at || task.updated_at : now) : null, updated_at: now });
    state.records.push({
      id: nextId(state, 'c'), task_id: task.id, author_id: uid, kind: 'edit', outcome: null,
      body: changes.map((c) => `${c.label}: ${c.from} → ${c.to}`).join('\n') + (criteriaChanged ? '\n완료 조건이 바뀌어 지금까지의 검증 결과는 종전 기준으로 남습니다.' : ''),
      evidence: '', criteria_version: task.criteria_version, at: now,
    });
    const moved = changes.some((c) => c.field === 'next_owner_id') && task.next_owner_id;
    const st = changes.find((c) => c.field === 'status');
    const rest = changes.filter((c) => !['status', 'current_state', 'assignee_id', 'next_owner_id'].includes(c.field)).map((c) => c.label);
    const what = [moved ? `${nameOf(state, task.next_owner_id)} 님에게 인계` : '', st ? `상태: ${st.to}` : '', rest.length ? rest.join(', ') + ' 변경' : ''].filter(Boolean).join('. ');
    if (what) logChange(state, task, what, uid, now);
    const edited = changes.length;
    // 저장 전에 알린 것을 저장 후에도 그대로 적는다: 완료 조건이 바뀌면 이전 결과는 종전 기준으로 남는다.
    if (criteriaChanged && task.track !== 'check') changes.push({ field: 'criteria_impl', label: '구현 단계', from: '', to: '현행 기준에서는 미실시 · 구현 완료를 다시 보고' });
    if (criteriaChanged) changes.push({ field: 'criteria_results', label: '지금까지의 검증 결과', from: '', to: '종전 기준으로 남음 · 새 조건으로 다시 검증' });
    return ok({
      saved: { summary: `${edited}개 항목이 반영되었습니다.`, changes, criteria_changed: criteriaChanged },
      task: taskDetail(state, task, uid),
    });
  }

  // 업무 등록: 요구사항 아래에 구성원이 새 업무를 만든다. 등록한 사람이 업무 담당자가 된다.
  function createTask(state, uid, body, now) {
    if (!body || typeof body !== 'object') return err(422, '업무 내용이 올바르지 않습니다.');
    const fr = typeof body.requirement_id === 'string' ? findReq(state, body.requirement_id) : null;
    if (!fr || !fr.project.members.includes(uid)) return err(404, '요구사항을 찾을 수 없습니다.');
    if (!fr.milestone) return err(422, '후순위 요구사항에는 업무를 등록할 수 없습니다. 현재 범위의 요구사항으로 올린 뒤 등록해 주세요.');
    const title = txt(body.title), goal = txt(body.goal), next_action = txt(body.next_action);
    const criteria = Array.isArray(body.done_criteria) ? body.done_criteria.map(txt).filter(Boolean) : [];
    if (!title || title.length > 200) return err(422, '제목은 1~200자로 입력해 주세요.');
    if (!goal || goal.length > 500) return err(422, '목표는 1~500자로 입력해 주세요.');
    if (!criteria.length || criteria.length > 20 || criteria.some((x) => x.length > 300)) return err(422, '완료 조건은 1~20줄, 한 줄에 300자까지 입력해 주세요.');
    if (!next_action || next_action.length > 500) return err(422, '다음 조치는 1~500자로 입력해 주세요.');
    const track = body.track === 'check' ? 'check' : 'build';
    if (Object.values(state.tasks).some((t) => t.requirement_id === fr.req.id && t.title === title && canSee(state, t, uid))) return err(409, '같은 요구사항에 같은 제목의 업무가 이미 있습니다.');
    const id = nextId(state, 't');
    state.tasks[id] = {
      id, project_id: fr.project.id, requirement_id: fr.req.id, title, status: 'todo', assignee_id: uid, next_owner_id: uid,
      next_action, blocked_reason: '', goal, done_criteria: criteria, criteria_version: 1,
      criteria_log: [{ version: 1, items: criteria.slice(), at: now, by: uid }], current_state: '아직 시작하지 않음.', rationale: [],
      restricted: null, decision: null, track, workers: [], handoff_from: null, handed_at: null, rev: 1, updated_at: now,
    };
    state.tasks[id].state_at = now;
    logChange(state, state.tasks[id], '업무 등록', uid, now);
    return ok({ saved: { summary: '업무가 등록되었습니다.', task_id: id }, task: taskDetail(state, state.tasks[id], uid) });
  }

  // 결정 요청: 사람이 정해야 할 일을 질문과 선택지로 올린다. 업무는 막힘이 되고 결정권자에게 넘어간다.
  function requestDecision(state, uid, task, body, now) {
    if (!body || typeof body !== 'object') return err(422, '결정 요청 내용이 올바르지 않습니다.');
    if (task.status === 'done') return err(422, '완료된 업무에는 결정을 요청할 수 없습니다.');
    if (task.decision && !task.decision.chosen) return err(409, '이미 결정 대기 중인 요청이 있습니다.', { task: taskDetail(state, task, uid) });
    if (body.rev !== task.rev) return err(409, '다른 사람이 먼저 이 업무를 변경했습니다. 최신 내용을 확인한 뒤 다시 요청해 주세요.', { task: taskDetail(state, task, uid) });
    const question = txt(body.question), reason = txt(body.reason), why = txt(body.why);
    if (!question || question.length > 200) return err(422, '질문은 1~200자로 입력해 주세요.');
    if (!reason || reason.length > 500) return err(422, '막힘 사유는 1~500자로 입력해 주세요.');
    if (why.length > 200) return err(422, '결정이 필요한 이유는 200자까지 입력할 수 있습니다.');
    const owner = body.owner_id;
    if (!has(state.users, owner) || state.users[owner].kind !== 'human' || !canSee(state, task, owner)) return err(422, '결정권자는 이 업무를 열람할 수 있는 사람이어야 합니다.');
    if (!Array.isArray(body.options) || body.options.length < 2 || body.options.length > 5) return err(422, '선택지는 2~5개여야 합니다.');
    const options = [];
    for (let i = 0; i < body.options.length; i++) {
      const o = body.options[i] || {};
      const label = txt(o.label), effect = txt(o.effect), na = txt(o.next_action);
      if (!label || label.length > 100 || !effect || effect.length > 300 || !na || na.length > 500) return err(422, '선택지마다 이름, 영향, 선택 시 다음 조치를 적어 주세요.');
      if (!has(state.users, o.next_owner_id) || !canSee(state, task, o.next_owner_id)) return err(422, '선택지의 다음 조치 담당자는 이 업무를 열람할 수 있는 구성원이어야 합니다.');
      options.push({ id: String.fromCharCode(97 + i), label, effect, next_action: na, next_owner_id: o.next_owner_id });
    }
    const rec = Number.isInteger(body.recommended) && body.recommended >= 0 && body.recommended < options.length ? options[body.recommended].id : null;
    task.decision = { question, why: why || '사람의 판단이 필요합니다', owner_id: owner, requested_by: uid, requested_at: now, recommended: rec, unblocks: true, options, chosen: null, chosen_at: null };
    task.status = 'blocked'; task.blocked_reason = reason; task.next_owner_id = owner; task.next_action = '결정한다: ' + question;
    task.handoff_from = uid; task.handed_at = now; task.handoff_kind = 'decision'; task.rev += 1; task.updated_at = now;
    state.records.push({ id: nextId(state, 'c'), task_id: task.id, author_id: uid, kind: 'note', outcome: null, body: `결정 요청: ${question}`, evidence: reason, proof: null, criteria_version: task.criteria_version, at: now });
    logChange(state, task, `막힘: ${nameOf(state, owner)} 님에게 결정 요청`, uid, now);
    return ok({ saved: { summary: '결정을 요청했습니다.' }, task: taskDetail(state, task, uid) });
  }

  function decide(state, uid, task, body, now) {
    const d = task.decision;
    if (!d) return err(404, '결정할 항목이 없습니다.');
    if (!body || typeof body !== 'object') return err(422, '선택지를 골라 주세요.');
    if (d.owner_id !== uid) return err(403, '이 결정은 지정된 담당자만 내릴 수 있습니다.');
    if (d.chosen) return err(409, '이미 결정된 항목입니다.', { task: taskDetail(state, task, uid) });
    if (task.status === 'done') return err(422, '완료된 업무의 결정은 내릴 수 없습니다. 수정에서 상태를 먼저 변경해 주세요.');
    if (body.rev !== task.rev) return err(409, '다른 사람이 먼저 이 업무를 변경했습니다. 최신 내용을 확인한 뒤 다시 결정해 주세요.', { task: taskDetail(state, task, uid) });
    const note = txt(body.note);
    if (note.length > 500) return err(422, '결정 메모는 500자까지 입력할 수 있습니다.');
    const opt = d.options.find((o) => o.id === body.option);
    if (!opt) return err(422, '선택지를 골라 주세요.');
    const ownerBefore = task.assignee_id, statusBefore = task.status;
    d.chosen = opt.id; d.chosen_at = now;
    task.next_owner_id = opt.next_owner_id; task.next_action = opt.next_action; passWork(task, opt.next_owner_id); task.handoff_kind = 'work';
    task.handoff_from = uid; task.handed_at = now;
    if (d.unblocks && task.status === 'blocked') { task.status = 'todo'; task.blocked_reason = ''; }
    task.rev += 1; task.updated_at = now;
    state.records.push({ id: nextId(state, 'c'), task_id: task.id, author_id: uid, kind: 'decision', outcome: null, body: `결정: ${opt.label}`, evidence: note, proof: null, criteria_version: task.criteria_version, at: now });
    logChange(state, task, `결정: ${opt.label}`, uid, now);
    const dch = [{ field: 'decision', label: '결정', from: '', to: opt.label }, { field: 'next_owner_id', label: '다음 조치 담당자', from: '', to: nameOf(state, task.next_owner_id) }, { field: 'next_action', label: '다음 조치', from: '', to: task.next_action }];
    if (task.assignee_id !== ownerBefore) dch.push({ field: 'assignee_id', label: '업무 담당자', from: '', to: nameOf(state, task.assignee_id) });
    if (task.status !== statusBefore) dch.push({ field: 'status', label: '상태', from: STATUS[statusBefore], to: STATUS[task.status] });
    return ok({ saved: { summary: '결정이 반영되었습니다.', changes: dch }, task: taskDetail(state, task, uid) });
  }

  /* ───────────── 진입점 ───────────── */
  function route(state, req, uid, now) {
    const p = req.path.replace(/^\/+|\/+$/g, '').split('/');
    const m = req.method;
    if (m === 'GET' && p[0] === 'users' && p.length === 1) return ok({ users: Object.keys(state.users).map((id) => pubUser(state, id)) });
    if (m === 'GET' && p[0] === 'home' && p.length === 1) return home(state, uid);
    if (m === 'POST' && p[0] === 'home' && p[1] === 'seen' && p.length === 2) {
      // 화면에 보인 마지막 변경까지만 확인 처리한다. 그 뒤에 생긴 변경은 남는다.
      const until = txt(req.body && req.body.until);
      if (!until || isNaN(Date.parse(until)) || new Date(until).toISOString() !== until || until > now) return err(422, '확인할 범위가 올바르지 않습니다.');
      state.seen = state.seen || {};
      if (!state.seen[uid] || until > state.seen[uid]) state.seen[uid] = until;
      return home(state, uid);
    }
    if (m === 'GET' && p[0] === 'saves' && p.length === 2) {
      if (!has(state.idem, uid + ':' + p[1])) return ok({ applied: false });
      const prev = JSON.parse(state.idem[uid + ':' + p[1]]);
      if (prev.cancelled) return ok({ applied: false, cancelled: true });
      const t = prev.task_id && has(state.tasks, prev.task_id) ? state.tasks[prev.task_id] : null;
      const rid = prev.saved && prev.saved.record_id;
      const rec = t && rid && canSee(state, t, uid) ? taskDetail(state, t, uid).records.find((r) => r.id === rid) : null;
      return ok({ applied: true, summary: (prev.saved && prev.saved.summary) || '', voided: !!(rec && rec.void), changed_since: !!prev.task_id && (!t || t.rev !== prev.rev_after), task_rev: t && canSee(state, t, uid) ? t.rev : null });
    }
    if (m === 'GET' && p[0] === 'projects' && p.length === 2) return projectView(state, uid, p[1]);
    if (m === 'GET' && p[0] === 'search') return search(state, uid, req.query && req.query.q);
    if (m === 'GET' && p[0] === 'agents') return agentsView(state, uid);
    if (p[0] === 'agents' && p[2] === 'poll' && m === 'POST') {
      const a = state.agents.find((x) => x.id === p[1]);
      if (!a || !canSee(state, state.tasks[a.task_id], uid)) return err(404, 'AI를 찾을 수 없습니다.');
      a.last_polled_at = now; a.connected = !!a.reachable; // 조회에 실패해도 마지막 결과는 지우지 않는다.
      return agentsView(state, uid);
    }
    if (p[0] === 'demo' && p[1] === 'agent-link' && m === 'POST') {
      const a = state.agents.find((x) => x.id === (req.body && req.body.id));
      if (!a || !canSee(state, state.tasks[a.task_id], uid)) return err(404, 'AI를 찾을 수 없습니다.');
      a.reachable = !!req.body.reachable;
      return ok({ ok: true });
    }
    if (m === 'POST' && p[0] === 'tasks' && p.length === 1) return createTask(state, uid, req.body, now);
    if (p[0] === 'tasks' && p[1]) {
      const task = has(state.tasks, p[1]) ? state.tasks[p[1]] : null;
      // 볼 수 없는 업무는 없는 업무와 똑같이 응답한다.
      if (!canSee(state, task, uid)) return err(404, '업무를 찾을 수 없습니다.');
      if (m === 'GET' && p.length === 2) return ok({ task: taskDetail(state, task, uid) });
      const counted = stagesOf(state, task).filter((x) => ['pass', 'fail'].includes(x.state)).map((x) => x.key);
      let res = null;
      if (m === 'PATCH' && p.length === 2) res = editTask(state, uid, task, req.body, now);
      else if (m === 'POST' && p.length === 3 && p[2] === 'records') res = addRecord(state, uid, task, req.body, now);
      else if (m === 'POST' && p.length === 3 && p[2] === 'decision') res = decide(state, uid, task, req.body, now);
      else if (m === 'POST' && p.length === 3 && p[2] === 'decision-request') res = requestDecision(state, uid, task, req.body, now);
      if (res) {
        if (res.status === 200 && res.body.saved) {
          const stNow = stagesOf(state, task);
          const lost = stNow.filter((x) => x.state === 'redo' && counted.includes(x.key)).map((x) => x.label);
          // 방금 남긴 결과가 남기자마자 효력이 없는 경우(결과를 남기면서 그 업무를 자신이 맡음)도 같은 방식으로 알린다.
          const mine = res.body.saved.record_id ? taskDetail(state, task, uid).records.find((r) => r.id === res.body.saved.record_id) : null;
          if (mine && mine.void && mine.is_stage) { const lab = (stNow.find((x) => x.key === mine.kind) || {}).label; if (lab && !lost.includes(lab)) lost.push(lab); }
          let touched = false;
          if (lost.length) {
            res.body.saved.voided = lost;
            res.body.saved.summary = (res.body.saved.summary || '') + ` ${lost.join(', ')} 결과는 효력을 잃었으며, 재검증이 필요합니다.`;
            if (res.body.saved.changes) res.body.saved.changes.push({ field: 'voided', label: lost.join(', '), from: '', to: '효력 없음 · 재검증 필요' });
            logChange(state, task, `${lost.join(', ')} 재검증 필요`, uid, now);
            touched = true;
          }
          // 시스템이 써 둔 다음 조치는 저장할 때마다 지금 상태에서 다시 정한다. 사람이 직접 쓴 다음 조치와, 다른 사람에게 요청이 가 있는 동안의 문구는 건드리지 않는다.
          {
            const na = sysNext(task, stNow);
            const f = stNow.find((x) => x.key === 'func'), bad = stNow.find((x) => x.state === 'fail' && x.key !== 'func'), noImpl = implMissing(stNow, task);
            if (na && na !== task.next_action) {
              if (res.body.saved.changes) res.body.saved.changes.push({ field: 'next_action', label: '다음 조치', from: task.next_action, to: na });
              res.body.saved.summary = (res.body.saved.summary || '') + ` 다음 조치는 ‘${na}’로 변경되었습니다.`;
              task.next_action = na;
              const canDone = f.state === 'pass' && !bad && !noImpl;
              if (canDone) { task.handoff_kind = 'result'; task.handoff_from = uid; task.handed_at = now; }
              else if (task.handoff_kind === 'result' && !(f.state === 'pass' && !bad)) { task.handoff_kind = f.state === 'redo' ? 'void' : f.state === 'none' ? 'criteria' : 'fail'; task.handoff_from = uid; task.handed_at = now; }
              touched = true;
            }
          }
          // 메모만 남긴 저장은 넘어가는 것이 없다는 사실도 적는다.
          if (res.body.saved.kept) {
            if (touched) res.body.saved.kept = false;
            else res.body.saved.summary += ` 다음 조치와 다음 조치 담당자 ${nameOf(state, task.next_owner_id)} 님은 그대로입니다.`;
          }
          if (touched) res.body.task = taskDetail(state, task, uid);
        }
        return res;
      }
    }
    return err(404, '요청한 항목을 찾을 수 없습니다.');
  }

  function handle(state, req) {
    const now = new Date(req.now || Date.now()).toISOString();
    const path = req.path.replace(/^\/+|\/+$/g, '');
    const uid = req.userId;
    if (!has(state.users, uid)) return err(401, '사용자를 확인할 수 없습니다.');
    if (req.method === 'POST' && path === 'demo/reset') {
      const fresh = seed(req.now);
      Object.keys(state).forEach((k) => delete state[k]);
      Object.assign(state, fresh);
      return ok({ ok: true });
    }
    if (req.method === 'GET') return route(state, req, uid, now);
    // 응답을 받지 못한 저장의 반영 여부를 묻고, 반영되지 않았으면 그 요청 키를 못 쓰게 막는다. 늦게 도착한 같은 요청이 뒤늦게 저장되지 않게 한다.
    const mc = req.method === 'POST' && path.match(/^saves\/([^/]+)\/cancel$/);
    if (mc) {
      const k = uid + ':' + mc[1];
      if (!has(state.idem, k)) state.idem[k] = JSON.stringify({ cancelled: true });
      return route(state, Object.assign({}, req, { method: 'GET', path: 'saves/' + mc[1] }), uid, now);
    }
    // 저장 요청은 요청 키가 있어야 하고, 같은 키로 다시 오면 처음 결과를 그대로 돌려준다.
    if (!req.idemKey) return err(400, '저장 요청 키가 없습니다.');
    if (String(req.idemKey).length > 200) return err(400, '저장 요청 키는 200자까지입니다.');
    const key = uid + ':' + String(req.idemKey);
    const print = crypto_free_hash(req.method + ' ' + path + ' ' + JSON.stringify(req.body == null ? null : req.body));
    if (has(state.idem, key)) {
      const prev = JSON.parse(state.idem[key]);
      if (prev.cancelled) return err(409, '취소된 저장 요청입니다. 저장되지 않았습니다. 다시 저장해 주세요.');
      if (prev.print !== print) return err(422, '이 요청 키는 이미 다른 저장에 쓰였습니다. 새 요청 키로 다시 보내 주세요.');
      if (prev.task_id) { // 결과만 보관하고, 업무 내용은 지금 상태로 다시 읽는다
        const t = state.tasks[prev.task_id];
        return ok({ saved: prev.saved, replayed: true, changed_since: !t || t.rev !== prev.rev_after, task: t && canSee(state, t, uid) ? taskDetail(state, t, uid) : null });
      }
      prev.res.body.replayed = true;
      return prev.res;
    }
    // 처리 도중 예상하지 못한 오류가 나면 절반만 바뀐 채로 두지 않고 요청 전으로 되돌린다.
    const before = JSON.stringify(state);
    let res;
    try { res = route(state, req, uid, now); } catch (e) {
      const old = JSON.parse(before);
      Object.keys(state).forEach((k) => delete state[k]);
      Object.assign(state, old);
      return err(500, '요청을 처리하지 못했습니다. 저장되지 않았습니다.');
    }
    if (res.status === 200) {
      state.idem[key] = JSON.stringify(res.body.task ? { print, saved: res.body.saved || null, task_id: res.body.task.id, rev_after: res.body.task.rev } : { print, res });
    }
    return res;
  }

  return { seed, handle, STATUS, KINDS, STAGES, EDITABLE };
});
