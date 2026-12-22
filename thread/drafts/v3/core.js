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
      ['u_me', '한서윤', 'human', '플랫폼기획팀'],
      ['u_dev', '박도현', 'human', '플랫폼개발팀'],
      ['u_jisu1', '김지수', 'human', '품질관리팀'],
      ['u_jisu2', '김지수', 'human', '정보보안팀'],
      ['u_new', '이하람', 'human', '시스템운영팀'],
      ['ai_claude', 'Claude', 'ai', 'AI · 구현'],
      ['ai_codex', 'Codex', 'ai', 'AI · 검증'],
      ['ai_verifier', '제3자 검증자', 'ai', 'AI · 독립 검증'],
    ].forEach(([id, name, kind, team]) => { users[id] = { id, name, kind, team }; });

    const projects = [
      {
        id: 'p1', name: '배포 절차 개편',
        goal: '개발팀이 직접 배포하고 문제가 생기면 바로 되돌릴 수 있게 해 배포 실패율을 12%에서 6%로 낮춘다',
        start: '배포 실패율 12%', finish: '배포 실패율 6%',
        members: ['u_me', 'u_dev', 'u_jisu1', 'u_jisu2', 'u_new', 'ai_claude', 'ai_codex'],
        milestones: [
          { id: 'm1', title: '배포 절차가 문제 있는 변경을 배포 전에 걸러 낸다', requirements: [
            { id: 'r1', title: '배포 전에 자동 시험과 설정 검사를 거친다' },
            { id: 'r2', title: '새 버전을 일부 서버에 먼저 내보내고 이상이 없을 때만 넓힌다' },
          ] },
          { id: 'm2', title: '개발팀이 서비스를 직접 배포하고 되돌린다', requirements: [
            { id: 'r3', title: '개발팀이 운영팀에 요청하지 않고 배포를 직접 되돌린다' },
            { id: 'r4', title: '배포하기 전에 배포 금지 시간인지 미리 안내한다' },
            { id: 'r5', title: '배포·되돌리기 결과를 서비스 담당자에게 알린다' },
          ] },
          { id: 'm3', title: '시범 개발팀과 배포 실패율이 줄었는지 확인한다', requirements: [
            { id: 'r6', title: '서비스별 배포 실패율을 개편 전후로 비교한다' },
            { id: 'r7', title: '개발팀 2곳에서 2주간 시범 운영한다' },
          ] },
        ],
        later: [
          { id: 'r8', title: '먼저 내보내는 서버 비율을 서비스마다 다르게 정한다', own_status: 'hold', note: '시범 운영 결과가 나온 뒤 다시 검토' },
          { id: 'r9', title: '데이터베이스 구조 변경도 함께 되돌린다', own_status: 'hold', note: '구조 변경이 든 배포는 전체의 3% 미만. 다음 분기 검토' },
        ],
      },
      {
        id: 'p2', name: '정기 점검 자동화',
        goal: '매달 3일 걸리던 서버 정기 점검 보고서를 하루 안에 검수까지 끝낸다',
        start: '수작업 3일', finish: '하루 안에 확정',
        members: ['u_me', 'u_dev', 'u_jisu1', 'u_jisu2', 'ai_codex'],
        milestones: [
          { id: 'm21', title: '점검 보고서 초안이 자동으로 작성된다', requirements: [
            { id: 'r21', title: '서버 상태와 계정 변경 기록을 매일 모은다' },
            { id: 'r22', title: '정기 점검 보고서 초안을 자동으로 만든다' },
          ] },
          { id: 'm22', title: '담당자가 보고서 초안을 검수하고 확정본을 보낸다', requirements: [
            { id: 'r23', title: '점검 대상에서 빠진 서버가 없는지 검수한다' },
            { id: 'r24', title: '관리자 권한 예외 계정을 따로 검토한다' },
            { id: 'r25', title: '확정본을 서비스 담당 팀에 보낸다' },
          ] },
        ],
        later: [
          { id: 'r26', title: '점검에서 나온 조치 요청을 담당 팀 업무로 자동 등록한다', own_status: 'hold', note: '확정본 발송이 안정된 뒤 검토' },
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

    T({ id: 't1', project_id: 'p1', requirement_id: 'r1', title: '배포 앞 단계에 자동 시험과 설정 검사를 넣는다',
      status: 'done', assignee_id: 'ai_claude', goal: '문제가 있는 변경이 운영에 나가지 않게 한다',
      done_criteria: ['자동 시험이나 설정 검사에 실패하면 배포가 시작되지 않는다', '검사를 통과한 변경은 사람 손을 거치지 않고 다음 단계로 넘어간다'],
      current_state: '운영에 배포되어 사용 중.', updated_at: ago(200) });
    T({ id: 't2', project_id: 'p1', requirement_id: 'r2', title: '서버 10%에 먼저 내보내는 단계를 추가한다',
      status: 'done', assignee_id: 'ai_claude', goal: '문제가 생겨도 영향을 일부 사용자로 줄인다',
      done_criteria: ['새 버전이 서버의 10%에 먼저 나간다', '오류율이 기준을 넘으면 1분 안에 멈추고 나머지 서버로 넓히지 않는다'],
      current_state: '운영에 배포되어 사용 중.', updated_at: ago(150) });
    T({ id: 't3', project_id: 'p1', requirement_id: 'r3', title: '되돌리기 버튼을 만들고 서비스 담당자만·24시간 안에만 쓰이게 한다',
      status: 'doing', assignee_id: 'ai_claude', next_owner_id: 'ai_claude',
      next_action: '시간 제한을 서버에서 다시 검사하도록 고치고 Codex에게 재검증을 요청한다',
      goal: '개발팀이 운영팀을 기다리지 않고 문제를 바로 되돌릴 수 있게 한다',
      done_criteria: ['배포 기록 화면의 버튼으로 운영팀 요청 없이 이전 버전으로 되돌릴 수 있다', '되돌리면 서비스 담당자에게 알림이 간다', '되돌리기는 서비스 담당자만 할 수 있고 배포 후 24시간이 지나면 막힌다'],
      criteria_version: 2,
      criteria_log: [
        { version: 1, items: ['배포 기록 화면의 버튼으로 운영팀 요청 없이 이전 버전으로 되돌릴 수 있다', '되돌리면 서비스 담당자에게 알림이 간다'], at: ago(120), by: 'u_me' },
        { version: 2, items: ['배포 기록 화면의 버튼으로 운영팀 요청 없이 이전 버전으로 되돌릴 수 있다', '되돌리면 서비스 담당자에게 알림이 간다', '되돌리기는 서비스 담당자만 할 수 있고 배포 후 24시간이 지나면 막힌다'], at: ago(30), by: 'u_me' },
      ],
      current_state: '구현은 끝났지만 현행 기준(2차) 제3자 기능 검증에서 실패했다. 24시간이 지난 배포도 되돌려진다.',
      rationale: [
        { text: '보안 검토에서 누구나 오래된 버전으로 되돌릴 수 있으면 이미 고친 보안 결함이 되살아난다는 지적이 나와 완료 조건에 담당자·시간 제한을 추가했다', ref: { type: 'record', id: 'c3' } },
      ],
      updated_at: ago(5) });
    T({ id: 't4', track: 'check', project_id: 'p1', requirement_id: 'r3', title: '시범 개발팀 2곳에 되돌리기 안내문을 전달한다',
      status: 'todo', assignee_id: 'u_me', next_owner_id: 'u_me',
      next_action: '주문개발팀·검색개발팀 팀장에게 안내문 v3을 보내고, 수신 확인을 이 업무에 기록한다',
      goal: '시범 운영 전에 개발팀이 되돌리기를 언제 어떻게 쓰는지 알게 한다',
      done_criteria: ['주문개발팀·검색개발팀 팀장이 안내문을 받았다', '두 팀장의 수신 확인이 이 업무에 기록되어 있다'],
      current_state: '안내문 초안 v3 완성. 품질관리팀 검수 통과. 아직 발송 전.',
      rationale: [
        { text: '안내문은 개발자 5명 사전 인터뷰에서 가장 많이 나온 질문 3가지를 기준으로 썼다', ref: { type: 'material', id: 'mt1' } },
        { text: '문구와 구성은 품질관리팀 검수를 통과했다', ref: { type: 'record', id: 'c7' } },
        { text: '다른 팀에 협조를 구하는 일이라 발송은 사람이 맡는다', ref: { type: 'record', id: 'c8' } },
      ],
      handoff_from: 'ai_claude', handed_at: ago(2), updated_at: ago(2) });
    T({ id: 't5', project_id: 'p1', requirement_id: 'r4', title: '배포 화면에 배포 금지 시간 안내를 넣는다',
      status: 'blocked', assignee_id: 'ai_claude', next_owner_id: 'u_me',
      next_action: '배포 금지 시간 기준을 결정한다',
      blocked_reason: '서비스마다 배포 금지 시간이 달라 안내할 시간을 정할 수 없다',
      goal: '개발자가 배포 전에 지금 내보내도 되는지 알고 결정하게 한다',
      done_criteria: ['배포 버튼을 누르기 전에 배포 금지 시간 안내가 보인다', '안내하는 시간이 정해진 기준과 일치한다'],
      current_state: '배포 화면 틀은 구현됨. 안내할 시간 기준이 없어 멈춤.',
      rationale: [
        { text: '14개 서비스 중 11곳은 전사 공통 기준을 쓰고, 3곳만 자체 기준을 쓴다', ref: { type: 'material', id: 'mt4' } },
      ],
      decision: {
        question: '배포 금지 시간 기준을 무엇으로 할까요?',
        why: '배포 정책과 일정에 영향을 줍니다',
        owner_id: 'u_me', requested_by: 'ai_claude', requested_at: ago(9), recommended: 'a', unblocks: true,
        options: [
          { id: 'a', label: '전사 공통 기준으로 안내한다', effect: '모든 서비스에 같은 시간을 보여 준다. 추가 개발 없음. 자체 기준을 쓰는 3곳은 문의가 늘 수 있다.', next_action: '전사 공통 배포 금지 시간으로 안내 화면을 구현한다', next_owner_id: 'ai_claude' },
          { id: 'b', label: '서비스별 기준을 입력받아 안내한다', effect: '서비스마다 정확한 시간을 보여 준다. 입력 화면 개발에 약 2주가 더 든다.', next_action: '서비스별 배포 금지 시간 입력 화면의 요구사항을 정리한다', next_owner_id: 'u_dev' },
          { id: 'c', label: '시간 없이 배포 금지 시간이 있을 수 있다고만 안내한다', effect: '가장 빨리 끝난다. 개발자가 시간을 몰라 운영팀 문의가 늘 수 있다.', next_action: '시간 없는 배포 금지 안내 문구를 넣는다', next_owner_id: 'ai_claude' },
        ],
        chosen: null, chosen_at: null,
      },
      updated_at: ago(9) });
    T({ id: 't6', project_id: 'p1', requirement_id: 'r5', title: '배포나 되돌리기가 끝나면 담당자에게 가는 알림을 만든다',
      status: 'todo', assignee_id: 'u_dev', next_owner_id: 'u_dev', next_action: '알림을 받을 범위(담당 팀장만, 또는 팀원 포함)를 정한다',
      goal: '담당 팀이 자기 서비스에 생긴 변경을 놓치지 않게 한다', done_criteria: ['배포·되돌리기 후 1분 안에 담당자 알림이 간다'],
      current_state: '아직 시작하지 않음.', updated_at: ago(70) });
    T({ id: 't8', track: 'check', project_id: 'p1', requirement_id: 'r7', title: '시범 운영 점검표를 새 배포 화면에 맞춰 고친다',
      status: 'doing', assignee_id: 'u_jisu1', next_owner_id: 'u_jisu1', next_action: '점검표의 화면 캡처 4장을 새 배포 화면으로 바꾼다',
      goal: '개발팀이 점검표만 보고 시범 운영을 준비하게 한다', done_criteria: ['점검표의 모든 화면이 최신 배포 화면과 같다'],
      current_state: '점검표 문구는 확정. 화면 캡처만 이전 화면이다.',
      handoff_from: 'u_me', handed_at: ago(26), updated_at: ago(26) });
    T({ id: 't13', track: 'check', project_id: 'p1', requirement_id: 'r7', title: '시범 운영 개발팀 2곳의 시작 일정을 확정한다',
      status: 'todo', assignee_id: 'u_new', next_owner_id: 'u_new',
      next_action: '주문개발팀·검색개발팀 팀장과 협의해 시작일을 12월 둘째 주 안에서 정하고 이 업무에 기록한다',
      goal: '시범 운영을 12월 안에 시작한다', done_criteria: ['두 팀의 시작일이 정해졌다', '시작일이 이 업무에 기록되어 있다'],
      current_state: '두 팀 모두 참여에 동의함. 시작일만 미정.',
      rationale: [{ text: '두 팀장 모두 12월 둘째 주가 가능하다고 답했다', ref: { type: 'record', id: 'c12' } }],
      handoff_from: 'u_dev', handed_at: ago(8), updated_at: ago(8) });
    T({ id: 't9', project_id: 'p1', requirement_id: 'r6', title: '서비스별 배포 실패율 비교 화면을 만든다',
      status: 'hold', assignee_id: 'u_dev', next_owner_id: 'u_dev', next_action: '데이터팀의 집계 기준이 확정되면 다시 시작한다',
      blocked_reason: '데이터팀이 배포 실패 집계 기준을 12월 중순에 확정할 예정',
      goal: '개편 효과를 숫자로 확인한다', done_criteria: ['서비스별로 개편 전후 배포 실패율이 나란히 보인다'],
      current_state: '화면 구성안만 있음.', updated_at: ago(90) });

    T({ id: 't20', project_id: 'p2', requirement_id: 'r21', title: '서버 상태와 계정 변경 기록을 매일 새벽에 가져오는 작업을 만든다',
      status: 'done', assignee_id: 'ai_codex', goal: '보고서가 항상 전날까지의 기록을 쓰게 한다',
      done_criteria: ['매일 06시 전에 전날 기록이 들어온다'], current_state: '운영에 배포되어 사용 중.', updated_at: ago(300) });
    T({ id: 't12', project_id: 'p2', requirement_id: 'r22', title: '점검 보고서 초안을 만드는 기능을 구현한다',
      status: 'doing', assignee_id: 'ai_codex', next_owner_id: 'ai_codex', next_action: '남은 2단계(인증서 만료일 확인, 서비스별 요약)를 구현한다',
      goal: '사람이 표를 만드는 시간을 없앤다', done_criteria: ['초안의 서버별 점검 결과가 수작업 보고서와 항목 하나까지 같다'],
      current_state: '5단계 중 3단계까지 구현. 연결이 끊겨 이후 진행은 확인되지 않았다.', updated_at: ago(3) });
    T({ id: 't10', track: 'check', project_id: 'p2', requirement_id: 'r23',
      title: '10월 정기 점검에서 새로 추가된 서버가 대상에서 빠졌던 일을 바탕으로 정보보안팀 기준의 검수 항목을 정리한다',
      status: 'todo', assignee_id: 'u_me', next_owner_id: 'u_me',
      next_action: '정보보안팀 검수표 초안의 7개 항목 중 자동 검수로 바꿀 항목을 고른다',
      goal: '검수를 사람 기억이 아니라 정해진 항목으로 한다',
      done_criteria: ['검수 항목이 목록으로 정리되어 있다', '각 항목에 자동·수동 여부가 적혀 있다'],
      current_state: '정보보안팀이 검수표 초안(7개 항목)을 올림. 자동·수동 구분 전.',
      rationale: [{ text: '10월 점검에서 새로 추가된 서버 4대가 점검 대상에서 빠진 사례가 있었다', ref: { type: 'material', id: 'mt5' } }],
      handoff_from: 'u_jisu2', handed_at: ago(20), updated_at: ago(20) });
    T({ id: 't11', track: 'check', project_id: 'p2', requirement_id: 'r24', title: '관리자 권한 예외 계정 내역을 검토한다',
      status: 'todo', assignee_id: 'u_jisu2', next_owner_id: 'u_jisu2', next_action: '11월 예외 6건의 승인 근거를 확인한다',
      goal: '승인 근거가 없는 관리자 권한이 남지 않게 한다', done_criteria: ['예외 6건의 근거가 확인되었다'],
      current_state: '예외 6건 목록 확보.', restricted: ['u_jisu2', 'u_dev'],
      handoff_from: 'u_dev', handed_at: ago(12), updated_at: ago(12) });

    // Thread 자체의 요구사항. 가상 프로젝트와 달리 실제 개발·검증 현황을 적는다.
    projects.unshift({
      id: 'p0', name: 'Thread 만들기', real: true,
      goal: '처음 온 사람이 설명 없이 목표·진행 중인 일·근거·다음 행동을 파악하고 바로 이어서 일한다',
      start: '기존 자료 없음', finish: '첫 사용자 세 유형 통과',
      members: ['u_me', 'u_dev', 'ai_claude', 'ai_verifier'],
      milestones: [
        { id: 'm01', title: '사용자가 처리할 업무를 홈에서 찾고 업무 상세에서 확인한다', requirements: [
          { id: 'r01', title: '홈에서 결정 대기 업무와 인계받은 업무를 구분해 보여 준다' },
          { id: 'r02', title: '업무 상세를 읽기 상태로 열고 상태·담당자·다음 조치를 먼저 보여 준다' },
          { id: 'r03', title: '저장 전에는 바뀌는 내용을, 저장 후에는 반영 여부와 다음 조치를 보여 준다' },
          { id: 'r18', title: '마지막 확인 이후의 변경을 홈에서 먼저 보여 준다' },
        ] },
        { id: 'm02', title: '사용자가 프로젝트 진척을 요구사항 단위로 본다', requirements: [
          { id: 'r04', title: '프로젝트 목표에서 중간 목표, 요구사항, 업무로 내려가며 진척을 본다' },
          { id: 'r05', title: '검색 결과에서 상위 요구사항과 검증 이력을 연다' },
          { id: 'r45', title: '요구사항을 추가·변경·취소하고 그 이력을 남긴다' },
        ] },
        { id: 'm03', title: '사용자가 인계 기록과 검증 결과를 믿고 쓴다', requirements: [
          { id: 'r06', title: '저장을 재시도해도 결과는 한 건만 남는다' },
          { id: 'r07', title: '열람 권한이 없는 사람과 이름이 같은 다른 사람에게 업무·자료를 보이지 않는다' },
          { id: 'r08', title: '구현·제3자 기능 검증·실사용자 검증·운영 배포와 종전 기준·현행 기준을 구분한다' },
          { id: 'r09', title: 'AI 현황에서 마지막으로 확인한 결과와 최근 조회 시각을 구분한다' },
          { id: 'r17', title: '근거를 확인할 수 있는 것(커밋, 시험 결과)과 서술만 있는 것으로 나눠 보여 준다' },
        ] },
        { id: 'm04', title: '실제 첫 사용자가 핵심 과제를 끝낸다', requirements: [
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
        { id: 'm31', title: 'AI가 Thread의 업무를 읽고 기록을 남긴다', requirements: [
          { id: 'r31', title: 'AI가 자신에게 온 업무와 인계 내용을 명령 한 줄로 읽는다' },
          { id: 'r32', title: 'AI가 결과 기록, 인계, 검증 요청을 명령 한 줄로 남긴다' },
          { id: 'r33', title: '코드 변경 번호와 시험 결과를 저장소에서 직접 읽어 근거로 붙인다' },
        ] },
        { id: 'm32', title: 'AI가 업무를 등록하고 사람에게 묻는다', requirements: [
          { id: 'r34', title: 'AI가 요구사항 아래에 업무를 등록한다' },
          { id: 'r35', title: 'AI가 선택지와 함께 사람에게 결정을 요청한다' },
        ] },
        { id: 'm33', title: 'AI가 사람이 따라갈 수 있게 작업을 보고한다', requirements: [
          { id: 'r36', title: 'Claude Code 스킬이 언제 무엇을 기록할지 안내하고, 보고에서는 업무를 번호가 아닌 제목으로 부른다' },
          { id: 'r37', title: '자잘한 메모는 업무 안에만 남기고, 사람이 알아야 할 변화만 변경 목록에 올린다' },
        ] },
        { id: 'm34', title: '기존 AI 세션의 작업을 Thread로 가져온다', requirements: [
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
      if (r.id === 'r45') return; // 아래에서 따로 적는다. 화면이 아직 없어 다른 요구사항과 현황이 다르다.
      T({ id: 't' + r.id.slice(1) + '0', project_id: 'p0', requirement_id: r.id, title: r.title,
        status: 'doing', assignee_id: 'ai_claude', next_owner_id: 'ai_verifier',
        next_action: '실제 화면에서 정상 흐름과 영향이 큰 반례를 확인하고 결과를 남긴다',
        goal: projects[0].goal, done_criteria: [r.title],
        current_state: '구현은 끝났다. 개발 과정의 독립 검사는 2026-11-30 완성본에서 기능·디자인 모두 지장 0건이었다(핵심 규칙 기준). 이 업무의 제3자 기능 검증 기록과 실제 첫 사용자 검증은 아직 없다.', updated_at: ago(1) });
    }));
    T({ id: 't100', track: 'check', project_id: 'p0', requirement_id: 'r10', title: '첫 사용자 세 유형이 PC에서 직접 써 보게 한다',
      status: 'blocked', assignee_id: 'u_me', next_owner_id: 'u_me',
      next_action: '비개발자·개발자·AI 도구 첫 사용자를 한 명씩 정해, 목적만 알려 주고 PC에서 쓰게 한 뒤 첫 클릭과 헤맨 지점을 기록한다',
      blocked_reason: '실제 참가자를 확보하지 못했다. AI가 사용자 역할을 대신한 결과는 세지 않는다',
      goal: '설명 없이 쓸 수 있는지 실제 사람으로 확인한다',
      done_criteria: ['세 유형 모두 도움 없이 인계받은 업무와 근거를 찾고 다음 조치를 말했다', '첫 클릭·헤맨 지점·잘못 이해한 정보·도움 요청 여부가 기록되어 있다'],
      current_state: '미검증. 참가자가 정해지면 다시 시작한다.', updated_at: ago(1) });

    // 요구사항 추가·변경·취소: 규칙(core.js)만 있고 화면은 없다. 구현 완료 보고도 제3자 검증도 아직 없다.
    T({ id: 't450', project_id: 'p0', requirement_id: 'r45', title: '요구사항을 추가·변경·취소하고 그 이력을 남긴다',
      status: 'doing', assignee_id: 'ai_claude', next_owner_id: 'ai_claude',
      next_action: '요구사항을 추가·변경·취소·복원하고 변경 이력을 보는 화면을 만든 뒤 구현 완료를 보고하고 제3자 기능 검증을 요청한다',
      goal: '개발 도중 요구사항이 추가되거나 바뀌거나 취소되어도 진척과 검증 현황이 사실과 어긋나지 않게 한다',
      done_criteria: ['프로젝트 구성원(사람)이 화면에서 요구사항을 추가하고, 내용을 변경하고, 취소하고, 복원한다', '내용이 실제로 달라진 변경은 그 요구사항의 업무 가운데 구현 보고·검증 결과·검증 요청이 있었거나 완료된 업무를 재검증 대상으로 돌리고, 표현만 다듬은 변경은 검증 결과를 그대로 둔다', '취소한 요구사항은 진척과 처리할 업무에서 빠지고, 복원하면 그대로 돌아온다', '요구사항마다 누가 언제 무엇을 왜 바꿨는지 변경 이력이 남는다'],
      current_state: '규칙(core.js)과 취소된 요구사항의 표시만 구현했다. 요구사항을 바꾸는 화면은 아직 없다. 구현 완료 보고와 제3자 기능 검증은 없다.', updated_at: ago(1) });

    const records = [];
    // proof: 다른 사람이 다시 확인할 수 있는 근거(커밋 번호, 시험 실행 결과). 없으면 서술만 있는 기록이다.
    const R = (id, task_id, author_id, kind, outcome, body, evidence, v, h, proof) =>
      records.push({ id, task_id, author_id, kind, outcome, body, evidence: evidence || '', proof: proof || null, criteria_version: v, at: ago(h) });
    R('c20', 't1', 'ai_claude', 'impl', 'pass', '배포 앞 단계에 자동 시험과 설정 검사를 구현했다.', '시험 배포 40건 실행 기록', 1, 260);
    R('c21', 't1', 'ai_codex', 'func', 'pass', '검사에 실패한 변경은 배포가 시작되지 않았고, 통과한 변경은 모두 다음 단계로 넘어갔다.', '정상 변경 40건 중 40건 진행, 결함을 넣은 변경 6건 모두 차단 확인', 1, 250, { commit: '4be19a2', test_passed: 46, test_total: 46 });
    R('c22', 't1', 'u_new', 'field', 'pass', '주문 서비스의 실제 배포로 3일간 확인했다.', '실제 배포 18건, 잘못 막힌 배포 0건', 1, 220);
    R('c23', 't1', 'u_dev', 'deploy', 'pass', '전체 서비스 운영에 배포했다.', '배포 기록 2026-11-19', 1, 200);
    R('c24', 't2', 'ai_claude', 'impl', 'pass', '서버 10%에 먼저 내보내고 오류율이 기준을 넘으면 멈추도록 구현했다.', '오류를 넣은 시험 배포 15건', 1, 190);
    R('c25', 't2', 'ai_codex', 'func', 'pass', '오류율이 기준을 넘은 뒤 평균 22초 안에 멈췄고 나머지 서버로 넓혀진 배포는 없었다.', '시험 15건 중 15건 정상', 1, 180, { commit: '9c03d7e', test_passed: 15, test_total: 15 });
    R('c26', 't2', 'u_new', 'field', 'pass', '실제 배포 5건이 서버 10%를 거친 뒤 전체로 나갔다.', '실제 배포 5건 확인', 1, 165);
    R('c27', 't2', 'u_dev', 'deploy', 'pass', '전체 서비스 운영에 배포했다.', '배포 기록 2026-11-22', 1, 150);
    R('c1', 't3', 'ai_claude', 'impl', 'pass', '되돌리기 버튼으로 이전 버전을 다시 내보내는 흐름을 구현했다.', '되돌리기 시험 12건', 1, 50);
    R('c2', 't3', 'ai_codex', 'func', 'pass', '버튼으로 되돌리고 담당자가 알림을 받는 흐름이 정상이다.', '시험 배포 8건 중 8건 되돌리기 성공', 1, 46);
    R('c3', 't3', 'u_me', 'edit', null, '완료 조건을 바꿨다(1차 → 2차). 추가: 되돌리기는 서비스 담당자만 할 수 있고 배포 후 24시간이 지나면 막힌다. 보안 검토 지적 반영.', '', 2, 30);
    R('c4', 't3', 'ai_claude', 'impl', 'pass', '담당자 제한과 24시간 제한을 추가로 구현했다.', '권한·시간 제한 시험 6건', 2, 20, { commit: 'e71f0b4', test_passed: null, test_total: null });
    R('c5', 't3', 'ai_codex', 'func', 'fail', '24시간이 지난 배포가 되돌려진다. 담당자 제한 조건은 통과했다.', '배포 후 25시간 지난 배포 3건 중 3건이 되돌려짐(모두 거절되어야 정상). 담당자가 아닌 계정의 되돌리기 4건은 모두 거절됨.', 2, 5, { commit: 'e71f0b4', test_passed: 4, test_total: 7 });
    R('c6', 't4', 'ai_claude', 'note', null, '안내문 초안 v3을 작성했다. 개발자가 자주 묻는 질문 3가지에 대한 답을 넣었다.', '', 1, 6);
    R('c7', 't4', 'u_jisu1', 'note', null, '문구와 구성 검수 통과. 수정할 곳 없음.', '검수본: 안내문 초안 v3', 1, 3);
    R('c8', 't4', 'ai_claude', 'handoff', null, '한서윤 님에게 인계한다. 다른 팀에 협조를 구하는 일이라 발송은 사람이 맡는다.', '', 1, 2);
    R('c9', 't5', 'ai_claude', 'note', null, '서비스별 배포 금지 시간을 조사했다. 기준이 통일되어 있지 않아 안내할 시간을 정할 수 없다. 결정을 요청한다.', '14개 서비스 조사표', 1, 9);
    R('c12', 't13', 'u_dev', 'handoff', null, '이하람 님에게 인계한다. 두 팀장 모두 12월 둘째 주가 가능하다고 답했다. 날짜를 확정하는 협의만 남았다.', '11월 26일 회의 메모', 1, 8);
    R('c13', 't10', 'u_jisu2', 'handoff', null, '한서윤 님에게 인계한다. 검수표 초안 7개 항목을 올렸다. 자동으로 바꿀 항목을 골라 주면 된다.', '검수표 초안', 1, 20);
    R('c14', 't12', 'ai_codex', 'note', null, '5단계 중 3단계(기록 불러오기, 디스크·메모리 사용률 확인, 계정 변경 확인)를 구현했다.', '10월 기록으로 3단계까지 수작업 값과 일치', 1, 3);
    R('c15', 't20', 'ai_codex', 'impl', 'pass', '매일 05시 30분 수집을 구현했다.', '7일 연속 수집 기록', 1, 330);
    R('c16', 't20', 'u_dev', 'func', 'pass', '7일간 누락 없이 06시 전에 들어왔다.', '수집 기록 7일분', 1, 320);
    R('c17', 't20', 'u_jisu2', 'field', 'pass', '정보보안팀이 실제 월간 점검에 사용했다.', '10월 점검 사용', 1, 310);
    R('c18', 't20', 'u_dev', 'deploy', 'pass', '운영에 배포했다.', '배포 기록 2026-11-12', 1, 300);
    R('c19', 't11', 'u_dev', 'handoff', null, '김지수(정보보안팀) 님에게 인계한다. 예외 6건 목록을 첨부했다.', '', 1, 12);

    R('cr45', 't450', 'ai_claude', 'note', null, '요구사항 추가·변경·취소·복원과 변경 이력을 규칙(core.js)에 구현했다. 화면은 아직 없어 구현 완료로 보고하지 않는다. 구현자의 자체 확인은 참고 자료이며 제3자 검증을 대신하지 않는다.', '자체 규칙 시험(test/core.test.js)', 1, 1);
    Object.values(tasks).filter((t) => t.project_id === 'p0' && t.id !== 't100' && t.id !== 't450').forEach((t, i) =>
      R('c9' + i, t.id, 'ai_claude', 'impl', 'pass', '구현했다. 구현자의 자체 확인은 참고 자료이며 제3자 검증을 대신하지 않는다.', '자체 규칙 시험(test/core.test.js)', 1, 1, { commit: 'c951307', test_passed: 65, test_total: 65 }));
    const materials = [
      { id: 'mt1', task_id: 't4', title: '개발자 사전 인터뷰 요약', kind: '문서', summary: '개발자 5명 인터뷰. 가장 많은 질문: 되돌리면 그사이 쌓인 데이터는 어떻게 되나, 언제까지 되돌릴 수 있나, 잘못 되돌리면 다시 내보낼 수 있나.', allowed: null },
      { id: 'mt2', task_id: 't4', title: '시범 개발팀 비상 연락처', kind: '연락처', summary: '주문개발팀·검색개발팀 팀장과 야간 당번의 개인 연락처.', allowed: ['u_me', 'u_dev', 'u_new'] },
      { id: 'mt3', task_id: 't4', title: '안내문 초안 v3', kind: '문서', summary: '개발팀용 1쪽 안내문. 되돌리기 버튼이 무엇인지, 되돌리면 서비스와 배포 기록에 무엇이 남는지 설명.', allowed: null },
      { id: 'mt4', task_id: 't5', title: '서비스별 배포 금지 시간 조사표', kind: '표', summary: '14개 서비스 중 11곳은 전사 공통 기준(평일 18시 이후와 주말), 3곳은 자체 기준(이용자가 몰리는 시간대).', allowed: null },
      { id: 'mt5', task_id: 't10', title: '10월 점검 누락 사례', kind: '표', summary: '10월에 새로 추가된 서버 4대가 점검 대상 목록에 없어 점검을 받지 않음. 그중 1대는 디스크 사용률 91%.', allowed: null },
      { id: 'mt6', task_id: 't11', title: '11월 관리자 권한 예외 6건', kind: '표', summary: '관리자 권한을 예외로 받은 계정 6건의 사용자와 사유.', allowed: ['u_jisu2', 'u_dev'] },
      { id: 'mt7', task_id: 't13', title: '시범 개발팀 비상 연락처', kind: '연락처', summary: '주문개발팀·검색개발팀 팀장과 야간 당번의 개인 연락처.', allowed: ['u_me', 'u_dev', 'u_new'] },
    ];

    const agents = [
      { id: 'ai_claude', task_id: 't3', last_result: '시간 제한 검사 수정 중. 시험 6건 중 4건 통과.', last_result_at: ago(0.7), last_polled_at: ago(0.04), connected: true, reachable: true },
      { id: 'ai_codex', task_id: 't12', last_result: '보고서 초안 5단계 중 3단계 통과.', last_result_at: ago(3), last_polled_at: ago(0.07), connected: false, reachable: false },
    ];

    const changes = [
      { id: 'g1', project_id: 'p1', task_id: 't3', text: '제3자 기능 검증 실패(현행 기준 2차)', actor_id: 'ai_codex', at: ago(5) },
      { id: 'g2', project_id: 'p1', task_id: 't4', text: '한서윤(플랫폼기획팀) 님에게 인계', actor_id: 'ai_claude', at: ago(2) },
      { id: 'g3', project_id: 'p1', task_id: 't5', text: '막힘: 한서윤(플랫폼기획팀) 님에게 결정 요청', actor_id: 'ai_claude', at: ago(9) },
      { id: 'g4', project_id: 'p1', task_id: 't13', text: '이하람(시스템운영팀) 님에게 인계', actor_id: 'u_dev', at: ago(8) },
      { id: 'g5', project_id: 'p2', task_id: 't10', text: '한서윤(플랫폼기획팀) 님에게 인계', actor_id: 'u_jisu2', at: ago(20) },
      { id: 'g6', project_id: 'p2', task_id: 't12', text: 'Codex 연결 끊김. 현재 상태 확인 안 됨', actor_id: 'ai_codex', at: ago(0.07) },
      { id: 'g7', project_id: 'p2', task_id: 't11', text: '김지수(정보보안팀) 님에게 인계', actor_id: 'u_dev', at: ago(12) },
    ];

    // <journey:p3> 'AI 기록 도구'는 지어낸 예시가 아니다. 구현 AI와 독립 검증 AI가 명령 도구(cli.js)로 실제로 남긴 업무·기록·변경을 그대로 싣는다(시각만 지금 기준으로 옮김).
    const JOURNEY = {"tasks":[{"id":"t101","project_id":"p3","requirement_id":"r31","title":"내게 온 업무 목록과 업무 한 건의 인계 내용을 읽는 명령","status":"doing","assignee_id":"ai_claude","next_owner_id":"ai_claude","next_action":"실사용자 검증을 받은 뒤 업무를 완료 처리한다","blocked_reason":"","goal":"AI가 작업을 시작할 때 이전 대화를 찾지 않고, 명령 한 줄로 자신에게 온 업무와 그 업무의 목표·완료 조건·검증 단계를 읽는다","done_criteria":["THREAD_USER=ai_claude 로 thread inbox 를 실행하면 다음 조치 담당자가 Claude인 업무가 제목·다음 조치·상태와 함께 나온다","thread show <업무 제목의 일부> 를 실행하면 그 업무의 목표, 진행 상황, 완료 조건(몇 차 기준인지), 검증 단계 네 줄, 최근 기록이 나온다","제목 일부가 여러 업무에 맞으면 후보 목록을 보여 주고 멈춘다(임의로 고르지 않는다)"],"criteria_version":1,"criteria_log":[{"version":1,"items":["THREAD_USER=ai_claude 로 thread inbox 를 실행하면 다음 조치 담당자가 Claude인 업무가 제목·다음 조치·상태와 함께 나온다","thread show <업무 제목의 일부> 를 실행하면 그 업무의 목표, 진행 상황, 완료 조건(몇 차 기준인지), 검증 단계 네 줄, 최근 기록이 나온다","제목 일부가 여러 업무에 맞으면 후보 목록을 보여 주고 멈춘다(임의로 고르지 않는다)"],"at":{"$ago":117.714},"by":"ai_claude"}],"current_state":"제3자 기능 검증을 통과했다(코드 변경 번호 c951307, 구현 보고와 같은 번호). 실제 작업에서 써 본 사람의 확인(실사용자 검증)은 아직 받지 않아 완료 처리하지 않았다.","rationale":[],"restricted":null,"decision":null,"track":"build","workers":[],"handoff_from":"ai_verifier","handed_at":{"$ago":117.605},"rev":7,"updated_at":{"$ago":2.067},"state_at":{"$ago":2.067},"done_at":null,"handoff_kind":"result"},{"id":"t110","project_id":"p3","requirement_id":"r32","title":"메모, 진행 상황, 인계, 검증 요청을 남기는 명령","status":"doing","assignee_id":"ai_claude","next_owner_id":"ai_claude","next_action":"실사용자 검증을 받은 뒤 업무를 완료 처리한다","blocked_reason":"","goal":"AI가 일하는 중간과 끝에 명령 한 줄로 메모·진행 상황·인계·검증 요청을 업무에 남겨, 다음 사람이 대화를 읽지 않고 이어받는다","done_criteria":["thread note, thread state 를 실행하면 thread show 의 최근 기록과 진행 상황에 그 내용이 나온다","thread request-review <업무> --to <맡지 않은 사람> 을 실행하면 그 사람의 thread inbox 에 업무가 나오고 검증 단계가 '요청됨'이 된다. 업무를 맡았던 사람을 지정하면 거절한다","thread handoff <업무> --to <사람> --do \"…\" 를 실행하면 업무 담당자와 다음 조치 담당자가 그 사람으로 바뀌고 그 사람의 inbox 에 나온다"],"criteria_version":1,"criteria_log":[{"version":1,"items":["thread note, thread state 를 실행하면 thread show 의 최근 기록과 진행 상황에 그 내용이 나온다","thread request-review <업무> --to <맡지 않은 사람> 을 실행하면 그 사람의 thread inbox 에 업무가 나오고 검증 단계가 '요청됨'이 된다. 업무를 맡았던 사람을 지정하면 거절한다","thread handoff <업무> --to <사람> --do \"…\" 를 실행하면 업무 담당자와 다음 조치 담당자가 그 사람으로 바뀌고 그 사람의 inbox 에 나온다"],"at":{"$ago":117.713},"by":"ai_claude"}],"current_state":"제3자 기능 검증을 통과했다(코드 변경 번호 c951307, 구현 보고와 같은 번호). 실제 작업에서 써 본 사람의 확인(실사용자 검증)은 아직 받지 않아 완료 처리하지 않았다.","rationale":[],"restricted":null,"decision":null,"track":"build","workers":[],"handoff_from":"ai_verifier","handed_at":{"$ago":117.605},"rev":7,"updated_at":{"$ago":2.067},"state_at":{"$ago":2.067},"done_at":null,"handoff_kind":"result"},{"id":"t119","project_id":"p3","requirement_id":"r33","title":"구현 보고에 코드 변경 번호와 시험 결과를 도구가 직접 읽어 붙이기","status":"doing","assignee_id":"ai_claude","next_owner_id":"ai_claude","next_action":"실사용자 검증을 받은 뒤 업무를 완료 처리한다","blocked_reason":"","goal":"구현 보고의 근거(코드 변경 번호, 시험 건수)를 사람이나 AI가 손으로 적지 않고, 도구가 저장소와 시험 명령에서 직접 읽어 붙인다","done_criteria":["thread impl <업무> \"…\" --test \"node --test thread/test/core.test.js\" 를 실행하면 도구가 시험을 돌리고, 저장소의 현재 코드 변경 번호(git rev-parse --short HEAD 와 같은 값)와 통과 건수를 기록에 붙인다. 붙은 값은 화면의 업무 상세나 GET /api/tasks/<id> 의 records[].proof 에서 본다","시험 명령이 실패하면(예: --test \"node -e 'process.exit(1)'\") 구현 완료 보고를 남기지 않는다","커밋되지 않은 변경이 있는 저장소나 git 저장소 밖에서 thread impl 을 실행하면 거절한다"],"criteria_version":1,"criteria_log":[{"version":1,"items":["thread impl <업무> \"…\" --test \"node --test thread/test/core.test.js\" 를 실행하면 도구가 시험을 돌리고, 저장소의 현재 코드 변경 번호(git rev-parse --short HEAD 와 같은 값)와 통과 건수를 기록에 붙인다. 붙은 값은 화면의 업무 상세나 GET /api/tasks/<id> 의 records[].proof 에서 본다","시험 명령이 실패하면(예: --test \"node -e 'process.exit(1)'\") 구현 완료 보고를 남기지 않는다","커밋되지 않은 변경이 있는 저장소나 git 저장소 밖에서 thread impl 을 실행하면 거절한다"],"at":{"$ago":117.713},"by":"ai_claude"}],"current_state":"제3자 기능 검증을 통과했다(코드 변경 번호 c951307, 구현 보고와 같은 번호). 실제 작업에서 써 본 사람의 확인(실사용자 검증)은 아직 받지 않아 완료 처리하지 않았다.","rationale":[],"restricted":null,"decision":null,"track":"build","workers":[],"handoff_from":"ai_verifier","handed_at":{"$ago":117.604},"rev":7,"updated_at":{"$ago":2.067},"state_at":{"$ago":2.067},"done_at":null,"handoff_kind":"result"},{"id":"t128","project_id":"p3","requirement_id":"r34","title":"요구사항 아래에 업무를 등록하는 명령","status":"doing","assignee_id":"ai_claude","next_owner_id":"ai_claude","next_action":"실사용자 검증을 받은 뒤 업무를 완료 처리한다","blocked_reason":"","goal":"요구사항에 업무가 없을 때 AI가 명령 한 줄로 목표·완료 조건·다음 조치를 갖춘 업무를 등록한다","done_criteria":["thread new --req <요구사항 id> --title … --goal … --criteria … --next … 를 실행하면 thread project <프로젝트> 에서 그 요구사항 아래에 업무가 나오고, 등록한 주체가 업무 담당자가 된다","완료 조건이 없거나, 없는 요구사항 id 이거나, 같은 요구사항에 같은 제목이 이미 있으면 거절하고 이유를 말한다"],"criteria_version":1,"criteria_log":[{"version":1,"items":["thread new --req <요구사항 id> --title … --goal … --criteria … --next … 를 실행하면 thread project <프로젝트> 에서 그 요구사항 아래에 업무가 나오고, 등록한 주체가 업무 담당자가 된다","완료 조건이 없거나, 없는 요구사항 id 이거나, 같은 요구사항에 같은 제목이 이미 있으면 거절하고 이유를 말한다"],"at":{"$ago":117.713},"by":"ai_claude"}],"current_state":"제3자 기능 검증을 통과했다(코드 변경 번호 c951307, 구현 보고와 같은 번호). 실제 작업에서 써 본 사람의 확인(실사용자 검증)은 아직 받지 않아 완료 처리하지 않았다.","rationale":[],"restricted":null,"decision":null,"track":"build","workers":[],"handoff_from":"ai_verifier","handed_at":{"$ago":117.604},"rev":7,"updated_at":{"$ago":2.067},"state_at":{"$ago":2.067},"done_at":null,"handoff_kind":"result"},{"id":"t137","project_id":"p3","requirement_id":"r35","title":"선택지와 권고를 붙여 사람에게 결정을 요청하는 명령","status":"doing","assignee_id":"ai_claude","next_owner_id":"ai_claude","next_action":"실사용자 검증을 받은 뒤 업무를 완료 처리한다","blocked_reason":"","goal":"사람이 정해야 할 일을 AI가 대신 정하지 않고, 질문·선택지(각각의 영향과 선택 시 다음 조치)·권고를 붙여 결정권자에게 올린다","done_criteria":["thread ask <업무> --question … --reason … --owner <사람> --option \"이름|영향|선택 시 다음 조치|담당자\" (2개 이상) [--recommend N] 을 실행하면 업무가 막힘이 되고, 결정권자의 thread inbox '결정 대기'에 질문이 나온다","결정권자로 AI를 지정하거나 선택지가 1개뿐이면 거절한다","권고한 선택지는 화면의 결정 화면이나 GET /api/tasks/<id> 의 decision.recommended 에서 확인된다"],"criteria_version":1,"criteria_log":[{"version":1,"items":["thread ask <업무> --question … --reason … --owner <사람> --option \"이름|영향|선택 시 다음 조치|담당자\" (2개 이상) [--recommend N] 을 실행하면 업무가 막힘이 되고, 결정권자의 thread inbox '결정 대기'에 질문이 나온다","결정권자로 AI를 지정하거나 선택지가 1개뿐이면 거절한다","권고한 선택지는 화면의 결정 화면이나 GET /api/tasks/<id> 의 decision.recommended 에서 확인된다"],"at":{"$ago":117.713},"by":"ai_claude"}],"current_state":"제3자 기능 검증을 통과했다(코드 변경 번호 c951307, 구현 보고와 같은 번호). 실제 작업에서 써 본 사람의 확인(실사용자 검증)은 아직 받지 않아 완료 처리하지 않았다.","rationale":[],"restricted":null,"decision":null,"track":"build","workers":[],"handoff_from":"ai_verifier","handed_at":{"$ago":117.604},"rev":7,"updated_at":{"$ago":2.067},"state_at":{"$ago":2.067},"done_at":null,"handoff_kind":"result"},{"id":"t146","project_id":"p3","requirement_id":"r36","title":"Thread 기록 스킬 안내문(언제 무엇을 기록하고, 보고에서는 업무를 제목으로 부른다)","status":"doing","assignee_id":"ai_claude","next_owner_id":"ai_claude","next_action":"실사용자 검증을 받은 뒤 업무를 완료 처리한다","blocked_reason":"","goal":"Claude Code가 작업을 시작하고 마칠 때 무엇을 Thread에 읽고 남길지 스킬 문서 한 곳에서 안내받고, 사람에게 보고할 때 업무를 번호가 아닌 제목으로 부른다","done_criteria":[".claude/skills/thread/SKILL.md 의 '언제 무엇을 하는가' 표에 나오는 명령 10개(inbox, show, new, note, state, impl, ask, request-review, handoff, verify)가 모두 thread help 에 있다","같은 문서의 '사람에게 보고할 때'에 업무를 id나 약어가 아니라 제목으로 부르라는 규칙이 있다","도구가 저장한 뒤 내는 안내가 업무를 제목으로 말한다(예: thread note 실행 결과가 '메모를 남겼습니다: <업무 제목>')"],"criteria_version":1,"criteria_log":[{"version":1,"items":[".claude/skills/thread/SKILL.md 의 '언제 무엇을 하는가' 표에 나오는 명령 10개(inbox, show, new, note, state, impl, ask, request-review, handoff, verify)가 모두 thread help 에 있다","같은 문서의 '사람에게 보고할 때'에 업무를 id나 약어가 아니라 제목으로 부르라는 규칙이 있다","도구가 저장한 뒤 내는 안내가 업무를 제목으로 말한다(예: thread note 실행 결과가 '메모를 남겼습니다: <업무 제목>')"],"at":{"$ago":117.687},"by":"ai_claude"}],"current_state":"제3자 기능 검증을 통과했다(코드 변경 번호 c951307, 구현 보고와 같은 번호). 실제 작업에서 써 본 사람의 확인(실사용자 검증)은 아직 받지 않아 완료 처리하지 않았다.","rationale":[],"restricted":null,"decision":null,"track":"build","workers":[],"handoff_from":"ai_verifier","handed_at":{"$ago":117.604},"rev":7,"updated_at":{"$ago":2.067},"state_at":{"$ago":2.067},"done_at":null,"handoff_kind":"result"},{"id":"t155","project_id":"p3","requirement_id":"r37","title":"메모는 업무 안에만 남기고 변경 목록에는 올리지 않기","status":"doing","assignee_id":"ai_claude","next_owner_id":"ai_claude","next_action":"실사용자 검증을 받은 뒤 업무를 완료 처리한다","blocked_reason":"","goal":"AI가 남기는 자잘한 메모가 사람의 변경 목록을 채우지 않게 하고, 업무 등록·상태 변경·구현 보고·검증 요청·결정 요청처럼 사람이 알아야 할 변화만 변경 목록에 올린다","done_criteria":["thread note 로 남긴 메모는 thread show 의 최근 기록에 나오지만, 한서윤 님의 변경 목록(홈 화면, 또는 한서윤 님으로 GET /api/home 한 결과의 since.changes)에는 나오지 않는다","같은 업무의 업무 등록, 상태 변경, 구현 완료 보고, 검증 요청은 그 변경 목록에 나온다"],"criteria_version":1,"criteria_log":[{"version":1,"items":["thread note 로 남긴 메모는 thread show 의 최근 기록에 나오지만, 한서윤 님의 변경 목록(홈 화면, 또는 한서윤 님으로 GET /api/home 한 결과의 since.changes)에는 나오지 않는다","같은 업무의 업무 등록, 상태 변경, 구현 완료 보고, 검증 요청은 그 변경 목록에 나온다"],"at":{"$ago":117.687},"by":"ai_claude"}],"current_state":"제3자 기능 검증을 통과했다(코드 변경 번호 c951307, 구현 보고와 같은 번호). 실제 작업에서 써 본 사람의 확인(실사용자 검증)은 아직 받지 않아 완료 처리하지 않았다.","rationale":[],"restricted":null,"decision":null,"track":"build","workers":[],"handoff_from":"ai_verifier","handed_at":{"$ago":117.604},"rev":8,"updated_at":{"$ago":2.067},"state_at":{"$ago":2.067},"done_at":null,"handoff_kind":"result"},{"id":"t165","project_id":"p3","requirement_id":"r43","title":"기존 Claude Code 세션 파일을 미리 보고 업무 한 건과 메모로 가져오는 명령","status":"doing","assignee_id":"ai_claude","next_owner_id":"ai_claude","next_action":"실사용자 검증을 받은 뒤 업무를 완료 처리한다","blocked_reason":"","goal":"이미 다른 Claude Code 세션에서 하던 작업을, 사람이 미리 보고 확정한 뒤 Thread의 업무 한 건과 메모 한 건으로 옮긴다. 옮긴 내용은 확인된 결과가 아니므로 검증 단계는 채우지 않는다","done_criteria":["thread import <세션 파일.jsonl> --req <요구사항 id> 를 --confirm 없이 실행하면 업무 제목, 목표, 완료 조건, 메모로 남길 내용을 보여 주고 아무것도 저장하지 않는다(thread project 의 업무 수가 그대로다)","Claude Code 세션 파일이 아닌 파일을 주면 거절한다"],"criteria_version":1,"criteria_log":[{"version":1,"items":["thread import <세션 파일.jsonl> --req <요구사항 id> 를 --confirm 없이 실행하면 업무 제목, 목표, 완료 조건, 메모로 남길 내용을 보여 주고 아무것도 저장하지 않는다(thread project 의 업무 수가 그대로다)","Claude Code 세션 파일이 아닌 파일을 주면 거절한다"],"at":{"$ago":117.687},"by":"ai_claude"}],"current_state":"제3자 기능 검증을 통과했다(코드 변경 번호 c951307, 구현 보고와 같은 번호). 실제 작업에서 써 본 사람의 확인(실사용자 검증)은 아직 받지 않아 완료 처리하지 않았다.","rationale":[],"restricted":null,"decision":null,"track":"build","workers":[],"handoff_from":"ai_verifier","handed_at":{"$ago":117.604},"rev":7,"updated_at":{"$ago":2.067},"state_at":{"$ago":2.067},"done_at":null,"handoff_kind":"result"},{"id":"t174","project_id":"p3","requirement_id":"r44","title":"검증 기록에 검증자가 본 코드 변경 번호를 남기고 구현 보고의 번호와 대조하기","status":"doing","assignee_id":"ai_claude","next_owner_id":"ai_claude","next_action":"실사용자 검증을 받은 뒤 업무를 완료 처리한다","blocked_reason":"","goal":"검증자가 실제로 본 코드가 구현 보고가 가리키는 코드와 같은지 알 수 있게, 검증 기록에 검증자 쪽 코드 변경 번호를 남기고 구현 보고의 번호와 대조한다","done_criteria":["thread verify 를 실행하면 검증 기록에 검증자가 실행한 저장소의 코드 변경 번호가 붙는다(화면의 업무 상세나 GET /api/tasks/<id> 의 records[].proof.commit 에서 확인)","구현 보고의 번호와 검증 기록의 번호를 thread show 에서 함께 볼 수 있다","두 번호가 다르면 도구나 화면이 다르다는 것을 알려 준다"],"criteria_version":1,"criteria_log":[{"version":1,"items":["thread verify 를 실행하면 검증 기록에 검증자가 실행한 저장소의 코드 변경 번호가 붙는다(화면의 업무 상세나 GET /api/tasks/<id> 의 records[].proof.commit 에서 확인)","구현 보고의 번호와 검증 기록의 번호를 thread show 에서 함께 볼 수 있다","두 번호가 다르면 도구나 화면이 다르다는 것을 알려 준다"],"at":{"$ago":117.686},"by":"ai_claude"}],"current_state":"제3자 기능 검증을 통과했다(코드 변경 번호 4247ffb, 구현 보고와 같은 번호). 검증자가 조건 밖에서 찾은 사소한 문제 세 건은 검증 기록에 적혀 있다. 실사용자 검증은 아직 받지 않아 완료 처리하지 않았다.","rationale":[],"restricted":null,"decision":null,"track":"build","workers":[],"handoff_from":"ai_verifier","handed_at":{"$ago":2.01},"rev":9,"updated_at":{"$ago":2},"state_at":{"$ago":2},"done_at":null,"handoff_kind":"result"},{"id":"t179","project_id":"p3","requirement_id":"r31","title":"Thread 서버를 어디에 띄워 실제 작업에 쓸지 정한다","status":"blocked","assignee_id":"ai_claude","next_owner_id":"u_me","next_action":"결정한다: Thread 서버를 어디에 띄워 AI 기록 도구를 실제 작업에 쓸까요?","blocked_reason":"서버가 떠 있지 않으면 명령 도구가 아무것도 읽고 쓰지 못한다. 어디에 띄울지는 보안과 운영 배포에 걸린 일이라 AI가 정하지 않는다.","goal":"명령 도구는 떠 있는 Thread 서버가 있어야 읽고 쓸 수 있다. 실제 작업에 쓰려면 서버를 어디에 둘지 정해야 하고, 운영 배포는 소유자의 승인이 따로 필요하므로 한서윤 님의 결정을 받는다","done_criteria":["한서윤 님이 선택지 중 하나를 골랐고 그 결정이 이 업무의 기록에 남았다"],"criteria_version":1,"criteria_log":[{"version":1,"items":["한서윤 님이 선택지 중 하나를 골랐고 그 결정이 이 업무의 기록에 남았다"],"at":{"$ago":117.686},"by":"ai_claude"}],"current_state":"한서윤 님에게 결정을 요청했다. 답을 기다린다. 권고는 '내 PC에서만 띄워 쓴다'.","rationale":[],"restricted":null,"decision":{"question":"Thread 서버를 어디에 띄워 AI 기록 도구를 실제 작업에 쓸까요?","why":"운영 배포는 소유자의 승인이 따로 필요하다","owner_id":"u_me","requested_by":"ai_claude","requested_at":{"$ago":117.686},"recommended":"a","unblocks":true,"options":[{"id":"a","label":"내 PC에서만 띄워 쓴다","effect":"한서윤 님 PC에서 하는 작업만 기록되고 다른 사람은 볼 수 없다. 운영 배포 승인은 필요 없다.","next_action":"한서윤 님 PC에서 node thread/server.js 로 서버를 띄우고, 실제 작업 한 건을 Claude가 이 도구로 기록해 본다","next_owner_id":"u_me"},{"id":"b","label":"팀이 함께 쓰는 서버에 올린다(운영 배포 승인 필요)","effect":"팀이 같은 기록을 함께 본다. 다만 지금은 로그인이 없고 서버가 같은 PC의 접속만 받게 되어 있어, 접근 제한을 먼저 만들고 운영 배포 승인을 받아야 한다.","next_action":"접근 제한 방법을 정하고 운영 배포 승인 절차를 시작한다","next_owner_id":"u_me"},{"id":"c","label":"아직 띄우지 않고 시연 자료로만 본다","effect":"실제 작업은 Thread에 기록되지 않고, 진행 상황은 계속 대화 안에만 남는다.","next_action":"가상 데이터 시연본으로만 확인하고, 서버를 띄울지는 나중에 다시 정한다","next_owner_id":"u_me"}],"chosen":null,"chosen_at":null},"track":"check","workers":[],"handoff_from":"ai_claude","handed_at":{"$ago":117.686},"rev":4,"updated_at":{"$ago":117.683},"state_at":{"$ago":117.683},"handoff_kind":"decision","done_at":null}],"records":[{"id":"c103","task_id":"t101","author_id":"ai_claude","kind":"edit","outcome":null,"body":"상태: 시작 전 → 진행 중\n진행 상황: 아직 시작하지 않음. → 명령을 직접 실행해 동작을 확인했다. 제3자 기능 검증은 아직 받지 않았다.","evidence":"","criteria_version":1,"at":{"$ago":117.714}},{"id":"c105","task_id":"t101","author_id":"ai_claude","kind":"note","outcome":null,"body":"직접 실행한 것(이 서버): thread inbox → '알림 링크로 로그인 없이 예약을 변경하게 한다' 1건이 다음 조치와 함께 나옴. thread show \"알림 링크로 로그인 없이\" → 목표, 진행 상황, 완료 조건(현행 기준 2차) 3줄, 판단 근거, 검증 단계 4줄, 최근 기록 5건이 나옴. thread show \"한다\" → 여러 업무가 맞아 후보 목록만 보여 주고 멈춤. thread projects / project / people 도 실행해 요구사항 id와 사용자 id를 읽음. 알아 둘 점: show는 결정 대기 중인 업무의 질문만 보여 주고 선택지·권고는 보여 주지 않는다. 자동 시험(node --test thread/test/core.test.js)은 서버 규칙 시험이다. 명령 도구(thread/cli.js) 자체의 자동 시험은 없어서 도구는 직접 실행해 확인했다.","evidence":"","proof":null,"criteria_version":1,"at":{"$ago":117.714}},{"id":"c106","task_id":"t101","author_id":"ai_claude","kind":"impl","outcome":"pass","body":"읽기 명령 inbox, show, projects, project, people 이 thread/cli.js 에 들어 있고, 직접 실행해 인계 내용이 나오는 것을 확인했다. 구현자의 자체 확인이며 제3자 검증을 대신하지 않는다.","evidence":"이 서버에서 ai_claude로 thread inbox, thread show \"알림 링크로 로그인 없이\", thread show \"한다\"(후보만 보여 주고 멈춤)를 실행했다. 붙은 시험 건수는 서버 규칙 시험(node --test thread/test/core.test.js)이며 명령 도구 자체의 자동 시험은 없다.","proof":{"commit":"c951307","test_passed":65,"test_total":65},"criteria_version":1,"at":{"$ago":117.713}},{"id":"c108","task_id":"t101","author_id":"ai_claude","kind":"review_req","outcome":null,"body":"제3자 기능 검증을 요청한다.","evidence":"","proof":null,"criteria_version":1,"at":{"$ago":117.713}},{"id":"c112","task_id":"t110","author_id":"ai_claude","kind":"edit","outcome":null,"body":"상태: 시작 전 → 진행 중\n진행 상황: 아직 시작하지 않음. → 명령을 직접 실행해 동작을 확인했다. 제3자 기능 검증은 아직 받지 않았다.","evidence":"","criteria_version":1,"at":{"$ago":117.713}},{"id":"c114","task_id":"t110","author_id":"ai_claude","kind":"note","outcome":null,"body":"직접 실행한 것. 이 서버: 이 프로젝트의 업무마다 thread note, thread state, thread request-review 를 실제로 썼다. 연습용 서버(같은 코드, 별도 상태 파일, 포트 8794): thread handoff \"연습용 업무 다\" --to \"제3자 검증자\" --do \"이어서 조건을 채운다\" → 업무 담당자와 다음 조치 담당자가 제3자 검증자로 바뀌고 그 사람의 inbox 에 나옴. --do 없이 실행하면 '인계 후 조치를 적어 주세요'로 거절. thread request-review --to ai_claude(맡은 사람) → 지정할 수 있는 사람 목록만 보여 주고 멈춤. thread state --status blocked 를 사유 없이 실행하면 '막힘 상태에는 이유를 적어 주세요'로 거절. 인계는 담당자를 바꾸므로 실제 기록(이 서버)에서는 하지 않았다. 자동 시험(node --test thread/test/core.test.js)은 서버 규칙 시험이다. 명령 도구(thread/cli.js) 자체의 자동 시험은 없어서 도구는 직접 실행해 확인했다.","evidence":"","proof":null,"criteria_version":1,"at":{"$ago":117.713}},{"id":"c115","task_id":"t110","author_id":"ai_claude","kind":"impl","outcome":"pass","body":"쓰기 명령 note, state, handoff, request-review 가 thread/cli.js 에 들어 있고, 직접 실행해 기록·담당자 변경·요청이 반영되는 것을 확인했다. 구현자의 자체 확인이며 제3자 검증을 대신하지 않는다.","evidence":"note·state·request-review 는 이 서버의 이 프로젝트 업무들에 실제로 실행했다. handoff 와 거절되는 경우들은 연습용 서버(같은 코드, 별도 상태 파일, 포트 8794)에서 실행했다(자세한 명령은 이 업무의 메모). 붙은 시험 건수는 서버 규칙 시험이며 명령 도구 자체의 자동 시험은 없다.","proof":{"commit":"c951307","test_passed":65,"test_total":65},"criteria_version":1,"at":{"$ago":117.713}},{"id":"c117","task_id":"t110","author_id":"ai_claude","kind":"review_req","outcome":null,"body":"제3자 기능 검증을 요청한다.","evidence":"","proof":null,"criteria_version":1,"at":{"$ago":117.713}},{"id":"c121","task_id":"t119","author_id":"ai_claude","kind":"edit","outcome":null,"body":"상태: 시작 전 → 진행 중\n진행 상황: 아직 시작하지 않음. → 명령을 직접 실행해 동작을 확인했다. 제3자 기능 검증은 아직 받지 않았다.","evidence":"","criteria_version":1,"at":{"$ago":117.713}},{"id":"c123","task_id":"t119","author_id":"ai_claude","kind":"note","outcome":null,"body":"직접 실행한 것(연습용 서버(같은 코드, 별도 상태 파일, 포트 8794)): thread impl \"연습용 업무 가\" \"구현했다\" --test \"node --test thread/test/core.test.js\" → '시험 65건 중 65건 통과', 코드 변경 번호 c951307(저장소 HEAD)로 기록됨. GET /api/tasks/<id> 로 보니 proof 가 {commit: c951307, test_passed: 65, test_total: 65}. --test \"node -e 'process.exit(1)'\" → '시험이 모두 통과하지 않았습니다. 구현 완료 보고를 남기지 않았습니다.' 커밋되지 않은 파일이 있는 임시 저장소에서 impl → '커밋되지 않은 변경이 있습니다'로 거절. /tmp(저장소 밖)에서 impl → 'git 저장소 안에서 실행해 주세요'로 거절. 알아 둘 점: 건수를 읽을 수 없는 시험 명령은 종료 코드가 0이면 코드 변경 번호만 붙여 기록한다. thread show 에는 붙은 번호와 건수가 나오지 않는다(저장 직후 출력과 화면·API 에서만 보임). --allow-dirty 는 실행해 보지 않았다.","evidence":"","proof":null,"criteria_version":1,"at":{"$ago":117.713}},{"id":"c124","task_id":"t119","author_id":"ai_claude","kind":"impl","outcome":"pass","body":"thread impl 과 thread verify 가 코드 변경 번호를 저장소에서, 시험 건수를 시험 명령의 출력에서 직접 읽어 붙인다. 이 보고의 번호와 건수도 그렇게 붙은 것이다. 구현자의 자체 확인이며 제3자 검증을 대신하지 않는다.","evidence":"이 보고에 붙은 코드 변경 번호와 시험 건수는 도구가 방금 직접 읽은 값이다(시험 명령 ‘node --test thread/test/core.test.js’). 실패한 시험, 커밋되지 않은 변경, 저장소 밖 실행이 거절되는 것은 연습용 서버(같은 코드, 별도 상태 파일, 포트 8794)와 임시 저장소에서 확인했다(자세한 명령은 이 업무의 메모).","proof":{"commit":"c951307","test_passed":65,"test_total":65},"criteria_version":1,"at":{"$ago":117.713}},{"id":"c126","task_id":"t119","author_id":"ai_claude","kind":"review_req","outcome":null,"body":"제3자 기능 검증을 요청한다.","evidence":"","proof":null,"criteria_version":1,"at":{"$ago":117.713}},{"id":"c130","task_id":"t128","author_id":"ai_claude","kind":"edit","outcome":null,"body":"상태: 시작 전 → 진행 중\n진행 상황: 아직 시작하지 않음. → 명령을 직접 실행해 동작을 확인했다. 제3자 기능 검증은 아직 받지 않았다.","evidence":"","criteria_version":1,"at":{"$ago":117.713}},{"id":"c132","task_id":"t128","author_id":"ai_claude","kind":"note","outcome":null,"body":"직접 실행한 것. 이 서버: 이 프로젝트의 업무는 모두 thread new 로 등록한다(이 업무 포함). 연습용 서버(같은 코드, 별도 상태 파일, 포트 8794): 같은 제목으로 다시 등록 → '같은 요구사항에 같은 제목의 업무가 이미 있습니다.' --req r99 → '요구사항을 찾을 수 없습니다.' --criteria 없이 → '완료 조건은 1~20줄, 한 줄에 300자까지 입력해 주세요.' --check 를 붙이면 만드는 업무가 아닌 검수 업무로 등록되고, 그 업무에 thread impl 을 하면 거절한다. 자동 시험(node --test thread/test/core.test.js)은 서버 규칙 시험이다. 명령 도구(thread/cli.js) 자체의 자동 시험은 없어서 도구는 직접 실행해 확인했다.","evidence":"","proof":null,"criteria_version":1,"at":{"$ago":117.713}},{"id":"c133","task_id":"t128","author_id":"ai_claude","kind":"impl","outcome":"pass","body":"thread new 가 thread/cli.js 에 들어 있고, 이 프로젝트의 업무를 모두 이 명령으로 등록했다. 구현자의 자체 확인이며 제3자 검증을 대신하지 않는다.","evidence":"이 서버에서 thread new 로 이 프로젝트의 업무를 등록했고 thread project \"AI 기록 도구\" 에 요구사항별로 나온다. 거절되는 세 경우는 연습용 서버(같은 코드, 별도 상태 파일, 포트 8794)에서 실행했다(이 업무의 메모). 붙은 시험 건수는 서버 규칙 시험이며 명령 도구 자체의 자동 시험은 없다.","proof":{"commit":"c951307","test_passed":65,"test_total":65},"criteria_version":1,"at":{"$ago":117.713}},{"id":"c135","task_id":"t128","author_id":"ai_claude","kind":"review_req","outcome":null,"body":"제3자 기능 검증을 요청한다.","evidence":"","proof":null,"criteria_version":1,"at":{"$ago":117.713}},{"id":"c139","task_id":"t137","author_id":"ai_claude","kind":"edit","outcome":null,"body":"상태: 시작 전 → 진행 중\n진행 상황: 아직 시작하지 않음. → 명령을 직접 실행해 동작을 확인했다. 제3자 기능 검증은 아직 받지 않았다.","evidence":"","criteria_version":1,"at":{"$ago":117.713}},{"id":"c141","task_id":"t137","author_id":"ai_claude","kind":"note","outcome":null,"body":"직접 실행한 것. 연습용 서버(같은 코드, 별도 상태 파일, 포트 8794): thread ask \"연습용 업무 라\" --question … --owner 한서윤 --option 2개 --recommend 2 → '결정을 요청했습니다 … 결정권자 한서윤(제품기획팀)', 업무가 막힘이 되고 한서윤 님의 inbox 결정 대기에 나옴. API 로 보니 recommended 가 두 번째 선택지. --owner ai_verifier → 지정할 수 있는 사람(한서윤)만 보여 주고 멈춤. 선택지 1개 → '선택지는 2~5개여야 합니다.' 대기 중에 다시 ask → '이미 결정 대기 중인 요청이 있습니다.' 이 서버: 'Thread 서버를 어디에 띄워 실제 작업에 쓸지 정한다' 업무에 실제 결정 요청 한 건을 이 명령으로 올린다. 알아 둘 점: thread show 는 질문과 결정권자만 보여 주고 선택지·권고는 보여 주지 않는다. 도움말에 없는 --why 선택 항목이 있다. 자동 시험(node --test thread/test/core.test.js)은 서버 규칙 시험이다. 명령 도구(thread/cli.js) 자체의 자동 시험은 없어서 도구는 직접 실행해 확인했다.","evidence":"","proof":null,"criteria_version":1,"at":{"$ago":117.713}},{"id":"c142","task_id":"t137","author_id":"ai_claude","kind":"impl","outcome":"pass","body":"thread ask 가 thread/cli.js 에 들어 있고, 직접 실행해 업무가 막힘으로 바뀌고 결정권자에게 넘어가는 것을 확인했다. 구현자의 자체 확인이며 제3자 검증을 대신하지 않는다.","evidence":"연습용 서버(같은 코드, 별도 상태 파일, 포트 8794)에서 thread ask 를 선택지 2개와 --recommend 2 로 실행해 한서윤 님의 결정 대기에 나오는 것, 거절되는 세 경우를 확인했다(이 업무의 메모). 붙은 시험 건수는 서버 규칙 시험이며 명령 도구 자체의 자동 시험은 없다.","proof":{"commit":"c951307","test_passed":65,"test_total":65},"criteria_version":1,"at":{"$ago":117.713}},{"id":"c144","task_id":"t137","author_id":"ai_claude","kind":"review_req","outcome":null,"body":"제3자 기능 검증을 요청한다.","evidence":"","proof":null,"criteria_version":1,"at":{"$ago":117.713}},{"id":"c148","task_id":"t146","author_id":"ai_claude","kind":"edit","outcome":null,"body":"상태: 시작 전 → 진행 중\n진행 상황: 아직 시작하지 않음. → 스킬 문서와 도구 출력을 직접 확인했다. 제3자 기능 검증은 아직 받지 않았다.","evidence":"","criteria_version":1,"at":{"$ago":117.687}},{"id":"c150","task_id":"t146","author_id":"ai_claude","kind":"note","outcome":null,"body":"직접 확인한 것: 스킬 문서의 표에 있는 명령 10개가 모두 thread help 에 있음(낱말 검색으로 대조). '사람에게 보고할 때' 항목에 '제목으로 부른다' 규칙이 있음. 이 프로젝트를 기록하는 동안 note·state·impl·request-review 의 결과 안내가 모두 업무 제목으로 나옴. 이 작업을 한 Claude Code 세션의 스킬 목록에 thread 스킬이 올라와 있음. 확인하지 않은 것: 새 세션에서 사람이 시키지 않아도 스킬이 알맞은 때에 불려 오는지, AI가 실제 보고에서 제목 규칙을 늘 지키는지(문서가 그렇게 안내한다는 것까지만 확인). 문서라서 자동 시험은 붙이지 않았다.","evidence":"","proof":null,"criteria_version":1,"at":{"$ago":117.687}},{"id":"c151","task_id":"t146","author_id":"ai_claude","kind":"impl","outcome":"pass","body":"스킬 문서 .claude/skills/thread/SKILL.md 가 언제 어떤 명령으로 무엇을 기록할지와, 보고에서 업무를 제목으로 부르는 규칙을 안내한다. 구현자의 자체 확인이며 제3자 검증을 대신하지 않는다.","evidence":"스킬 문서의 표에 있는 명령 10개를 thread help 와 대조했고, '제목으로 부른다' 규칙이 문서에 있는 것을 확인했다. 문서라서 시험 건수는 붙이지 않았다. 새 세션에서 스킬이 저절로 불려 오는지는 확인하지 않았다.","proof":{"commit":"c951307","test_passed":null,"test_total":null},"criteria_version":1,"at":{"$ago":117.687}},{"id":"c153","task_id":"t146","author_id":"ai_claude","kind":"review_req","outcome":null,"body":"제3자 기능 검증을 요청한다.","evidence":"","proof":null,"criteria_version":1,"at":{"$ago":117.687}},{"id":"c157","task_id":"t155","author_id":"ai_claude","kind":"edit","outcome":null,"body":"상태: 시작 전 → 진행 중\n진행 상황: 아직 시작하지 않음. → 명령을 직접 실행해 동작을 확인했다. 제3자 기능 검증은 아직 받지 않았다.","evidence":"","criteria_version":1,"at":{"$ago":117.687}},{"id":"c159","task_id":"t155","author_id":"ai_claude","kind":"note","outcome":null,"body":"변경 목록 확인용 메모. 이 메모는 변경 목록에 나오면 안 된다.","evidence":"","proof":null,"criteria_version":1,"at":{"$ago":117.687}},{"id":"c160","task_id":"t155","author_id":"ai_claude","kind":"note","outcome":null,"body":"직접 실행한 것(이 서버): 이 업무에 thread note 로 메모를 남기고 한서윤 님으로 GET /api/home 을 읽었다. 한서윤 님의 변경 목록에서 AI 기록 도구 프로젝트의 변경은 26건: 업무 등록 7건, 상태 변경 7건, 구현 완료 6건, 검증 요청 6건. 이 업무의 변경은 2건(상태: 진행 중 / 업무 등록)이고 방금 남긴 메모는 없음. 그때까지 이 프로젝트에 남긴 메모 7건은 한 건도 변경 목록에 없었다. 메모는 thread show 의 최근 기록에는 나온다. 알아 둘 점: 명령 도구에는 변경 목록을 읽는 명령이 없어서 이 확인만 서버 주소를 직접 읽었다(읽기만 함). 진행 상황 글만 고친 것도 변경 목록에 올라가지 않는다(연습용 서버(같은 코드, 별도 상태 파일, 포트 8794)에서 확인). 자동 시험(node --test thread/test/core.test.js)은 서버 규칙 시험이다. 명령 도구(thread/cli.js) 자체의 자동 시험은 없어서 도구는 직접 실행해 확인했다.","evidence":"","proof":null,"criteria_version":1,"at":{"$ago":117.687}},{"id":"c161","task_id":"t155","author_id":"ai_claude","kind":"impl","outcome":"pass","body":"thread note 로 남긴 메모는 업무의 기록에만 남고 변경 목록에는 올라가지 않는다. 업무 등록, 상태 변경, 구현 보고, 검증 요청은 올라간다. 구현자의 자체 확인이며 제3자 검증을 대신하지 않는다.","evidence":"이 서버에서 메모를 남긴 뒤 한서윤 님의 변경 목록을 읽어 확인했다. 한서윤 님의 변경 목록에서 AI 기록 도구 프로젝트의 변경은 26건: 업무 등록 7건, 상태 변경 7건, 구현 완료 6건, 검증 요청 6건. 이 업무의 변경은 2건(상태: 진행 중 / 업무 등록)이고 방금 남긴 메모는 없음. 변경 목록은 명령 도구로 읽을 수 없어 서버 주소(GET /api/home)를 직접 읽었다.","proof":{"commit":"c951307","test_passed":65,"test_total":65},"criteria_version":1,"at":{"$ago":117.687}},{"id":"c163","task_id":"t155","author_id":"ai_claude","kind":"review_req","outcome":null,"body":"제3자 기능 검증을 요청한다.","evidence":"","proof":null,"criteria_version":1,"at":{"$ago":117.687}},{"id":"c167","task_id":"t165","author_id":"ai_claude","kind":"edit","outcome":null,"body":"상태: 시작 전 → 진행 중\n진행 상황: 아직 시작하지 않음. → 명령을 직접 실행해 동작을 확인했다. 제3자 기능 검증은 아직 받지 않았다.","evidence":"","criteria_version":1,"at":{"$ago":117.687}},{"id":"c169","task_id":"t165","author_id":"ai_claude","kind":"note","outcome":null,"body":"직접 실행한 것. 이 서버: 이 작업을 하고 있는 실제 Claude Code 세션 파일(/root/.claude/projects/-home-user-easyseop/ 아래, 약 72MB)로 thread import <파일> --req r43 → 업무 제목, 목표, 완료 조건, 사람이 요청한 것(처음 3건과 마지막 5건), 바뀐 파일, AI의 마지막 보고를 보여 주고 저장하지 않음(실행 전후 이 프로젝트의 업무 수 7 → 7). 연습용 서버(같은 코드, 별도 상태 파일, 포트 8794): 같은 파일의 사본으로 --title \"가져오기 연습\" --criteria \"사람이 확인했다\" --confirm → 업무 한 건(시작 전, 검증 단계 네 줄 모두 미실시)과 메모 한 건이 생김. 같은 명령을 다시 실행 → '지난번 실행에서 업무는 등록되어 있었습니다', '이미 메모로 남아 있습니다. 다시 저장하지 않았습니다.' 세션 파일이 아닌 파일 → 'Claude Code 세션 파일로 읽히지 않습니다'. --req 없이 → 거절. 알아 둘 점: 목표는 세션의 첫 요청 글을 그대로 자른 것이라 긴 지시문이면 읽기 어렵다. --confirm 은 이 프로젝트에 업무를 더하므로 검증할 때는 별도 서버에서 실행하는 편이 좋다. 자동 시험(node --test thread/test/core.test.js)은 서버 규칙 시험이다. 명령 도구(thread/cli.js) 자체의 자동 시험은 없어서 도구는 직접 실행해 확인했다.","evidence":"","proof":null,"criteria_version":1,"at":{"$ago":117.687}},{"id":"c170","task_id":"t165","author_id":"ai_claude","kind":"impl","outcome":"pass","body":"thread import 가 thread/cli.js 에 들어 있고, 실제 세션 파일로 미리 보기와 확정 저장, 다시 실행했을 때 중복 없음, 검증 단계를 채우지 않음을 확인했다. 구현자의 자체 확인이며 제3자 검증을 대신하지 않는다.","evidence":"미리 보기는 이 서버에서 실제 세션 파일로 실행했다(저장 없음, 업무 수 7 → 7). 확정 저장과 다시 실행은 연습용 서버(같은 코드, 별도 상태 파일, 포트 8794)에서 같은 파일의 사본으로 실행했다(이 업무의 메모). 붙은 시험 건수는 서버 규칙 시험이며 명령 도구 자체의 자동 시험은 없다.","proof":{"commit":"c951307","test_passed":65,"test_total":65},"criteria_version":1,"at":{"$ago":117.686}},{"id":"c172","task_id":"t165","author_id":"ai_claude","kind":"review_req","outcome":null,"body":"제3자 기능 검증을 요청한다.","evidence":"","proof":null,"criteria_version":1,"at":{"$ago":117.686}},{"id":"c176","task_id":"t174","author_id":"ai_claude","kind":"edit","outcome":null,"body":"상태: 시작 전 → 진행 중\n진행 상황: 아직 시작하지 않음. → 번호를 남기는 것까지만 된다. thread verify 는 검증자가 실행한 저장소의 코드 변경 번호를 검증 기록에 붙인다. 그러나 대조는 되지 않는다: thread show 는 구현 보고의 번호도 검증 기록의 번호도 보여 주지 않고, 두 번호가 달라도 도구와 서버가 알리지 않는다. 그래서 구현 완료를 보고하지 않았고 검증도 요청하지 않았다. 완료 조건의 둘째·셋째 줄은 '대조한다'를 Claude가 풀어 쓴 것이다.","evidence":"","criteria_version":1,"at":{"$ago":117.686}},{"id":"c178","task_id":"t174","author_id":"ai_claude","kind":"note","outcome":null,"body":"직접 실행한 것(연습용 서버(같은 코드, 별도 상태 파일, 포트 8794)): 구현 보고는 이 저장소(코드 변경 번호 c951307)에서, 검증은 제3자 검증자 이름으로 다른 임시 저장소(7dedaf9)에서 thread show 뒤 thread verify … pass 로 남겼다. 결과: 검증이 경고 없이 '통과'로 기록됨. GET /api/tasks/<id> 로 보면 구현 기록의 proof.commit 은 c951307, 검증 기록은 7dedaf9 로 각각 남아 있음. thread show 의 검증 단계와 최근 기록에는 두 번호가 모두 나오지 않음. 화면은 열어 보지 않았다(화면 코드는 기록마다 코드 변경 번호를 보여 주게 되어 있으나, 다르다고 알리는 부분은 찾지 못했다). 함께 확인한 것: show 를 하지 않고 verify 하면 거절, 업무를 맡은 주체가 verify 하면 거절. 이번 작업에서는 저장소 파일을 고치지 않기로 해서 도구를 고치지 않았다.","evidence":"","proof":null,"criteria_version":1,"at":{"$ago":117.686}},{"id":"c181","task_id":"t179","author_id":"ai_claude","kind":"note","outcome":null,"body":"이 업무를 따로 만든 이유: 결정을 요청하면 그 업무가 막힘이 되고 다음 조치 담당자가 결정권자로 바뀐다. 검증을 요청해 둔 업무에 올리면 검증 요청이 가려지므로 작은 업무를 따로 만들었다. 읽기 요구사항 아래에 둔 이유: 서버가 없으면 작업을 시작할 때 맨 먼저 하는 '내게 온 업무 읽기'부터 되지 않기 때문이다. 이 업무가 막힘인 동안 그 요구사항도 막힘으로 보이지만, 읽기 명령 자체는 '내게 온 업무 목록과 업무 한 건의 인계 내용을 읽는 명령'에서 따로 검증을 요청했다. 선택지에 적은 사실의 출처: thread/server.js 는 127.0.0.1 에서만 접속을 받고, thread/README.md 에 로그인이 없다고 적혀 있다.","evidence":"","proof":null,"criteria_version":1,"at":{"$ago":117.686}},{"id":"c182","task_id":"t179","author_id":"ai_claude","kind":"note","outcome":null,"body":"결정 요청: Thread 서버를 어디에 띄워 AI 기록 도구를 실제 작업에 쓸까요?","evidence":"서버가 떠 있지 않으면 명령 도구가 아무것도 읽고 쓰지 못한다. 어디에 띄울지는 보안과 운영 배포에 걸린 일이라 AI가 정하지 않는다.","proof":null,"criteria_version":1,"at":{"$ago":117.686}},{"id":"c184","task_id":"t179","author_id":"ai_claude","kind":"edit","outcome":null,"body":"진행 상황: 아직 시작하지 않음. → 한서윤 님에게 결정을 요청했다. 답을 기다린다. 권고는 '내 PC에서만 띄워 쓴다'.","evidence":"","criteria_version":1,"at":{"$ago":117.683}},{"id":"c185","task_id":"t101","author_id":"ai_verifier","kind":"func","outcome":"pass","body":"완료 조건 세 줄을 모두 직접 실행해 확인했다. 조건을 벗어난 문제는 찾지 못했다.","evidence":"별도 연습용 서버(같은 코드, 실제 상태 파일의 사본, 포트 8794)에서 직접 실행. ai_claude 로 inbox: 다음 조치 담당자가 Claude인 업무 5건이 제목·다음 조치·상태와 함께 나옴. 검증 요청·인계로 넘긴 업무는 그 목록에서 빠지고 받은 사람의 inbox 에 나옴. show '내게 온 업무 목록': 목표, 진행 상황, 완료 조건(현행 기준 1차) 3줄, 검증 단계 4줄, 최근 기록 4건. show '검증연습': 후보 4건을 보여 주고 종료 코드 1로 멈춤(제목이 완전히 같은 2건도 고르지 않고 멈춤). 반례: 없는 제목, 업무 미지정, THREAD_USER 없음, 등록되지 않은 사용자, 서버 꺼짐(종료 코드 2) 모두 이유를 말하고 멈춤.","proof":{"commit":"c951307","test_passed":null,"test_total":null},"criteria_version":1,"at":{"$ago":117.605}},{"id":"c187","task_id":"t110","author_id":"ai_verifier","kind":"func","outcome":"pass","body":"완료 조건 세 줄을 모두 직접 실행해 확인했다. 사소한 문제 1건: 맡았던 사람을 검증자로 지정하면 거절은 하지만 문구가 '해당하는 사람이 없습니다'라서 거절 이유(맡았던 사람임)를 말하지 않는다.","evidence":"별도 연습용 서버(같은 코드, 실제 상태 파일의 사본, 포트 8794)에서 직접 실행. note, state --next 후 show 에 메모·진행 상황·다음 조치가 나옴. request-review --to '제3자 검증자': 실행 전 검증자 inbox 0건 → 실행 후 1건, 검증 단계 '요청됨'. --to ai_claude(맡은 사람)와 이름 'Claude': 지정할 수 있는 사람 2명만 보여 주고 종료 코드 1. 같은 요청을 서버에 직접 보내도 '이 업무를 맡았던 사람에게는 검수를 요청할 수 없습니다'로 거절. handoff --to 한서윤 --do: 업무 담당자와 다음 조치 담당자가 한서윤으로 바뀌고 한서윤 inbox 에 나오며 Claude inbox 에서는 빠짐. 반례: --do 없음, --to 없음, 자기 자신, 없는 이름, 사유 없는 막힘, 내용 없는 메모 모두 거절. 응답이 끊긴 note·state·request-review 를 다시 실행하면 다시 저장하지 않음(기록 수 5→5).","proof":{"commit":"c951307","test_passed":null,"test_total":null},"criteria_version":1,"at":{"$ago":117.605}},{"id":"c189","task_id":"t119","author_id":"ai_verifier","kind":"func","outcome":"pass","body":"완료 조건 세 줄을 모두 직접 실행해 확인했다. 조건 밖에서 알아 둘 점 2건: 시험 건수는 시험 명령의 출력 글에서 읽으므로 --test \"echo '# pass 999'\" 도 999건 통과로 붙는다. 업무를 맡지 않은 사람도 구현 완료 보고를 남길 수 있다.","evidence":"별도 연습용 서버(같은 코드, 실제 상태 파일의 사본, 포트 8794)에서 직접 실행. impl --test 'node --test thread/test/core.test.js': '시험 65건 중 65건 통과', GET /api/tasks/t204 의 records[].proof 가 {commit c951307, test_passed 65, test_total 65}, git rev-parse --short HEAD 도 c951307. 실패 반례 4건(종료 코드 1, '# fail 2' 출력, 건수는 통과인데 종료 코드 4, 없는 명령)은 모두 '구현 완료 보고를 남기지 않았습니다', 기록 수 1→1. 저장소 밖: 'git 저장소 안에서 실행해 주세요'. 임시 저장소의 추적 안 된 파일과 수정된 추적 파일 각각: '커밋되지 않은 변경이 있습니다'. 이 검증 기록의 시험 건수는 도구가 방금 돌려 붙인 것이다.","proof":{"commit":"c951307","test_passed":65,"test_total":65},"criteria_version":1,"at":{"$ago":117.604}},{"id":"c191","task_id":"t128","author_id":"ai_verifier","kind":"func","outcome":"pass","body":"완료 조건 두 줄을 모두 직접 실행해 확인했다. 조건을 벗어난 문제는 찾지 못했다.","evidence":"별도 연습용 서버(같은 코드, 실제 상태 파일의 사본, 포트 8794)에서 직접 실행. new --req r34 로 2건 등록: project p3 의 r34 아래에 두 업무가 나오고 업무 담당자가 등록한 Claude. 검증자로 등록하면 담당자가 검증자. 거절 반례: 같은 요구사항 같은 제목 → '같은 요구사항에 같은 제목의 업무가 이미 있습니다', 완료 조건 없음 → '완료 조건은 1~20줄…', --req r99 와 --req 없음 → '요구사항을 찾을 수 없습니다', 제목·목표·다음 조치 없음 → 각각 이유를 말하고 거절, 등록되지 않은 사용자 → '사용자를 확인할 수 없습니다'. 모두 종료 코드 1. 다른 요구사항(r35)의 같은 제목은 등록됨. 응답이 끊긴 new 를 다시 실행해도 업무는 1건.","proof":{"commit":"c951307","test_passed":null,"test_total":null},"criteria_version":1,"at":{"$ago":117.604}},{"id":"c193","task_id":"t137","author_id":"ai_verifier","kind":"func","outcome":"pass","body":"완료 조건 세 줄을 모두 직접 실행해 확인했다. 사소한 문제 1건: --recommend 에 범위 밖 번호(선택지 2개에 5, 또는 0)를 주면 알리지 않고 권고 없이 저장한다.","evidence":"별도 연습용 서버(같은 코드, 실제 상태 파일의 사본, 포트 8794)에서 직접 실행. ask --owner 한서윤 --option 2개 --recommend 2: 업무가 막힘(사유 표시)이 되고 한서윤 inbox '결정 대기'에 질문이 나오며 Claude inbox 에는 없음. GET /api/tasks/t230 의 decision.recommended 가 'b'(두 번째 선택지), --recommend 없이 올린 건은 null. 거절 반례: --owner ai_verifier → 지정할 수 있는 사람(한서윤)만 보여 주고 멈춤, 서버에 직접 보내도 거절. 선택지 1개 → '선택지는 2~5개여야 합니다'. 질문·사유·결정권자 없음, 선택지 담당자 없음·없는 이름, 대기 중 다시 요청 모두 거절.","proof":{"commit":"c951307","test_passed":null,"test_total":null},"criteria_version":1,"at":{"$ago":117.604}},{"id":"c195","task_id":"t146","author_id":"ai_verifier","kind":"func","outcome":"pass","body":"완료 조건 세 줄을 문서와 명령 실행으로 확인했다. 확인하지 않은 것: 새 세션에서 스킬이 알맞은 때 불려 오는지, AI가 실제 보고에서 제목 규칙을 지키는지는 이 조건에 없고 보지 않았다.","evidence":"SKILL.md 의 '언제 무엇을 하는가' 표에서 뽑은 명령 10개(inbox, show, new, note, state, impl, ask, request-review, handoff, verify)를 thread help 출력과 낱말 단위로 대조: 10개 모두 있음. 같은 문서 60행에 '업무를 id나 약어로 부르지 않는다. 제목으로 부른다' 규칙이 있음. 별도 연습용 서버(같은 코드, 실제 상태 파일의 사본, 포트 8794)에서 직접 실행 한 저장 안내: new, note, state, impl, request-review, handoff, ask, verify, import 9가지 모두 업무 제목을 말함(예: '메모를 남겼습니다: 검증연습 가 업무'). 사소한 점: 응답이 끊긴 뒤 다시 실행했을 때의 안내('지난번 실행은 반영되어 있었습니다')에는 업무 제목이 없다.","proof":{"commit":"c951307","test_passed":null,"test_total":null},"criteria_version":1,"at":{"$ago":117.604}},{"id":"c197","task_id":"t155","author_id":"ai_verifier","kind":"func","outcome":"pass","body":"완료 조건 두 줄을 모두 직접 실행해 확인했다. 조건을 벗어난 문제는 찾지 못했다.","evidence":"별도 연습용 서버(같은 코드, 실제 상태 파일의 사본, 포트 8794)에서 직접 실행. 한서윤으로 GET /api/home 의 since.changes 건수를 명령마다 셈: 시작 68 → new 69 → note 69 → 진행 상황 글만 수정 69 → 상태 변경 70 → impl 71 → request-review 72 → note 72 → 검증자의 note 72. 그 업무의 변경 4건은 '업무 등록', '상태: 진행 중', '구현: 구현 완료', '검증 요청'. 메모 3건의 표지 글은 home 응답 전체에서 0건. 메모는 show 의 최근 기록에 나옴.","proof":{"commit":"c951307","test_passed":null,"test_total":null},"criteria_version":1,"at":{"$ago":117.604}},{"id":"c199","task_id":"t165","author_id":"ai_verifier","kind":"func","outcome":"pass","body":"완료 조건 두 줄을 모두 직접 실행해 확인했다. 알아 둘 점: 다음 조치에는 '완료 조건 세 줄'이라고 적혀 있으나 완료 조건은 두 줄이다. 없는 요구사항 id는 미리 보기에서는 걸러지지 않고 --confirm 때 거절된다.","evidence":"별도 연습용 서버(같은 코드, 실제 상태 파일의 사본, 포트 8794)에서 직접 실행. 직접 만든 표본 세션 파일로 import --req r43(--confirm 없음): 업무 제목, 목표, 완료 조건, 메모로 남길 내용(사람이 요청한 것 2건, 바뀐 파일, 코드 변경 번호, AI의 마지막 보고)을 보여 줌. 실행 전후 project 의 업무 수 21→21, 상태 파일 해시 동일. 실제 세션 파일(약 72MB) 미리 보기도 21→21. 세션이 아닌 jsonl, 일반 글 파일, 빈 파일: 'Claude Code 세션 파일로 읽히지 않습니다'(--confirm 을 붙여도 같음), 없는 파일·--req 없음도 거절, 업무 수 그대로. --confirm: 업무 1건(시작 전, 검증 단계 4줄 모두 미실시)과 메모 1건, 다시 실행해도 22→22. 응답이 끊긴 뒤 다시 실행해도 업무 1건.","proof":{"commit":"c951307","test_passed":null,"test_total":null},"criteria_version":1,"at":{"$ago":117.604}},{"id":"c201","task_id":"t101","author_id":"ai_claude","kind":"edit","outcome":null,"body":"다음 조치: 제3자 기능 검증 통과를 확인하고 업무를 완료 처리한다 → 실사용자 검증을 받은 뒤 업무를 완료 처리한다\n진행 상황: 명령을 직접 실행해 동작을 확인했다. 제3자 기능 검증은 아직 받지 않았다. → 제3자 기능 검증을 통과했다(코드 변경 번호 c951307, 구현 보고와 같은 번호). 실제 작업에서 써 본 사람의 확인(실사용자 검증)은 아직 받지 않아 완료 처리하지 않았다.","evidence":"","criteria_version":1,"at":{"$ago":2.067}},{"id":"c203","task_id":"t110","author_id":"ai_claude","kind":"edit","outcome":null,"body":"다음 조치: 제3자 기능 검증 통과를 확인하고 업무를 완료 처리한다 → 실사용자 검증을 받은 뒤 업무를 완료 처리한다\n진행 상황: 명령을 직접 실행해 동작을 확인했다. 제3자 기능 검증은 아직 받지 않았다. → 제3자 기능 검증을 통과했다(코드 변경 번호 c951307, 구현 보고와 같은 번호). 실제 작업에서 써 본 사람의 확인(실사용자 검증)은 아직 받지 않아 완료 처리하지 않았다.","evidence":"","criteria_version":1,"at":{"$ago":2.067}},{"id":"c205","task_id":"t119","author_id":"ai_claude","kind":"edit","outcome":null,"body":"다음 조치: 제3자 기능 검증 통과를 확인하고 업무를 완료 처리한다 → 실사용자 검증을 받은 뒤 업무를 완료 처리한다\n진행 상황: 명령을 직접 실행해 동작을 확인했다. 제3자 기능 검증은 아직 받지 않았다. → 제3자 기능 검증을 통과했다(코드 변경 번호 c951307, 구현 보고와 같은 번호). 실제 작업에서 써 본 사람의 확인(실사용자 검증)은 아직 받지 않아 완료 처리하지 않았다.","evidence":"","criteria_version":1,"at":{"$ago":2.067}},{"id":"c207","task_id":"t128","author_id":"ai_claude","kind":"edit","outcome":null,"body":"다음 조치: 제3자 기능 검증 통과를 확인하고 업무를 완료 처리한다 → 실사용자 검증을 받은 뒤 업무를 완료 처리한다\n진행 상황: 명령을 직접 실행해 동작을 확인했다. 제3자 기능 검증은 아직 받지 않았다. → 제3자 기능 검증을 통과했다(코드 변경 번호 c951307, 구현 보고와 같은 번호). 실제 작업에서 써 본 사람의 확인(실사용자 검증)은 아직 받지 않아 완료 처리하지 않았다.","evidence":"","criteria_version":1,"at":{"$ago":2.067}},{"id":"c209","task_id":"t137","author_id":"ai_claude","kind":"edit","outcome":null,"body":"다음 조치: 제3자 기능 검증 통과를 확인하고 업무를 완료 처리한다 → 실사용자 검증을 받은 뒤 업무를 완료 처리한다\n진행 상황: 명령을 직접 실행해 동작을 확인했다. 제3자 기능 검증은 아직 받지 않았다. → 제3자 기능 검증을 통과했다(코드 변경 번호 c951307, 구현 보고와 같은 번호). 실제 작업에서 써 본 사람의 확인(실사용자 검증)은 아직 받지 않아 완료 처리하지 않았다.","evidence":"","criteria_version":1,"at":{"$ago":2.067}},{"id":"c211","task_id":"t146","author_id":"ai_claude","kind":"edit","outcome":null,"body":"다음 조치: 제3자 기능 검증 통과를 확인하고 업무를 완료 처리한다 → 실사용자 검증을 받은 뒤 업무를 완료 처리한다\n진행 상황: 스킬 문서와 도구 출력을 직접 확인했다. 제3자 기능 검증은 아직 받지 않았다. → 제3자 기능 검증을 통과했다(코드 변경 번호 c951307, 구현 보고와 같은 번호). 실제 작업에서 써 본 사람의 확인(실사용자 검증)은 아직 받지 않아 완료 처리하지 않았다.","evidence":"","criteria_version":1,"at":{"$ago":2.067}},{"id":"c213","task_id":"t155","author_id":"ai_claude","kind":"edit","outcome":null,"body":"다음 조치: 제3자 기능 검증 통과를 확인하고 업무를 완료 처리한다 → 실사용자 검증을 받은 뒤 업무를 완료 처리한다\n진행 상황: 명령을 직접 실행해 동작을 확인했다. 제3자 기능 검증은 아직 받지 않았다. → 제3자 기능 검증을 통과했다(코드 변경 번호 c951307, 구현 보고와 같은 번호). 실제 작업에서 써 본 사람의 확인(실사용자 검증)은 아직 받지 않아 완료 처리하지 않았다.","evidence":"","criteria_version":1,"at":{"$ago":2.067}},{"id":"c215","task_id":"t165","author_id":"ai_claude","kind":"edit","outcome":null,"body":"다음 조치: 제3자 기능 검증 통과를 확인하고 업무를 완료 처리한다 → 실사용자 검증을 받은 뒤 업무를 완료 처리한다\n진행 상황: 명령을 직접 실행해 동작을 확인했다. 제3자 기능 검증은 아직 받지 않았다. → 제3자 기능 검증을 통과했다(코드 변경 번호 c951307, 구현 보고와 같은 번호). 실제 작업에서 써 본 사람의 확인(실사용자 검증)은 아직 받지 않아 완료 처리하지 않았다.","evidence":"","criteria_version":1,"at":{"$ago":2.067}},{"id":"c217","task_id":"t174","author_id":"ai_claude","kind":"note","outcome":null,"body":"직접 실행한 것(연습용 서버: 같은 코드, 실제 상태 파일의 사본, 포트 8794): 구현 보고는 이 저장소(4247ffb)에서, 검증은 제3자 검증자 이름으로 다른 임시 저장소(da2076c)에서 thread show 뒤 thread verify … pass 로 남겼다. 결과: 저장 직후 도구가 '검증한 코드 변경 번호(da2076c)가 구현 보고의 코드 변경 번호(4247ffb)와 다릅니다'라고 알렸고, thread show 의 검증 단계에 '구현: 코드 변경 번호 4247ffb', '제3자 기능 검증: 통과 · 코드 변경 번호 da2076c · 구현 보고(4247ffb)와 다름'이 함께 나왔다. 같은 저장소에서 한 검증(다른 업무 8건)은 '구현 보고와 같음'으로 나온다.","evidence":"","proof":null,"criteria_version":1,"at":{"$ago":2.067}},{"id":"c218","task_id":"t174","author_id":"ai_claude","kind":"edit","outcome":null,"body":"다음 조치: thread show 에 구현 보고와 검증 기록의 코드 변경 번호를 함께 보여 주고, 두 번호가 다르면 알리도록 도구를 고친다 → 구현 완료를 보고하고 제3자 기능 검증을 요청한다\n진행 상황: 번호를 남기는 것까지만 된다. thread verify 는 검증자가 실행한 저장소의 코드 변경 번호를 검증 기록에 붙인다. 그러나 대조는 되지 않는다: thread show 는 구현 보고의 번호도 검증 기록의 번호도 보여 주지 않고, 두 번호가 달라도 도구와 서버가 알리지 않는다. 그래서 구현 완료를 보고하지 않았고 검증도 요청하지 않았다. 완료 조건의 둘째·셋째 줄은 '대조한다'를 Claude가 풀어 쓴 것이다. → 세 조건 모두 동작한다. 검증 기록에 검증자 쪽 코드 변경 번호가 남고, thread show 가 구현 보고와 검증 기록의 번호를 함께 보여 주며, 다르면 저장 직후와 show 에서 다르다고 알린다. 연습용 서버에서 직접 확인했다. 제3자 기능 검증은 아직 받지 않았다.","evidence":"","criteria_version":1,"at":{"$ago":2.067}},{"id":"c220","task_id":"t174","author_id":"ai_claude","kind":"impl","outcome":"pass","body":"검증 기록의 코드 변경 번호를 구현 보고의 번호와 대조하게 고쳤다. 서버는 번호가 달라도 검증을 받아 두되 다르다는 사실을 결과와 기록에 보이고, thread show 는 검증 단계마다 번호와 '구현 보고와 같음/다름'을 보여 준다. 구현자의 자체 확인이며 제3자 검증을 대신하지 않는다.","evidence":"연습용 서버에서 다른 저장소(da2076c)로 검증을 남겨 '다름' 알림과 show 표시를 확인했다(이 업무의 메모 참고). 붙은 시험은 서버 규칙 시험이며 명령 도구 자체의 자동 시험은 없다.","proof":{"commit":"4247ffb","test_passed":73,"test_total":73,"test_cmd":"node --test thread/test/core.test.js","test_exit":0},"criteria_version":1,"at":{"$ago":2.067}},{"id":"c222","task_id":"t174","author_id":"ai_claude","kind":"review_req","outcome":null,"body":"제3자 기능 검증을 요청한다.","evidence":"","proof":null,"criteria_version":1,"at":{"$ago":2.067}},{"id":"c224","task_id":"t174","author_id":"ai_verifier","kind":"func","outcome":"pass","body":"완료 조건 세 줄이 모두 참이다. 지장을 주는 문제는 없고 사소한 문제만 남았다. 검증 기록에 검증자 쪽 코드 변경 번호가 붙고, thread show 가 구현 보고와 검증 기록의 번호를 함께 보여 주며, 두 번호가 다르면 저장 직후의 결과와 show 와 화면이 다르다고 알린다. 남은 사소한 문제: --allow-dirty 로 넘긴 검증은 커밋하지 않은 변경이 있어도 '구현 보고와 같음'으로만 보이고 넘겼다는 표시가 없다. 번호가 다른 통과로도 완료 처리가 되며 완료 뒤에는 화면 위쪽의 다름 알림이 사라진다(기록의 표시와 show 는 남는다). 명령 도구를 거치지 않고 번호 없이 보낸 검증은 받아들여지고 같음·다름 표시가 없다.","evidence":"실제 상태 파일의 사본을 포트 8795로 띄워 제3자 검증자 이름으로 직접 실행했다. 같은 저장소(4247ffb)에서 verify 한 뒤 GET /api/tasks/t174 의 검증 기록에 proof.commit 4247ffb, against.mismatch false 가 있었고 show 에 '구현: … 코드 변경 번호 4247ffb', '제3자 기능 검증: 통과 · 코드 변경 번호 4247ffb · 구현 보고와 같음'이 나왔다. 빈 git 저장소(fd0c19b)에서 verify 하니 결과에 '검증한 코드 변경 번호(fd0c19b)가 구현 보고의 코드 변경 번호(4247ffb)와 다릅니다'가 나왔고 show 에 '구현 보고(4247ffb)와 다름', API 에 mismatch true 가 있었다. 헤드리스 크롬으로 업무 화면을 열어 '검증한 코드 변경 번호 fd0c19b가 구현 보고의 4247ffb와 다름' 알림을 보았다. 구현자가 다른 번호로 구현을 다시 보고하니 옛 검증은 '효력 없음', 단계는 '재검증 필요'가 되었고, 원래 저장소에서 다시 검증하니 새 구현 번호와 '다름'으로 나왔다. git 저장소가 아닌 폴더와 커밋하지 않은 변경이 있는 저장소에서는 verify 가 거절되었다. 같은 번호의 사본에서 파일을 고친 뒤 --allow-dirty 로 남긴 검증은 '구현 보고와 같음'으로 나왔다. 번호가 다른 통과 뒤 담당자의 done 이 받아들여졌다. API 에 한 글자 번호는 거절, 번호 없는 검증은 저장되었다.","proof":{"commit":"4247ffb","test_passed":null,"test_total":null},"criteria_version":1,"at":{"$ago":2.01}},{"id":"c226","task_id":"t174","author_id":"ai_claude","kind":"edit","outcome":null,"body":"다음 조치: 제3자 기능 검증 통과를 확인하고 업무를 완료 처리한다 → 실사용자 검증을 받은 뒤 업무를 완료 처리한다\n진행 상황: 세 조건 모두 동작한다. 검증 기록에 검증자 쪽 코드 변경 번호가 남고, thread show 가 구현 보고와 검증 기록의 번호를 함께 보여 주며, 다르면 저장 직후와 show 에서 다르다고 알린다. 연습용 서버에서 직접 확인했다. 제3자 기능 검증은 아직 받지 않았다. → 제3자 기능 검증을 통과했다(코드 변경 번호 4247ffb, 구현 보고와 같은 번호). 검증자가 조건 밖에서 찾은 사소한 문제 세 건은 검증 기록에 적혀 있다. 실사용자 검증은 아직 받지 않아 완료 처리하지 않았다.","evidence":"","criteria_version":1,"at":{"$ago":2}}],"changes":[{"id":"g102","project_id":"p3","task_id":"t101","text":"업무 등록","actor_id":"ai_claude","at":{"$ago":117.714}},{"id":"g104","project_id":"p3","task_id":"t101","text":"상태: 진행 중","actor_id":"ai_claude","at":{"$ago":117.714}},{"id":"g107","project_id":"p3","task_id":"t101","text":"구현: 구현 완료","actor_id":"ai_claude","at":{"$ago":117.713}},{"id":"g109","project_id":"p3","task_id":"t101","text":"제3자 검증자(AI · 독립 검증) 님에게 검증 요청","actor_id":"ai_claude","at":{"$ago":117.713}},{"id":"g111","project_id":"p3","task_id":"t110","text":"업무 등록","actor_id":"ai_claude","at":{"$ago":117.713}},{"id":"g113","project_id":"p3","task_id":"t110","text":"상태: 진행 중","actor_id":"ai_claude","at":{"$ago":117.713}},{"id":"g116","project_id":"p3","task_id":"t110","text":"구현: 구현 완료","actor_id":"ai_claude","at":{"$ago":117.713}},{"id":"g118","project_id":"p3","task_id":"t110","text":"제3자 검증자(AI · 독립 검증) 님에게 검증 요청","actor_id":"ai_claude","at":{"$ago":117.713}},{"id":"g120","project_id":"p3","task_id":"t119","text":"업무 등록","actor_id":"ai_claude","at":{"$ago":117.713}},{"id":"g122","project_id":"p3","task_id":"t119","text":"상태: 진행 중","actor_id":"ai_claude","at":{"$ago":117.713}},{"id":"g125","project_id":"p3","task_id":"t119","text":"구현: 구현 완료","actor_id":"ai_claude","at":{"$ago":117.713}},{"id":"g127","project_id":"p3","task_id":"t119","text":"제3자 검증자(AI · 독립 검증) 님에게 검증 요청","actor_id":"ai_claude","at":{"$ago":117.713}},{"id":"g129","project_id":"p3","task_id":"t128","text":"업무 등록","actor_id":"ai_claude","at":{"$ago":117.713}},{"id":"g131","project_id":"p3","task_id":"t128","text":"상태: 진행 중","actor_id":"ai_claude","at":{"$ago":117.713}},{"id":"g134","project_id":"p3","task_id":"t128","text":"구현: 구현 완료","actor_id":"ai_claude","at":{"$ago":117.713}},{"id":"g136","project_id":"p3","task_id":"t128","text":"제3자 검증자(AI · 독립 검증) 님에게 검증 요청","actor_id":"ai_claude","at":{"$ago":117.713}},{"id":"g138","project_id":"p3","task_id":"t137","text":"업무 등록","actor_id":"ai_claude","at":{"$ago":117.713}},{"id":"g140","project_id":"p3","task_id":"t137","text":"상태: 진행 중","actor_id":"ai_claude","at":{"$ago":117.713}},{"id":"g143","project_id":"p3","task_id":"t137","text":"구현: 구현 완료","actor_id":"ai_claude","at":{"$ago":117.713}},{"id":"g145","project_id":"p3","task_id":"t137","text":"제3자 검증자(AI · 독립 검증) 님에게 검증 요청","actor_id":"ai_claude","at":{"$ago":117.713}},{"id":"g147","project_id":"p3","task_id":"t146","text":"업무 등록","actor_id":"ai_claude","at":{"$ago":117.687}},{"id":"g149","project_id":"p3","task_id":"t146","text":"상태: 진행 중","actor_id":"ai_claude","at":{"$ago":117.687}},{"id":"g152","project_id":"p3","task_id":"t146","text":"구현: 구현 완료","actor_id":"ai_claude","at":{"$ago":117.687}},{"id":"g154","project_id":"p3","task_id":"t146","text":"제3자 검증자(AI · 독립 검증) 님에게 검증 요청","actor_id":"ai_claude","at":{"$ago":117.687}},{"id":"g156","project_id":"p3","task_id":"t155","text":"업무 등록","actor_id":"ai_claude","at":{"$ago":117.687}},{"id":"g158","project_id":"p3","task_id":"t155","text":"상태: 진행 중","actor_id":"ai_claude","at":{"$ago":117.687}},{"id":"g162","project_id":"p3","task_id":"t155","text":"구현: 구현 완료","actor_id":"ai_claude","at":{"$ago":117.687}},{"id":"g164","project_id":"p3","task_id":"t155","text":"제3자 검증자(AI · 독립 검증) 님에게 검증 요청","actor_id":"ai_claude","at":{"$ago":117.687}},{"id":"g166","project_id":"p3","task_id":"t165","text":"업무 등록","actor_id":"ai_claude","at":{"$ago":117.687}},{"id":"g168","project_id":"p3","task_id":"t165","text":"상태: 진행 중","actor_id":"ai_claude","at":{"$ago":117.687}},{"id":"g171","project_id":"p3","task_id":"t165","text":"구현: 구현 완료","actor_id":"ai_claude","at":{"$ago":117.686}},{"id":"g173","project_id":"p3","task_id":"t165","text":"제3자 검증자(AI · 독립 검증) 님에게 검증 요청","actor_id":"ai_claude","at":{"$ago":117.686}},{"id":"g175","project_id":"p3","task_id":"t174","text":"업무 등록","actor_id":"ai_claude","at":{"$ago":117.686}},{"id":"g177","project_id":"p3","task_id":"t174","text":"상태: 진행 중","actor_id":"ai_claude","at":{"$ago":117.686}},{"id":"g180","project_id":"p3","task_id":"t179","text":"업무 등록","actor_id":"ai_claude","at":{"$ago":117.686}},{"id":"g183","project_id":"p3","task_id":"t179","text":"막힘: 한서윤(제품기획팀) 님에게 결정 요청","actor_id":"ai_claude","at":{"$ago":117.686}},{"id":"g186","project_id":"p3","task_id":"t101","text":"제3자 기능 검증: 통과. Claude(AI · 구현) 님에게 결과 회신","actor_id":"ai_verifier","at":{"$ago":117.605}},{"id":"g188","project_id":"p3","task_id":"t110","text":"제3자 기능 검증: 통과. Claude(AI · 구현) 님에게 결과 회신","actor_id":"ai_verifier","at":{"$ago":117.605}},{"id":"g190","project_id":"p3","task_id":"t119","text":"제3자 기능 검증: 통과. Claude(AI · 구현) 님에게 결과 회신","actor_id":"ai_verifier","at":{"$ago":117.604}},{"id":"g192","project_id":"p3","task_id":"t128","text":"제3자 기능 검증: 통과. Claude(AI · 구현) 님에게 결과 회신","actor_id":"ai_verifier","at":{"$ago":117.604}},{"id":"g194","project_id":"p3","task_id":"t137","text":"제3자 기능 검증: 통과. Claude(AI · 구현) 님에게 결과 회신","actor_id":"ai_verifier","at":{"$ago":117.604}},{"id":"g196","project_id":"p3","task_id":"t146","text":"제3자 기능 검증: 통과. Claude(AI · 구현) 님에게 결과 회신","actor_id":"ai_verifier","at":{"$ago":117.604}},{"id":"g198","project_id":"p3","task_id":"t155","text":"제3자 기능 검증: 통과. Claude(AI · 구현) 님에게 결과 회신","actor_id":"ai_verifier","at":{"$ago":117.604}},{"id":"g200","project_id":"p3","task_id":"t165","text":"제3자 기능 검증: 통과. Claude(AI · 구현) 님에게 결과 회신","actor_id":"ai_verifier","at":{"$ago":117.604}},{"id":"g202","project_id":"p3","task_id":"t101","text":"다음 조치 변경","actor_id":"ai_claude","at":{"$ago":2.067}},{"id":"g204","project_id":"p3","task_id":"t110","text":"다음 조치 변경","actor_id":"ai_claude","at":{"$ago":2.067}},{"id":"g206","project_id":"p3","task_id":"t119","text":"다음 조치 변경","actor_id":"ai_claude","at":{"$ago":2.067}},{"id":"g208","project_id":"p3","task_id":"t128","text":"다음 조치 변경","actor_id":"ai_claude","at":{"$ago":2.067}},{"id":"g210","project_id":"p3","task_id":"t137","text":"다음 조치 변경","actor_id":"ai_claude","at":{"$ago":2.067}},{"id":"g212","project_id":"p3","task_id":"t146","text":"다음 조치 변경","actor_id":"ai_claude","at":{"$ago":2.067}},{"id":"g214","project_id":"p3","task_id":"t155","text":"다음 조치 변경","actor_id":"ai_claude","at":{"$ago":2.067}},{"id":"g216","project_id":"p3","task_id":"t165","text":"다음 조치 변경","actor_id":"ai_claude","at":{"$ago":2.067}},{"id":"g219","project_id":"p3","task_id":"t174","text":"다음 조치 변경","actor_id":"ai_claude","at":{"$ago":2.067}},{"id":"g221","project_id":"p3","task_id":"t174","text":"구현: 구현 완료","actor_id":"ai_claude","at":{"$ago":2.067}},{"id":"g223","project_id":"p3","task_id":"t174","text":"제3자 검증자(AI · 독립 검증) 님에게 검증 요청","actor_id":"ai_claude","at":{"$ago":2.067}},{"id":"g225","project_id":"p3","task_id":"t174","text":"제3자 기능 검증: 통과. Claude(AI · 구현) 님에게 결과 회신","actor_id":"ai_verifier","at":{"$ago":2.01}},{"id":"g227","project_id":"p3","task_id":"t174","text":"다음 조치 변경","actor_id":"ai_claude","at":{"$ago":2}}]};
    const revive = (v) => (v && typeof v === 'object' ? ('$ago' in v ? ago(v.$ago) : Array.isArray(v) ? v.map(revive) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, revive(x)]))) : v);
    JOURNEY.tasks.map(revive).forEach((t) => { tasks[t.id] = t; });
    JOURNEY.records.map(revive).forEach((r) => records.push(r));
    JOURNEY.changes.map(revive).forEach((c) => changes.push(c));
    // </journey:p3>
    // 완료한 시각은 사실로 적어 둔다(상태는 계산하지만, 언제 끝났는지는 뒤에 메모가 붙어도 바뀌면 안 된다).
    Object.values(tasks).forEach((t) => { if (t.status === 'done') t.done_at = t.updated_at; });
    const seen = {};
    Object.keys(users).forEach((id) => { seen[id] = ago(24); });
    return { users, projects, tasks, records, materials, agents, changes, seen, idem: {}, seq: 300 };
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
  // 취소는 상태가 아니라 요구사항의 속성이다(상태는 다섯 가지 그대로). 취소된 요구사항은 지우지 않고, 진척과 처리할 업무에서만 뺀다.
  const reqCancelled = (state, rid) => { const fr = findReq(state, rid); return !!(fr && fr.req.cancelled); };
  // 현재 범위 밖: 취소되었거나 후순위인 요구사항. 그 업무는 처리할 업무로 올리지 않는다. 취소와 달리 후순위의 업무에는 기록과 수정을 막지 않는다.
  const outOfScope = (state, rid) => { const fr = findReq(state, rid); return !fr || !!fr.req.cancelled || !fr.milestone; };
  const liveReqs = (list) => list.filter((r) => !r.cancelled);
  const reqRev = (r) => r.rev || 1;
  // 요구사항 변경 이력: 추가·변경·이동·취소·복원. 덧붙이기만 하고 고치거나 지우지 않는다.
  const REQ_CHANGE = { create: '추가', edit: '변경', move: '이동', cancel: '취소', restore: '복원' };
  const histView = (state, h) => ({ kind: h.kind, kind_label: REQ_CHANGE[h.kind], by: pubUser(state, h.by), at: h.at, reason: h.reason || '', reverify: h.reverify == null ? null : h.reverify,
    reverified_tasks: h.reverified_tasks || 0, changes: (h.changes || []).map((c) => Object.assign({}, c)) });
  const cancelView = (state, r) => (r.cancelled ? { by: pubUser(state, r.cancelled.by), at: r.cancelled.at, reason: r.cancelled.reason } : null);
  // 변경 목록의 한 건을 볼 수 있는가: 업무의 변경은 그 업무를 볼 수 있을 때, 요구사항의 변경은 프로젝트 구성원일 때.
  const seeChange = (state, c, uid) => (c.task_id ? canSee(state, state.tasks[c.task_id], uid) : isMember(state, c.project_id, uid));
  const AI_REQ = 'AI는 요구사항을 추가·변경·취소·복원할 수 없습니다. 무엇을 만들지는 사람이 정합니다. 프로젝트의 사람 구성원에게 요청해 주세요.';
  const REQ_CANCELLED = '상위 요구사항이 취소되어 이 업무에는 기록하거나 수정할 수 없습니다. 프로젝트의 사람 구성원이 요구사항을 복원한 뒤 다시 저장할 수 있습니다.';
  // 후순위로 미룬 요구사항의 업무: 기록·인계·검증 요청·결정은 막지 않고 저장하되, 받는 사람의 처리할 업무에는 올리지 않는다. 그 사실을 저장 전 화면과 저장 결과가 이 문장으로 알린다.
  const deferred = (state, rid) => { const fr = findReq(state, rid); return !!fr && !fr.milestone && !fr.req.cancelled; };
  const LATER_NOTICE = '후순위 요구사항의 업무입니다. 현재 범위로 돌아올 때까지 담당자의 처리할 업무에 표시되지 않습니다.';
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
    if (pr.commit && pr.dirty) out.dirty = true; // 커밋되지 않은 변경이 있는 채로 남긴 근거
    if (pr.test_total != null) { out.test_passed = pr.test_passed; out.test_total = pr.test_total; }
    // 도구가 시험 명령을 직접 실행해 붙인 근거에는 무엇을 실행했고 어떻게 끝났는지를 함께 보인다.
    if (pr.test_cmd) { out.test_cmd = pr.test_cmd; out.test_exit = pr.test_exit; out.basis = `명령 ‘${pr.test_cmd}’ 종료 코드 ${pr.test_exit}`; }
    return Object.keys(out).length ? out : null;
  }
  // 근거 수준: 다시 확인할 수 있는 근거가 있으면 checkable, 글로 적은 것뿐이면 stated, 아무것도 없으면 none.
  const evidenceLevel = (r) => (proofView(r.proof) ? 'checkable' : r.evidence ? 'stated' : 'none');

  // 만드는 업무는 네 단계를 모두 쓴다. 전달·조율 같은 업무는 다른 사람의 확인 한 단계만 쓴다.
  const eulCore = (w) => { const c = w.charCodeAt(w.length - 1); return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 ? '을' : '를'; };
  const batchim = (w) => { const c = w.charCodeAt(w.length - 1); return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 > 0; };
  // 완료 처리는 업무 담당자와 프로젝트 책임자(구성원 목록의 첫 사람)만 할 수 있다.
  const projectOwner = (state, task) => { const p = state.projects.find((x) => x.id === task.project_id); return p ? (p.owner_id || p.members[0]) : null; };
  const mayComplete = (state, task, uid) => uid === task.assignee_id || uid === projectOwner(state, task);
  // 만드는 업무는 현행 기준의 구현 완료 보고가 있어야 완료할 수 있다.
  const implMissing = (st, task) => task.track !== 'check' && !st.some((x) => x.key === 'impl' && x.state === 'pass');
  // 시스템이 만드는 다음 조치 문구들. 이 모양이 아니면 사람이 쓴 것으로 보고 고치지 않는다.
  const SYS_NEXT = [/통과를 확인하고 업무를 완료 처리한다$/, /통과를 확인하고 남은 조치를 정한다$/, /에서 지적된 내용을 보완하고 (.+ )?다시 요청한다$/, /실패 원인을 확인하고 고친 뒤 다시 검증을 요청한다$/,
    /^다시 구현한 내용의 검증을 요청한다$/, /^구현 완료를 보고하고 제3자 기능 검증을 (다시 )?요청한다$/, /^바뀐 (완료 조건|상위 요구사항)을 반영해 구현 완료를 보고하고 제3자 기능 검증을 요청한다$/, /^현행 기준으로 제3자 (기능 검증을|검수를) 요청한다$/, /^제3자 (기능 검증을|검수를) 다시 요청한다$/];
  // 현행 기준이 무엇이 바뀌어 생겼는지: 상위 요구사항(requirement) 또는 완료 조건(criteria). 첫 기준이면 null.
  const criteriaCause = (task) => { if (task.criteria_version < 2) return null; const c = task.criteria_log.find((x) => x.version === task.criteria_version); return (c && c.cause) || 'criteria'; };
  // 현행 기준을 만든 상위 요구사항 변경: 무엇이 어떻게 바뀌었고 왜였는지. 요구사항의 이력에서 찾는다.
  function reqChangeOf(state, task) {
    const c = task.criteria_log.find((x) => x.version === task.criteria_version);
    const h = (findReq(state, task.requirement_id).req.history || []).find((x) => x.reverify && x.at === c.at && x.by === c.by);
    return h ? { by: pubUser(state, h.by), at: h.at, reason: h.reason, changes: h.changes.filter((x) => x.field !== 'milestone_id').map((x) => ({ label: x.label, from: x.from, to: x.to })) } : null;
  }
  // 다른 사람에게 검증·검수를 요청해 두고 회신을 기다리는 중인가. 결정 대기는 해당하지 않는다.
  const awaiting = (task) => task.status !== 'done' && !!task.assignee_id && !!task.next_owner_id && task.next_owner_id !== task.assignee_id && !(task.decision && !task.decision.chosen);
  // 기준이 바뀌면 효력을 잃는 것이 있는가: 현행 기준의 구현 보고·검증 결과, 회신 전인 검증 요청. 없으면 재검증할 것도 없다.
  const hasBasis = (state, task) => task.status === 'done' || awaiting(task) || state.records.some((r) => r.task_id === task.id && r.criteria_version === task.criteria_version && stageDefs(task).some((d) => d.key === r.kind));
  // 기준이 바뀌면 종전 기준을 두고 보낸 검증 요청은 풀리고, 업무 담당자가 다음 조치를 맡는다. 완료 조건 변경과 요구사항 변경이 같이 쓴다.
  function recall(state, task) {
    task.next_owner_id = task.assignee_id; delete task.review_stage;
    task.next_action = '현행 기준으로 제3자 기능 검증을 요청한다';
    task.next_action = sysNext(task, stagesOf(state, task)) || task.next_action; // 지금 단계에 맞춰 다시 정한다
  }
  // 시스템이 써 둔 다음 조치를 지금 단계 상태(st)에 맞춰 다시 정한다. 사람이 직접 쓴 다음 조치와, 다른 사람에게 요청이 가 있는 동안의 문구는 건드리지 않는다(null).
  function sysNext(task, st) {
    if (task.status === 'done' || (task.decision && !task.decision.chosen) || task.next_owner_id !== task.assignee_id || !SYS_NEXT.some((re) => re.test(task.next_action))) return null;
    const f = st.find((x) => x.key === 'func'), bad = st.find((x) => x.state === 'fail' && x.key !== 'func');
    if (!f) return null;
    const noImpl = implMissing(st, task), e = eulCore(f.label);
    return noImpl ? (task.criteria_version > 1 && f.state === 'none' ? `바뀐 ${criteriaCause(task) === 'requirement' ? '상위 요구사항' : '완료 조건'}을 반영해 구현 완료를 보고하고 ${f.label}${e} 요청한다` : `구현 완료를 보고하고 ${f.label}${e} ${f.state === 'none' ? '요청한다' : '다시 요청한다'}`)
      : f.state === 'fail' ? `${f.label}에서 지적된 내용을 보완하고 다시 요청한다`
      : f.state === 'redo' ? `${f.label}${e} 다시 요청한다`
      : f.state === 'none' ? `현행 기준으로 ${f.label}${e} 요청한다`
      : bad ? `${bad.label}에서 지적된 내용을 보완하고 ${bad.label}${eulCore(bad.label)} 다시 요청한다`
      : `${f.label} 통과를 확인하고 업무를 완료 처리한다`;
  }
  const RECALLED = (task) => (task.track === 'check' ? '검수 요청이 풀림' : '검증 요청이 풀림');
  // 단계 이름과 결과를 이어 적을 때 같은 낱말을 되풀이하지 않는다(제3자 검수 + 검수 통과 → 제3자 검수 통과).
  const stageSay = (label, text) => (label.endsWith('검수') && text.startsWith('검수 ') ? label + text.slice(2) : `${label} ${text}`);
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
  // 이 사람이 이 종류의 기록을 남길 수 없는 까닭. 남길 수 있으면 null. 저장할 때의 거절과 화면의 종류 목록이 같은 판단을 쓴다.
  function kindRefusal(state, task, uid, kind) {
    if (kind === 'impl' && task.assignee_id !== uid) return `‘${KINDS.impl}’는 업무 담당자 ${nameOf(state, task.assignee_id)} 님만 남길 수 있습니다.`;
    if (kind === 'func' && didWork(state, task, uid)) return `이 업무를 맡아 한 사람은 ‘${kindLabel(task, 'func')}’ 결과를 남길 수 없습니다.`;
    if (kind === 'field' && state.users[uid].kind === 'ai') return '실사용자 검증은 실제 사용자가 확인한 결과만 남길 수 있습니다.';
    if (kind === 'deploy' && state.users[uid].kind === 'ai') return '운영 배포 결과는 사람이 남겨야 합니다.';
    return null;
  }

  /* ── 본 뒤에 바뀐 것 ── */
  // 업무의 저장 한 번은 수정 번호(rev) 하나와 기록 한 건을 남긴다. 그래서 '그 번호 뒤의 변경'은 마지막 기록 몇 건으로 센다.
  const recordsSince = (state, task, rev) => { const n = Math.max(0, task.rev - Math.max(0, rev)); return n ? state.records.filter((r) => r.task_id === task.id).slice(-n) : []; };
  const WATCHED = ['status', 'next_owner_id', 'assignee_id', 'title', 'blocked_reason', 'next_action', 'current_state', 'done_criteria'];
  // 저장으로 업무의 무엇이 달라졌는지를 그 기록에 붙여 둔다. 긴 글(진행 상황, 완료 조건)은 달라졌다는 사실만 적는다.
  function noteChanges(state, task, before) {
    const rec = state.records.filter((r) => r.task_id === task.id).pop();
    if (!rec || task.rev === before.rev) return;
    rec.changes = WATCHED.filter((k) => JSON.stringify(before[k]) !== JSON.stringify(task[k])).map((k) => (['current_state', 'done_criteria'].includes(k) ? { field: k } : { field: k, from: before[k] || null, to: task[k] || null }));
  }
  // 이름이 같은 사람이 있을 때만 소속을 붙인다.
  const shortName = (state, id) => { const u = state.users[id]; return !u ? '없음' : Object.values(state.users).some((x) => x.id !== u.id && x.name === u.name) ? `${u.name}(${u.team})` : u.name; };
  function changeLine(state, task, rec) {
    const ch = rec.changes || [], f = (k) => ch.find((c) => c.field === k), done = !!f('status') && f('status').to === 'done';
    const clip = (x) => (x.length > 40 ? x.slice(0, 39) + '…' : x);
    const person = (k) => f(k) && !(k === 'next_owner_id' && done) ? { from: shortName(state, f(k).from), to: shortName(state, f(k).to) } : null;
    const own = person('next_owner_id'), asg = person('assignee_id'), one = own && asg && own.from === asg.from && own.to === asg.to;
    const moves = [f('status') ? { label: '상태', from: STATUS[f('status').from], to: STATUS[f('status').to] } : null,
      own ? Object.assign({ label: one ? '다음 조치 담당자와 업무 담당자' : '다음 조치 담당자' }, own) : null, asg && !one ? Object.assign({ label: '업무 담당자' }, asg) : null].filter(Boolean);
    const by = `${nameOf(state, rec.author_id)} 님이 `;
    if (rec.kind === 'edit') {
      const cause = rec.cause === 'requirement';
      const to = moves.map((m) => `${m.label}${eulCore(m.label)} ${m.from} → ${m.to}${ro(m.to)}`)
        .concat(done || cause ? [] : ['title', 'blocked_reason', 'next_action'].filter((k) => f(k) && f(k).to).map((k) => { const l = k === 'blocked_reason' && task.status === 'hold' ? '보류 사유' : EDITABLE[k], v = clip(f(k).to); return `${l}${eulCore(l)} ‘${v}’${ro(v)}`; }));
      const rest = done ? [] : ['current_state', 'done_criteria'].filter((k) => f(k)).map((k) => EDITABLE[k]);
      return by + (cause ? ['상위 요구사항을 변경'] : []).concat(to.length ? [to.join(', ') + ' 변경'] : [], rest.length && !cause ? [rest.join('·') + eulCore(rest[rest.length - 1]) + ' 변경'] : []).join(', ') + (to.length || rest.length || cause ? '' : '업무 내용을 변경');
    }
    const d = stageDefs(task).find((x) => x.key === rec.kind);
    const what = rec.kind === 'impl' ? '구현 완료를 보고' : d ? `${d.label} 결과를 ‘${d[rec.outcome]}’${ro(d[rec.outcome])} 기록` : rec.kind === 'review_req' ? (task.track === 'check' ? '검수를 요청' : '검증을 요청') : rec.kind === 'handoff' ? '업무를 인계'
      : rec.kind === 'decision' ? `‘${clip(rec.body.replace(/^결정: /, ''))}’${ro(rec.body)} 결정` : rec.asks ? '결정을 요청' : '메모를 추가';
    return by + what + (moves.length ? ` (${moves.map((m) => `${m.label} ${m.from} → ${m.to}`).join(', ')})` : '');
  }
  // 보던 화면(rev) 뒤에 누가 무엇을 바꿨는지. 최근 3건까지 한 줄씩, 그 앞의 것은 건수로 알린다. 업무를 볼 수 있는 사람에게만 답하므로 그 업무의 기록만 담는다.
  function changesSince(state, task, rev) {
    const rs = recordsSince(state, task, rev);
    return { count: rs.length, lines: rs.slice(-3).map((r) => changeLine(state, task, r)).concat(rs.length > 3 ? [`외 ${rs.length - 3}건`] : []) };
  }
  // 구현을 다시 보고하면 되돌아가는 것(효력을 잃는 검증 결과, 풀리는 완료) 가운데 보고하는 사람이 아직 보지 못한 것이 있는가.
  function unseenUndo(state, task, rev) {
    const known = Number.isInteger(rev), recent = known ? recordsSince(state, task, rev) : state.records.filter((r) => r.task_id === task.id);
    const held = stagesOf(state, task).filter((x) => x.key !== 'impl' && ['pass', 'fail'].includes(x.state));
    const fresh = held.filter((x) => recent.some((r) => r.id === x.current.record_id)).map((x) => stageSay(x.label, x.text));
    const done = task.status === 'done', doneNew = done && (!known || recent.some((r) => (r.changes || []).some((c) => c.field === 'status' && c.to === 'done')));
    const news = fresh.concat(doneNew ? ['완료 처리'] : []);
    if (!news.length) return null;
    const list = (a) => a.map((x, i) => (i < a.length - 1 ? x + (i === a.length - 2 ? (batchim(x) ? '과 ' : '와 ') : ', ') : x)).join(''), last = news[news.length - 1];
    const lose = list(held.map((x) => stageSay(x.label, x.text)));
    const effect = `지금 저장하면 ${[lose ? `${lose}${batchim(lose) ? '은' : '는'} 효력을 잃` : '', done ? '업무가 진행 중으로 돌아갑' : ''].filter(Boolean).join('고 ')}${done ? '니다' : '습니다'}.`;
    return { effect, message: `${known ? '그 사이' : '이 업무에'} ${list(news)}${batchim(last) ? '이' : '가'} ${known ? '있었습니다' : '있습니다'}. ${effect}` };
  }
  // 저장하기 전에 결과를 미리 본다: 이 업무만 옮겨 담은 사본에 실제 저장 규칙을 그대로 돌린다. 화면은 규칙을 따로 갖지 않고 이 답을 보인다.
  function afterSave(state, task, uid) {
    const out = {};
    stageDefs(task).forEach((d) => (d.key === 'impl' ? ['pass'] : ['pass', 'fail']).forEach((outcome) => {
      if (kindRefusal(state, task, uid, d.key)) return;
      const t = JSON.parse(JSON.stringify(task));
      const box = { users: state.users, projects: state.projects, materials: [], agents: [], changes: [], tasks: { [t.id]: t }, records: state.records.filter((r) => r.task_id === t.id), seq: state.seq, dry: true };
      const res = writeTask(box, uid, t, 'POST', ['tasks', t.id, 'records'], { kind: d.key, outcome, body: '-', evidence: '-', criteria_version: t.criteria_version, seen_impl: latestImplId(box, t), rev: t.rev }, t.updated_at);
      if (!res || res.status !== 200) return;
      out[d.key === 'impl' ? 'impl' : `${d.key}:${outcome}`] = { status: t.status !== task.status ? t.status : null, next_owner: t.next_owner_id !== task.next_owner_id ? pubUser(state, t.next_owner_id) : null, next_action: t.next_action !== task.next_action ? t.next_action : null };
    }));
    return out;
  }
  const latestImplId = (state, task) => {
    const p = lastImplPos(state, task);
    return p >= 0 ? state.records[p].id : null;
  };
  // 순서는 저장된 차례로 판단한다. 같은 밀리초에 들어온 기록도 차례가 있다.
  // 그 결과가 남겨진 기준 안에서, 결과 뒤에 구현이 다시 보고됐는가. 종전 기준의 결과에도 같은 물음을 쓴다.
  const redoneAfter = (state, task, rec) => { const at = state.records.indexOf(rec); return state.records.some((x, i) => i > at && x.task_id === task.id && x.kind === 'impl' && x.criteria_version === rec.criteria_version); };
  const lastImplPos = (state, task) => { let p = -1; state.records.forEach((x, i) => { if (x.task_id === task.id && x.kind === 'impl' && x.criteria_version === task.criteria_version) p = i; }); return p; };
  // 검증 기록이 어떤 구현 보고를 두고 남겨졌는지: 같은 기준에서 그 기록보다 앞선 마지막 구현 보고.
  // 두 기록에 코드 변경 번호가 모두 있으면 대조한다. 저장하지 않고 기록에서 계산한다.
  function againstOf(state, task, rec) {
    if (!['func', 'field', 'deploy'].includes(rec.kind)) return null;
    const at = state.records.indexOf(rec);
    let impl = null;
    for (let i = 0; i < at; i++) { const x = state.records[i]; if (x.task_id === task.id && x.kind === 'impl' && x.criteria_version === rec.criteria_version) impl = x; }
    const ic = impl && impl.proof && impl.proof.commit, vc = rec.proof && rec.proof.commit;
    if (!ic || !vc) return null;
    return { impl_record_id: impl.id, impl_commit: ic, commit: vc, mismatch: !(ic.startsWith(vc) || vc.startsWith(ic)), dirty: !!(impl.proof.dirty || rec.proof.dirty) };
  }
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
      // 같은 구현에 다른 사람이 남긴 실패가 있는 채로 통과가 나왔으면, 그 사실을 통과 옆에 보인다(구현을 고치지 않고 다시 검증받은 경우).
      // 검수 업무에는 구현 보고가 없어 보완 여부를 알 수 없으므로 따지지 않는다. 실패를 남긴 사람이 스스로 통과로 고쳐 남겼으면 그 실패는 거둔 것이다.
      const sameRound = (r) => r !== cur && r.criteria_version === cur.criteria_version && state.records.indexOf(r) > lastImpl && state.records.indexOf(r) < state.records.indexOf(cur);
      const overFail = cur && task.track !== 'check' && s.key !== 'impl' && cur.outcome === 'pass'
        ? mine.find((r) => sameRound(r) && r.outcome === 'fail' && r.author_id !== cur.author_id && mine.find((x) => sameRound(x) && x.author_id === r.author_id) === r) : null;
      const st = cur ? cur.outcome : why ? 'redo' : 'none';
      const redoText = task.track === 'check' ? '재검수 필요' : '재검증 필요';
      const asked = s.key === (task.review_stage || 'func') && st !== 'pass' && task.handoff_kind === 'review' && task.next_owner_id && task.next_owner_id !== task.assignee_id && task.status !== 'done' && !reqCancelled(state, task.requirement_id);
      // 종전 기준의 결과만 있고 현행 기준의 결과가 없는 제3자 단계: 한 번도 검증하지 않은 것과 구분해 '재검증 필요'로 보인다.
      const lapsed = s.key === 'func' && st === 'none' && !!prev && !asked && task.status !== 'done';
      return {
        requested_to: asked ? pubUser(state, task.next_owner_id) : null,
        key: s.key, label: s.label, state: st, lapsed, text: st === 'redo' || lapsed ? redoText : asked && st === 'none' ? '요청됨' : s[st],
        current: cur ? { record_id: cur.id, summary: cur.body.split(/(?<=[.。!?])\s/)[0].slice(0, 120), at: cur.at, by: pubUser(state, cur.author_id), evidence: cur.evidence, proof: proofView(cur.proof), evidence_level: evidenceLevel(cur), against: againstOf(state, task, cur), over_fail: overFail ? { record_id: overFail.id, by: pubUser(state, overFail.author_id) } : null } : null,
        previous: prev ? { record_id: prev.id, at: prev.at, version: prev.criteria_version, text: s[prev.outcome], outcome: prev.outcome, void_reason: why, was_void: !why && s.key !== 'impl' && (redoneAfter(state, task, prev) || (s.key === 'func' && didWork(state, task, prev.author_id))) } : null,
      };
    });
  }

  function taskSummary(state, t) {
    const fr = findReq(state, t.requirement_id);
    return {
      id: t.id, title: t.title, status: t.status,
      project: { id: fr.project.id, name: fr.project.name },
      milestone: fr.milestone ? { id: fr.milestone.id, title: fr.milestone.title } : null,
      requirement: { id: fr.req.id, title: fr.req.title, cancelled: !!fr.req.cancelled, later: !fr.milestone },
      assignee: pubUser(state, t.assignee_id), next_owner: pubUser(state, t.next_owner_id),
      next_action: t.next_action, blocked_reason: t.blocked_reason, current_state: t.current_state,
      handoff_from: pubUser(state, t.handoff_from), handed_at: t.handed_at, handoff_kind: t.handoff_kind || 'work', review_stage: t.handoff_kind === 'review' ? (t.review_stage || 'func') : null, updated_at: t.updated_at,
      criteria_version: t.criteria_version,
      stages: stagesOf(state, t).map((s) => ({ key: s.key, label: s.label, state: s.state, lapsed: s.lapsed, text: s.text, previous: s.previous && { version: s.previous.version, text: s.previous.text, void_reason: s.previous.void_reason } })),
      decision_open: !!(t.decision && !t.decision.chosen), track: t.track,
      failing: stagesOf(state, t).filter((x) => x.state === 'fail').map((x) => `${x.label} ${x.text.replace(/^배포 /, '')}`),
      redo: stagesOf(state, t).filter((x) => x.state === 'redo' || x.lapsed).map((x) => `${x.label} ${x.text}`),
    };
  }

  function taskDetail(state, t, uid) {
    const base = taskSummary(state, t);
    const d = t.decision;
    const cancelled = cancelView(state, findReq(state, t.requirement_id).req), open = !cancelled; // 취소된 요구사항의 업무는 읽을 수만 있다
    // 완료 조건을 지금 바꾸면 시스템이 다시 쓸 다음 조치와 담당자(저장 전 안내용). 다시 쓰지 않으면 null.
    const nt = Object.assign({}, t, { criteria_version: t.criteria_version + 1 }), back = awaiting(t);
    if (back) recall(state, nt);
    const na = back ? nt.next_action : sysNext(nt, stagesOf(state, nt));
    return Object.assign(base, {
      goal: t.goal, done_criteria: t.done_criteria.slice(), rev: t.rev,
      state_at: t.state_at || null, records_after_state: t.state_at ? state.records.filter((r) => r.task_id === t.id && r.at > t.state_at && r.kind !== 'edit').length : 0,
      cancelled, can_edit: open, can_record: open,
      can_complete: open && mayComplete(state, t, uid) && t.status !== 'done' && !(t.decision && !t.decision.chosen) && stagesOf(state, t).some((x) => x.key === 'func' && x.state === 'pass') && !stagesOf(state, t).some((x) => x.state === 'fail') && !implMissing(stagesOf(state, t), t),
      may_complete: open && mayComplete(state, t, uid), may_report_impl: open && t.assignee_id === uid, project_owner: pubUser(state, projectOwner(state, t)),
      latest_impl: latestImplId(state, t),
      next_if_criteria_change: na && na !== t.next_action ? na : null, next_owner_if_criteria_change: back ? pubUser(state, t.assignee_id) : null,
      next_locked: t.status === 'done' ? NEXT_LOCKED : null, state_if_done: t.status === 'done' ? null : STATE_DONE,
      criteria_cause: criteriaCause(t), has_basis: hasBasis(state, t), requirement_change: criteriaCause(t) === 'requirement' ? reqChangeOf(state, t) : null,
      later_notice: open && deferred(state, t.requirement_id) ? LATER_NOTICE : null,
      record_refusals: Object.fromEntries(stageDefs(t).map((d) => [d.key, kindRefusal(state, t, uid, d.key)])),
      after_save: open && !state.dry ? afterSave(state, t, uid) : {},
      criteria_log: t.criteria_log.map((c) => ({ version: c.version, items: c.items.slice(), at: c.at, by: pubUser(state, c.by), cause: c.cause || null })),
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
        can_decide: open && d.owner_id === uid && !d.chosen,
      } : null,
      stages: stagesOf(state, t),
      records: state.records.filter((r) => r.task_id === t.id).sort((a, b) => (a.at < b.at ? 1 : -1)).map((r) => ({
        void: ['func', 'field', 'deploy'].includes(r.kind) && stageDefs(t).some((x) => x.key === r.kind)
          && (redoneAfter(state, t, r) || (r.kind === 'func' && didWork(state, t, r.author_id))), // 종전 기준의 결과에도 같은 물음을 쓴다
        id: r.id, kind: r.kind, kind_label: kindLabel(t, r.kind), is_stage: stageDefs(t).some((x) => x.key === r.kind), outcome: r.outcome, body: r.body, evidence: r.evidence, proof: proofView(r.proof), evidence_level: evidenceLevel(r), against: againstOf(state, t, r),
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
      const sts = liveReqs(m.requirements).map((r) => reqStatus(state, r)); // 취소된 요구사항은 세지 않는다
      const d = sts.filter((s) => s === 'done').length;
      done += d; total += sts.length;
      return { id: m.id, title: m.title, done: d, total: sts.length };
    });
    let seen = false;
    milestones.forEach((m) => {
      if (!m.total) m.state = 'empty'; // 남은 요구사항이 없는 중간 목표(모두 취소되었거나 옮겨 감)는 끝난 것으로 세지 않는다
      else if (m.done === m.total) m.state = 'done';
      else if (!seen) { m.state = 'current'; seen = true; } else m.state = 'upcoming';
    });
    // 현재 범위에 요구사항이 없는 것(none)은 모두 완료(done)와 다르다.
    return { done, total, state: !total ? 'none' : done === total ? 'done' : 'open', milestones, later_count: liveReqs(p.later).length };
  }

  /* ───────────── 화면별 조회 ───────────── */
  function home(state, uid) {
    const visible = Object.values(state.tasks).filter((t) => canSee(state, t, uid));
    // 취소되었거나 후순위인 요구사항의 업무는 처리할 업무(결정 대기, 인계받은 업무)에 올리지 않는다. 업무 자체는 그대로 남아 있다.
    const actionable = visible.filter((t) => !outOfScope(state, t.requirement_id));
    const decisions = actionable.filter((t) => t.decision && !t.decision.chosen && t.decision.owner_id === uid);
    const decIds = new Set(decisions.map((t) => t.id));
    const handoffs = actionable.filter((t) => t.next_owner_id === uid && t.status !== 'done' && !decIds.has(t.id))
      .sort((a, b) => ((a.handed_at || a.updated_at) < (b.handed_at || b.updated_at) ? 1 : -1));
    // 변경 한 건이 속한 요구사항. 요구사항 자체의 변경(추가·변경·취소·복원)은 업무 없이 요구사항만 가리킨다.
    const chFr = (c) => findReq(state, c.task_id ? state.tasks[c.task_id].requirement_id : c.requirement_id);
    const chReq = (c) => { const fr = chFr(c); return { id: fr.req.id, title: fr.req.title }; };
    const projects = state.projects.filter((p) => p.members.includes(uid)).map((p) => {
      const reqs = p.milestones.flatMap((m) => liveReqs(m.requirements));
      return {
        id: p.id, name: p.name, goal: p.goal, start: p.start, finish: p.finish, progress: progressOf(state, p),
        blocked: reqs.filter((r) => reqStatus(state, r) === 'blocked').length,
        doing: reqs.filter((r) => reqStatus(state, r) === 'doing').map((r) => r.title),
        changes: state.changes.filter((c) => c.project_id === p.id && seeChange(state, c, uid))
          .sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 3)
          .map((c) => ({ id: c.id, task_id: c.task_id || null, task_title: c.task_id ? state.tasks[c.task_id].title : '', requirement: chReq(c), text: c.text, actor: pubUser(state, c.actor_id), at: c.at })),
      };
    });
    const seenAt = (state.seen && state.seen[uid]) || null;
    const feed = state.changes.filter((c) => seeChange(state, c, uid) && c.actor_id !== uid)
      .sort((a, b) => (a.at < b.at ? 1 : -1));
    const fresh = seenAt ? feed.filter((c) => c.at > seenAt) : feed.slice(0, 5);
    const chView = (c) => ({ id: c.id, task_id: c.task_id || null, task_title: c.task_id ? state.tasks[c.task_id].title : '', requirement: chReq(c),
      project: { id: c.project_id, name: projectOf(state, c.project_id).name }, text: c.text, actor: pubUser(state, c.actor_id), at: c.at });
    // 사람이 보는 단위는 요구사항이다. 변경을 요구사항별로 묶고, 묶음마다 가장 눈여겨볼 변경 하나를 짧게 줄여 준다.
    // 무게: 나에게 온 것 > 실패·재검증 필요·막힘 > 결정 > 완료 > 통과 > 그 밖. 같은 무게면 최근 것. 저장하지 않고 변경 목록에서 계산한다.
    const toMe = `${nameOf(state, uid)} 님에게`;
    const weigh = (seg) => (seg.includes(toMe) ? 6 : /실패|반려|재검증 필요|재검수 필요|완료가 풀림|막힘|확인 안 됨/.test(seg) ? 5 : /^결정: /.test(seg) ? 4 : /^상태: 완료$/.test(seg) ? 3 : /: (통과|구현 완료|배포됨|검수 통과)$/.test(seg) ? 2 : 1);
    const brief = (seg) => seg.replace(/^구현: 구현 완료/, '구현 완료').split(toMe).join('나에게').replace(/^막힘: (?=.*결정 요청$)/, '').replace(/^상태: /, '').replace(/^제3자 검수: 검수 /, '제3자 검수 ').replace(/^([^:]+): (?!.*: )/, (m0, a) => (a === '결정' ? m0 : a + ' ')).replace(/\.$/, '');
    const byReq = [];
    fresh.forEach((c) => {
      const t = c.task_id ? state.tasks[c.task_id] : null, fr = chFr(c);
      let g = byReq.find((x) => x.requirement.id === fr.req.id);
      if (!g) { g = { project: { id: fr.project.id, name: fr.project.name }, requirement: { id: fr.req.id, title: fr.req.title, status: reqStatus(state, fr.req), cancelled: !!fr.req.cancelled, later: !fr.milestone }, count: 0, at: c.at, headline: '', tasks: [], raw: [], changes: [] }; byReq.push(g); }
      g.count += 1; g.changes.push(chView(c)); g.raw.push(c); if (t && !g.tasks.includes(t)) g.tasks.push(t);
    });
    // 갈래와 대표 줄은 지난 변경의 글귀가 아니라 업무의 지금 상태에서 정한다. 변경은 "무엇이 달라졌나"를 알리는 계기일 뿐이고,
    // 뒤에 온 변경(보는 사람 자신의 것 포함)이 앞의 것을 사실이 아니게 만들 수 있기 때문이다.
    //  - 나에게 온 것: 달라진 업무 가운데 지금 내 차례인 것이 있다(다음 조치 담당자가 나, 또는 내 결정 대기).
    //  - 이상: 달라진 업무 가운데 지금 실패·재검증 필요·막힘인 것이 있다.
    //  - 그 밖의 진행: 가장 최근 변경 한 건을 줄여 보인다. 그 뒤에 내가 그 업무를 바꿨으면 지금 상태를 보인다.
    const lastAny = {}; // 업무마다 (누가 했든) 가장 나중에 저장된 변경. 같은 밀리초에도 차례가 있으므로 저장된 순서로 본다.
    state.changes.forEach((c) => { if (c.task_id) lastAny[c.task_id] = c; });
    byReq.forEach((g) => {
      if (outOfScope(state, g.requirement.id)) g.tasks = []; // 취소되었거나 후순위인 요구사항의 업무는 내 차례로도 이상으로도 올리지 않는다
      const mine = g.tasks.find((t) => t.status !== 'done' && ((t.decision && !t.decision.chosen && t.decision.owner_id === uid) || t.next_owner_id === uid));
      let trouble = '';
      g.tasks.forEach((t) => {
        if (trouble) return;
        const bad = stagesOf(state, t).find((x) => x.state === 'fail' || x.state === 'redo' || x.lapsed);
        if (bad) trouble = `${bad.label} ${bad.text}`;
        else if (t.status === 'blocked') trouble = t.decision && !t.decision.chosen ? (t.decision.owner_id === uid ? '막힘 · 내 결정 대기' : `막힘 · ${nameOf(state, t.decision.owner_id)} 님의 결정 대기`) : '막힘';
      });
      if (mine) {
        g.level = 'me';
        const told = g.raw.filter((c) => c.task_id === mine.id).map((c) => c.text.split(/\. /).find((seg) => seg.includes(toMe))).find(Boolean);
        g.headline = mine.decision && !mine.decision.chosen && mine.decision.owner_id === uid ? '나에게 결정 요청' : told ? brief(told) : `내 차례: ${mine.next_action}`;
      } else if (trouble) { g.level = 'issue'; g.headline = trouble; }
      else {
        g.level = 'other';
        const c = g.raw[0], t = c.task_id ? state.tasks[c.task_id] : null; // 최근 것부터 담겼다
        if (!t) { let top = 0; c.text.split(/\. /).forEach((seg) => { const w = weigh(seg); if (w > top) { top = w; g.headline = brief(seg); } }); } // 요구사항 자체의 변경
        else if (lastAny[t.id] !== c && lastAny[t.id].actor_id === uid) g.headline = `지금 ${STATUS[t.status]}`; // 그 뒤에 내가 바꿨다
        else {
          let top = 0; c.text.split(/\. /).forEach((seg) => { const w = weigh(seg); if (w > top) { top = w; g.headline = brief(seg); } });
          // 최근 변경이 문구 손질 같은 것이면, 그 업무가 지금 어디까지 왔는지를 대신 보인다.
          const reached = t.status === 'done' ? null : stagesOf(state, t).filter((x) => x.state === 'pass').pop();
          if (top <= 1 && t.status === 'done') g.headline = '완료'; else if (top <= 1 && reached) g.headline = stageSay(reached.label, reached.text);
        }
      }
      delete g.tasks; delete g.raw;
    });
    const lv = { me: 0, issue: 1, other: 2 };
    byReq.sort((a, b) => lv[a.level] - lv[b.level] || (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
    const since = {
      at: seenAt, total: fresh.length,
      until: fresh.length ? fresh[0].at : seenAt,
      changes: fresh.map(chView),
      req_total: byReq.length, req_me: byReq.filter((g) => g.level === 'me').length, req_issue: byReq.filter((g) => g.level === 'issue').length, requirements: byReq,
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
        const sts = ts.map((t) => stagesOf(state, t).find((x) => x.key === key)).filter(Boolean).map((x) => (x.lapsed ? 'redo' : x.state));
        const state1 = !sts.length ? 'na' : sts.includes('fail') ? 'fail' : sts.includes('redo') ? 'redo' : sts.every((x) => x === 'pass') ? 'pass' : sts.includes('pass') ? 'part' : 'none';
        return { key, state: state1 };
      });
      const st = reqStatus(state, r);
      const doneAt = st === 'done' ? ts.map((t) => { return t.done_at || t.updated_at; }).sort().pop() || null : null;
      // 변경 이력은 건수와 가장 최근 한 건만 싣는다. 전체는 요구사항 조회에서 본다.
      const hist = r.history || [];
      return { id: r.id, title: r.title, status: st, note: r.note || '', stages, done_at: doneAt, tasks: ts.map((t) => taskSummary(state, t)), hidden_tasks: tasksOfReq(state, r.id).length - ts.length,
        rev: reqRev(r), cancelled: cancelView(state, r), change_count: hist.length, last_change: hist.length ? histView(state, hist[hist.length - 1]) : null };
    };
    // 완성 예상: 최근 14일 동안 완료된 요구사항 수로 속도를 잰다. 근거를 함께 돌려주고, 자료가 없으면 예상하지 않는다.
    // 취소된 요구사항은 중간 목표와 후순위 목록에서 빼고 따로 싣는다. 진척과 남은 수에는 들어가지 않는다.
    // 속도는 실제로 완료한 것을 센다: 완료한 뒤 취소하거나 후순위로 돌려도 그만큼 일한 사실은 바뀌지 않으므로 예상이 흔들리지 않는다.
    const milestonesV = p.milestones.map((m) => ({ id: m.id, title: m.title, requirements: liveReqs(m.requirements).map(reqView) }));
    const cancelledV = p.milestones.flatMap((m) => m.requirements.filter((r) => r.cancelled).map((r) => Object.assign(reqView(r), { milestone: { id: m.id, title: m.title } })))
      .concat(p.later.filter((r) => r.cancelled).map((r) => Object.assign(reqView(r), { milestone: null })))
      .sort((a, b) => (a.cancelled.at < b.cancelled.at ? 1 : a.cancelled.at > b.cancelled.at ? -1 : 0));
    const allR = milestonesV.flatMap((m) => m.requirements), nowMs = Date.now(), DAYS = 14;
    const laterV = liveReqs(p.later).map(reqView);
    const within = (list) => list.filter((r) => r.done_at && nowMs - Date.parse(r.done_at) <= DAYS * 864e5).length;
    const recentOut = within(cancelledV.concat(laterV)), recent = within(allR) + recentOut;
    const remain = allR.filter((r) => r.status !== 'done').length;
    const pace = { window_days: DAYS, done_recent: recent, done_recent_out: recentOut, remaining: remain, eta_days: recent && remain ? Math.ceil(remain / (recent / DAYS)) : null,
      blocked: allR.filter((r) => r.status === 'blocked').length, hold: allR.filter((r) => r.status === 'hold').length };
    return ok({
      id: p.id, name: p.name, goal: p.goal, start: p.start, finish: p.finish, progress: progressOf(state, p),
      members: p.members.map((id) => pubUser(state, id)),
      milestones: milestonesV, pace,
      later: laterV,
      cancelled: cancelledV,
      may_change_requirements: state.users[uid].kind === 'human',
    });
  }

  function search(state, uid, q) {
    q = String(q || '').trim().toLowerCase();
    if (!q) return ok({ q: '', results: [], requirements: [] });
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
      [['제목', t.title], ['상위 요구사항', fr.req.title], ['다음 조치', t.next_action], ['진행 상황', t.current_state], [t.status === 'hold' ? '보류 사유' : '막힘 사유', t.blocked_reason], ['완료 조건', t.done_criteria.join(' / ')]]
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
    // 업무로는 걸리지 않은 요구사항(업무가 없거나 볼 수 없음)도 제목과 메모로 찾는다. 프로젝트 구성원에게만 보인다.
    const shown = new Set(results.map((t) => t.requirement.id));
    const requirements = state.projects.filter((p) => p.members.includes(uid)).flatMap((p) => p.milestones.flatMap((m) => m.requirements).concat(p.later).filter((r) => !shown.has(r.id)).map((r) => {
      const hits = [['제목', r.title], ['메모', r.note]].map(([where, x]) => ({ where, text: x && snip(x) })).filter((h) => h.text);
      return hits.length ? { id: r.id, title: r.title, status: reqStatus(state, r), cancelled: !!r.cancelled, later: p.later.includes(r), project: { id: p.id, name: p.name }, hits } : null;
    })).filter(Boolean);
    return ok({ q, results, requirements });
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
      if (prefix === 't' ? !has(state.tasks, id) : prefix === 'c' ? !state.records.some((r) => r.id === id) : prefix === 'r' ? !findReq(state, id) : true) return id;
    }
  };
  function logChange(state, task, text, actor, now) {
    state.changes.push({ id: nextId(state, 'g'), project_id: task.project_id, task_id: task.id, text, actor_id: actor, at: now });
  }
  // 요구사항 자체의 변경(추가·변경·취소·복원). 업무의 변경과 같은 목록에 같은 모양으로 올린다(업무 없이 요구사항을 가리킨다).
  function logReqChange(state, project, req, text, actor, now) {
    state.changes.push({ id: nextId(state, 'g'), project_id: project.id, task_id: null, requirement_id: req.id, text, actor_id: actor, at: now });
  }
  const nameOf = (state, id) => { const u = state.users[id]; return u ? `${u.name}(${u.team})` : '없음'; };

  function addRecord(state, uid, task, body, now) {
    if (!body || typeof body !== 'object') return err(422, '기록 내용이 올바르지 않습니다.');
    const kind = body.kind;
    const text = para(body.body);
    const evidence = txt(body.evidence);
    let outcome = body.outcome;
    const defs = stageDefs(task);
    if (kind !== 'note' && !defs.some((d) => d.key === kind)) return err(422, '기록 종류를 선택해 주세요.');
    // 구현 완료 보고는 그 업무를 맡은 사람만 남긴다.
    if (kind === 'impl' && kindRefusal(state, task, uid, kind)) return err(422, `${kindRefusal(state, task, uid, kind)} 이어서 맡으려면 먼저 업무를 인계받아 주세요.`);
    // 근거가 빠진 것과 최신이 아닌 것이 겹치면 한 번에 함께 알린다.
    const also = ['func', 'field'].includes(kind) && !evidence ? '검증 결과에는 확인한 근거를 적어 주세요.' : undefined;
    const stale = (msg) => err(409, msg + (also ? ' ' + also : ''), { task: taskDetail(state, task, uid), also });
    // 검증 결과는 기록하는 사람이 본 완료 조건 기준으로만 남긴다.
    if (kind !== 'note' && body.criteria_version !== task.criteria_version) {
      return stale(criteriaCause(task) === 'requirement' ? `상위 요구사항이 바뀌었습니다(현행 기준 ${task.criteria_version}차). 바뀐 요구사항을 확인한 뒤 다시 저장해 주세요.` : `완료 조건이 바뀌었습니다(현행 기준 ${task.criteria_version}차). 새 완료 조건을 확인한 뒤 다시 저장해 주세요.`);
    }
    // 구현을 다시 보고하면 검증 결과가 효력을 잃고 완료가 풀린다. 보고하는 사람이 보지 못한 결과나 완료가 있으면 먼저 알리고, 본 뒤에 다시 저장하게 한다.
    const undo = kind === 'impl' ? unseenUndo(state, task, body.rev) : null;
    if (undo) return err(409, `${undo.message} 저장되지 않았습니다. 확인한 뒤 다시 저장해 주세요.`, { task: taskDetail(state, task, uid), undo: undo.effect });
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
    // 도구가 시험 명령을 직접 실행했으면 그 명령과 종료 코드를 근거에 남긴다. 건수는 0으로 끝난 명령에서 읽은 것만 받는다.
    if (given(pin.test_cmd) || given(pin.test_exit)) {
      const cmd = typeof pin.test_cmd === 'string' ? txt(pin.test_cmd) : '', ex = pin.test_exit;
      if (!cmd || cmd.length > 300 || !Number.isInteger(ex) || ex < 0 || ex > 255) return err(422, '실행한 시험 명령(300자까지)과 그 종료 코드를 함께 적어 주세요.');
      if (outcome === 'pass' && ex !== 0) return err(422, `시험 명령의 종료 코드가 ${ex}입니다. 0으로 끝나지 않았으면 결과를 통과로 남길 수 없습니다.`);
      if (hasTest && ex !== 0) return err(422, '0으로 끝나지 않은 시험 명령의 건수는 근거로 남길 수 없습니다. 명령과 종료 코드만 남겨 주세요.');
      proof = Object.assign(proof || { commit: null, test_passed: null, test_total: null }, { test_cmd: cmd, test_exit: ex });
    }
    if (pin.dirty != null && pin.dirty !== true && pin.dirty !== false) return err(422, '근거 형식이 올바르지 않습니다.');
    if (pin.dirty === true && !commit) return err(422, '커밋되지 않은 변경이 있었다는 표시는 코드 변경 번호와 함께 적어 주세요.');
    if (pin.dirty === true) proof.dirty = true;
    // 코드 변경 번호나 시험 건수만으로는 무엇을 확인했는지 알 수 없다. 검증 결과에는 확인한 근거를 글로 적는다.
    const oldImpl = ['func', 'field', 'deploy'].includes(kind) && (body.seen_impl || null) !== latestImplId(state, task);
    if (also && !oldImpl) return err(422, also);
    // 검증·배포 결과는 기록하는 사람이 본 구현 보고에 대해서만 남긴다. 그 사이 구현이 다시 보고됐으면 받지 않는다.
    if (oldImpl) return stale('구현이 다시 보고되었습니다. 최신 구현을 확인한 뒤 다시 저장해 주세요.');
    if (kind === 'func') {
      if (kindRefusal(state, task, uid, kind)) return err(422, `${kindRefusal(state, task, uid, kind)} 맡지 않은 다른 사람이 남겨야 합니다.`);
    } else if (kindRefusal(state, task, uid, kind)) return err(422, kindRefusal(state, task, uid, kind));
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
      if (purpose === 'review' && rs === 'func' && didWork(state, task, to)) return err(422, `${nameOf(state, to)} 님은 이 업무를 맡았던 사람이어서 ${task.track === 'check' ? '검수를' : '검증을'} 요청할 수 없습니다. 맡지 않은 다른 사람을 선택해 주세요.`);
      if (purpose === 'review' && rs !== 'func' && (state.users[to].kind === 'ai' || to === uid)) return err(422, '실사용자 검증과 운영 배포는 다른 사람(AI 제외)에게만 요청할 수 있습니다.');
      ho = { to, act, purpose, stage: rs };
    }
    const voids = kind === 'impl' ? stagesOf(state, task).filter((x) => x.key !== 'impl' && ['pass', 'fail'].includes(x.state)).map((x) => x.label) : [];
    const rec = { id: nextId(state, 'c'), task_id: task.id, author_id: uid, kind: kind === 'note' && ho ? (ho.purpose === 'review' ? 'review_req' : 'handoff') : kind, outcome, body: text, evidence, proof, criteria_version: task.criteria_version, at: now };
    state.records.push(rec);
    task.updated_at = now; task.rev += 1;
    const stage = defs.find((s) => s.key === kind);
    // 검증자가 본 코드 변경 번호가 구현 보고의 것과 달라도 받는다(다른 곳에서 확인했을 수 있다). 다만 다르다는 사실을 결과에 적는다.
    const ag = againstOf(state, task, rec), off = ag && ag.mismatch ? { impl_commit: ag.impl_commit, commit: ag.commit } : null;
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
    const agent = state.agents.find((a) => a.id === uid && a.task_id === task.id);
    if (agent) { agent.last_result = text; agent.last_result_at = now; agent.last_polled_at = now; agent.connected = true; }
    return ok({
      saved: { record_id: rec.id, commit_mismatch: off || undefined, kept: kind === 'note' && !ho && task.status !== 'done' && !!task.next_owner_id, summary: (kind === 'impl' ? '구현 완료 보고가 기록되었습니다.' : stage ? `${stage.label} 결과가 ‘${stage[outcome]}’${ro(stage[outcome])} 기록되었습니다.` : '기록 1건이 추가되었습니다.') + (off ? ` 검증한 코드 변경 번호(${off.commit.slice(0, 10)})가 구현 보고의 코드 변경 번호(${off.impl_commit.slice(0, 10)})와 다릅니다. 다르다는 사실이 기록에 함께 보입니다.` : '') + (reopened ? ' 업무가 완료에서 진행 중으로 돌아갔습니다.' : '') + (returned ? ` 다음 조치 담당자가 업무 담당자 ${nameOf(state, task.assignee_id)} 님으로 변경되었습니다.` : '') + (ho && !reopened ? (ho.purpose === 'work' ? ` 업무 담당자와 다음 조치 담당자가 모두 ${nameOf(state, ho.to)} 님으로 변경되었습니다.` : ` ${nameOf(state, ho.to)} 님에게 ${ho.stage !== 'func' ? stage_label(defs, ho.stage) + eulCore(stage_label(defs, ho.stage)) : task.track === 'check' ? '검수를' : '검증을'} 요청했습니다.`) : '') },
      task: taskDetail(state, task, uid),
    });
  }

  // 완료된 업무에는 다음 조치가 없다. 무엇을 바꾸려 했는지에 맞춰 거절한다. 저장 전 화면도 같은 문구를 쓴다.
  const NEXT_LOCKED = { owner: '완료된 업무는 인계할 수 없습니다. 상태를 먼저 변경해 주세요.', action: '완료된 업무에는 다음 조치를 적을 수 없습니다. 다음 조치를 비우거나, 상태를 진행 중으로 바꾸고 다음 조치 담당자를 지정해 주세요.' };
  const STATE_DONE = '완료 처리되었다.';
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
      return err(422, next.next_owner_id !== task.next_owner_id ? NEXT_LOCKED.owner : NEXT_LOCKED.action);
    }
    const criteriaChanged = JSON.stringify(next.done_criteria) !== JSON.stringify(task.done_criteria);
    if (next.status === 'done' && task.status !== 'done') {
      if (!mayComplete(state, task, uid)) return err(422, `완료 처리는 업무 담당자와 프로젝트 책임자 ${nameOf(state, projectOwner(state, task))} 님만 할 수 있습니다.`);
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
    if (next.status === 'done' && task.status !== 'done' && next.current_state === task.current_state && task.current_state !== STATE_DONE) {
      next.current_state = STATE_DONE;
      changes.push({ field: 'current_state', label: EDITABLE.current_state, from: show('current_state', task.current_state), to: STATE_DONE }); // 시스템이 고쳐 쓴 것도 바뀐 것으로 알린다
    }
    if (next.current_state !== task.current_state) next.state_at = now;
    const moved0 = next.next_owner_id !== task.next_owner_id && next.next_owner_id;
    if (moved0) next.handoff_kind = 'work';
    if (moved0) { next.handoff_from = uid; next.handed_at = now; next.workers = (task.workers || []).slice(); passWork(next, next.next_owner_id); }
    const lost = criteriaChanged && hasBasis(state, task); // 효력을 잃는 것이 있을 때만 재검증을 말한다
    let recalled = false;
    if (criteriaChanged) {
      next.criteria_version = task.criteria_version + 1;
      next.criteria_log = task.criteria_log.concat([{ version: next.criteria_version, items: next.done_criteria.slice(), at: now, by: uid }]);
      // 종전 기준을 두고 보낸 검증 요청은 풀린다. 담당자를 함께 바꿨으면 그 선택을, 다음 조치를 직접 썼으면 그 글을 따른다.
      if (awaiting(task) && next.next_owner_id === task.next_owner_id && next.assignee_id !== next.next_owner_id) {
        recalled = true;
        const wrote = next.next_action !== task.next_action ? next.next_action : null;
        recall(state, next);
        if (wrote) next.next_action = wrote;
        next.handoff_kind = 'criteria'; next.handoff_from = uid; next.handed_at = now;
        changes.push({ field: 'next_owner_id', label: '다음 조치 담당자', from: nameOf(state, task.next_owner_id), to: nameOf(state, next.next_owner_id) });
        if (!wrote && next.next_action !== task.next_action) changes.push({ field: 'next_action', label: '다음 조치', from: task.next_action, to: next.next_action });
      }
    }
    if (next.assignee_id !== task.assignee_id) changes.push({ field: 'assignee_id', label: '업무 담당자', from: nameOf(state, task.assignee_id), to: nameOf(state, next.assignee_id) });
    let offDone = '';
    if (next.status === 'done' && task.status !== 'done') {
      const f = stagesOf(state, task).find((s) => s.key === 'func'), ag = f && f.current && f.current.against;
      const of = stagesOf(state, task).find((s) => s.current && s.current.over_fail);
      if (of) offDone = `같은 구현에 ${nameOf(state, state.records.find((r) => r.id === of.current.over_fail.record_id).author_id)} 님이 ‘${of.label}’에 남긴 실패 결과가 있는 채로 완료 처리되었습니다(그 뒤 구현은 다시 보고되지 않았고, 다른 사람의 통과가 나왔습니다).`;
      if (ag && ag.mismatch) offDone = (offDone ? offDone + ' ' : '') + `‘${f.label}’ 통과는 구현 보고(${ag.impl_commit.slice(0, 10)})와 다른 코드 변경 번호(${ag.commit.slice(0, 10)})에서 나온 결과입니다. 그 상태로 완료 처리되었습니다.`;
    }
    if (recalled) delete task.review_stage;
    Object.assign(task, next, { rev: task.rev + 1, done_at: next.status === 'done' ? (task.status === 'done' ? task.done_at || task.updated_at : now) : null, updated_at: now });
    state.records.push({
      id: nextId(state, 'c'), task_id: task.id, author_id: uid, kind: 'edit', outcome: null,
      body: changes.map((c) => `${c.label}: ${c.from} → ${c.to}`).join('\n') + (lost ? '\n완료 조건이 바뀌어 지금까지의 검증 결과는 종전 기준으로 남습니다.' : '') + (offDone ? '\n' + offDone : ''),
      evidence: '', criteria_version: task.criteria_version, at: now,
    });
    const moved = !recalled && changes.some((c) => c.field === 'next_owner_id') && task.next_owner_id;
    const st = changes.find((c) => c.field === 'status');
    const rest = changes.filter((c) => !['status', 'current_state', 'assignee_id', 'next_owner_id'].includes(c.field)).map((c) => c.label);
    const what = [moved ? `${nameOf(state, task.next_owner_id)} 님에게 인계` : '', st ? `상태: ${st.to}` : '', rest.length ? rest.join(', ') + ' 변경' : '', recalled ? RECALLED(task) : ''].filter(Boolean).join('. ');
    if (what) logChange(state, task, what, uid, now);
    const edited = changes.length;
    // 저장 전에 알린 것을 저장 후에도 그대로 적는다: 완료 조건이 바뀌면 이전 결과는 종전 기준으로 남는다.
    if (lost && task.track !== 'check') changes.push({ field: 'criteria_impl', label: '구현 단계', from: '', to: '현행 기준에서는 미실시 · 구현 완료를 다시 보고' });
    if (lost) changes.push({ field: 'criteria_results', label: '지금까지의 검증 결과', from: '', to: '종전 기준으로 남음 · 새 조건으로 다시 검증' });
    return ok({
      saved: { summary: `${edited}개 항목이 반영되었습니다.${offDone ? ' ' + offDone : ''}`, notice: offDone || undefined, changes, criteria_changed: criteriaChanged },
      task: taskDetail(state, task, uid),
    });
  }

  // 업무 등록: 요구사항 아래에 구성원이 새 업무를 만든다. 등록한 사람이 업무 담당자가 된다.
  // 업무를 등록할 수 있는 요구사항인지. 등록과, 등록 전에 미리 확인하는 조회가 같은 판단을 쓴다.
  const noTaskWhy = (fr) => (fr.req.cancelled ? '취소된 요구사항에는 업무를 등록할 수 없습니다. 요구사항을 복원한 뒤 등록해 주세요.'
    : !fr.milestone ? '후순위 요구사항에는 업무를 등록할 수 없습니다. 현재 범위의 요구사항으로 올린 뒤 등록해 주세요.' : null);
  function reqForTask(state, uid, rid) {
    const fr = typeof rid === 'string' ? findReq(state, rid) : null;
    if (!fr || !fr.project.members.includes(uid)) return { error: err(404, '요구사항을 찾을 수 없습니다.') };
    const why = noTaskWhy(fr);
    return why ? { error: err(422, why) } : fr;
  }
  function createTask(state, uid, body, now) {
    if (!body || typeof body !== 'object') return err(422, '업무 내용이 올바르지 않습니다.');
    const fr = reqForTask(state, uid, body.requirement_id);
    if (fr.error) return fr.error;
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

  /* ───────────── 요구사항 추가·변경·취소·복원 ───────────── */
  // 무엇을 만들지는 사람이 정한다. 프로젝트의 사람 구성원만 요구사항을 바꾸고, AI는 바꾸지 못한다.
  // 요구사항 한 건의 지금 모습과 변경 이력(오래된 것부터). 볼 수 없는 업무는 건수만 알린다.
  function reqDetail(state, fr, uid) {
    const r = fr.req, all = tasksOfReq(state, r.id), ts = all.filter((t) => canSee(state, t, uid));
    const hist = (r.history || []).map((h) => histView(state, h));
    return {
      requirement: { id: r.id, title: r.title, note: r.note || '', rev: reqRev(r), status: reqStatus(state, r), later: !fr.milestone, cancelled: cancelView(state, r),
        change_count: hist.length, last_change: hist.length ? hist[hist.length - 1] : null, history: hist,
        tasks: ts.map((t) => taskSummary(state, t)), hidden_tasks: all.length - ts.length },
      project: { id: fr.project.id, name: fr.project.name },
      milestone: fr.milestone ? { id: fr.milestone.id, title: fr.milestone.title } : null,
      can_add_task: !noTaskWhy(fr), add_task_refusal: noTaskWhy(fr), // 등록 때의 거절 문구와 같다
      may_change: state.users[uid].kind === 'human',
    };
  }
  const placeOf = (ms) => (ms ? ms.title : '후순위');
  const sameTitle = (p, title, except) => p.milestones.flatMap((m) => m.requirements).concat(p.later).some((r) => r !== except && !r.cancelled && r.title === title);

  // 글이 아닌 값을 조용히 글로 바꾸거나 지우지 않는다.
  const TEXT_LABEL = { title: '제목은', note: '메모는', reason: '사유는' };
  const notText = (o, keys) => { const k = keys.find((x) => has(o, x) && typeof o[x] !== 'string'); return k ? err(422, `${TEXT_LABEL[k]} 글로 입력해 주세요.`) : null; };
  const REQ_FIELDS = ['title', 'note', 'milestone_id', 'later'];
  // 요구사항은 중간 목표 안에서 늘 만든 차례대로 놓인다. 옮겼다가 되돌려도 원래 자리로 돌아온다. 차례는 처음 옮길 때 지금 순서에서 매긴다.
  function placeReq(p, r, from, dest) {
    const lists = p.milestones.map((m) => m.requirements).concat([p.later]);
    let n = Math.max(0, ...lists.flat().map((x) => x.ord || 0));
    lists.flat().forEach((x) => { if (!x.ord) x.ord = ++n; });
    from.splice(from.indexOf(r), 1);
    const i = dest.findIndex((x) => x.ord > r.ord);
    dest.splice(i < 0 ? dest.length : i, 0, r);
  }

  function createReq(state, uid, pid, body, now) {
    const p = projectOf(state, pid);
    // 볼 수 없는 프로젝트는 없는 프로젝트와 똑같이 응답한다.
    if (!p || !p.members.includes(uid)) return err(404, '프로젝트를 찾을 수 없습니다.');
    if (state.users[uid].kind !== 'human') return err(403, AI_REQ);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return err(422, '요구사항 내용이 올바르지 않습니다.');
    if (notText(body, ['title', 'note'])) return notText(body, ['title', 'note']);
    const title = txt(body.title), note = txt(body.note);
    if (!title || title.length > 200) return err(422, '제목은 1~200자로 입력해 주세요.');
    if (note.length > 500) return err(422, '메모는 500자까지 입력할 수 있습니다.');
    if (body.later != null && typeof body.later !== 'boolean') return err(422, '후순위 여부가 올바르지 않습니다.');
    const toLater = body.later === true, hasMs = body.milestone_id != null;
    if (toLater === hasMs) return err(422, '요구사항을 둘 중간 목표를 지정하거나 후순위로 지정해 주세요. 둘 중 하나만 지정할 수 있습니다.');
    const ms = hasMs ? p.milestones.find((m) => m.id === body.milestone_id) : null;
    if (hasMs && !ms) return err(422, '중간 목표를 찾을 수 없습니다.');
    if (sameTitle(p, title, null)) return err(409, '같은 프로젝트에 같은 제목의 요구사항이 이미 있습니다.');
    const changes = [{ field: 'title', label: '제목', from: '', to: title }, { field: 'milestone_id', label: '중간 목표', from: '', to: placeOf(ms), from_id: null, to_id: ms ? ms.id : null }];
    if (note) changes.push({ field: 'note', label: '메모', from: '', to: note });
    const r = { id: nextId(state, 'r'), title, rev: 1, history: [{ kind: 'create', by: uid, at: now, reason: '', reverify: null, changes }] };
    if (note) r.note = note;
    if (toLater) r.own_status = 'hold'; // 후순위 요구사항은 업무가 없는 동안 보류로 보인다(처음부터 있던 후순위와 같다)
    (ms ? ms.requirements : p.later).push(r);
    logReqChange(state, p, r, '요구사항 추가', uid, now);
    return ok(Object.assign({ saved: { summary: '요구사항이 추가되었습니다.', requirement_id: r.id, changes: changes.map((c) => Object.assign({}, c)) } }, reqDetail(state, findReq(state, r.id), uid)));
  }

  // 요구사항 내용이 실제로 달라졌을 때 그 아래 업무 한 건에 하는 일. 업무의 완료 조건이 바뀔 때와 같다:
  // 기준 버전이 올라가 지금까지의 검증 결과는 종전 기준으로 남고, 완료된 업무는 완료가 풀려 담당자에게 돌아간다.
  function rebaseTask(state, uid, task, why, now) {
    const pending = awaiting(task), before = Object.assign({}, task);
    task.criteria_version += 1;
    task.criteria_log = task.criteria_log.concat([{ version: task.criteria_version, items: task.done_criteria.slice(), at: now, by: uid, cause: 'requirement' }]);
    const reopened = task.status === 'done';
    if (reopened) {
      task.status = 'doing'; task.done_at = null; task.next_owner_id = task.assignee_id || projectOwner(state, task);
      task.next_action = '현행 기준으로 제3자 기능 검증을 요청한다'; // 아래에서 지금 단계에 맞춰 다시 정한다
      task.current_state = '완료 후 상위 요구사항의 내용이 바뀌어 다시 열렸다. 지금까지의 검증 결과는 종전 기준으로 남는다.';
      task.handoff_from = uid; task.handed_at = now; task.handoff_kind = 'reopen'; task.state_at = now;
    }
    if (pending) { recall(state, task); task.handoff_kind = 'criteria'; task.handoff_from = uid; task.handed_at = now; }
    const na = sysNext(task, stagesOf(state, task));
    if (na && na !== task.next_action) {
      task.next_action = na;
      if (task.handoff_kind === 'result') { task.handoff_kind = 'criteria'; task.handoff_from = uid; task.handed_at = now; }
    }
    task.rev += 1; task.updated_at = now;
    state.records.push({ id: nextId(state, 'c'), task_id: task.id, author_id: uid, kind: 'edit', outcome: null,
      body: `상위 요구사항이 바뀌었습니다.\n${why}\n요구사항의 내용이 바뀌어 지금까지의 검증 결과는 종전 기준으로 남습니다.${reopened ? '\n완료 처리가 풀렸습니다.' : ''}${pending ? `\n${task.track === 'check' ? '검수' : '검증'} 요청이 풀려 다음 조치 담당자가 업무 담당자 ${nameOf(state, task.assignee_id)} 님으로 변경되었습니다.` : ''}`,
      evidence: '', proof: null, criteria_version: task.criteria_version, at: now, cause: 'requirement' });
    noteChanges(state, task, before);
    logChange(state, task, ['상위 요구사항 변경으로 재검증 필요', reopened ? '완료가 풀림' : '', pending ? RECALLED(task) : ''].filter(Boolean).join('. '), uid, now);
    return reopened;
  }

  function editReq(state, uid, fr, body, now) {
    const r = fr.req, p = fr.project;
    if (!body || typeof body !== 'object' || Array.isArray(body)) return err(422, '변경할 항목이 올바르지 않습니다.');
    if (body.rev !== reqRev(r)) return err(409, '다른 사람이 먼저 이 요구사항을 바꿨습니다. 최신 내용을 확인한 뒤 다시 변경해 주세요.', reqDetail(state, fr, uid));
    if (r.cancelled) return err(422, '취소된 요구사항은 변경할 수 없습니다. 요구사항을 복원한 뒤 다시 변경해 주세요.');
    const f = body.fields;
    if (!f || typeof f !== 'object' || Array.isArray(f)) return err(422, '변경할 항목이 올바르지 않습니다.');
    const odd = Object.keys(f).find((k) => !REQ_FIELDS.includes(k));
    if (odd !== undefined) return err(422, `변경할 수 없는 항목입니다: ${txt(odd).slice(0, 60)}. 제목(title), 메모(note), 중간 목표(milestone_id), 후순위(later)만 변경할 수 있습니다.`);
    if (notText(f, ['title', 'note']) || notText(body, ['reason'])) return notText(f, ['title', 'note']) || notText(body, ['reason']);
    const title = has(f, 'title') ? txt(f.title) : r.title, note = has(f, 'note') ? txt(f.note) : (r.note || '');
    if (!title || title.length > 200) return err(422, '제목은 1~200자로 입력해 주세요.');
    if (note.length > 500) return err(422, '메모는 500자까지 입력할 수 있습니다.');
    if (f.later != null && typeof f.later !== 'boolean') return err(422, '후순위 여부가 올바르지 않습니다.');
    if (f.later === true && f.milestone_id != null) return err(422, '중간 목표와 후순위를 함께 지정할 수 없습니다. 둘 중 하나만 지정해 주세요.');
    let dest = fr.milestone; // null이면 후순위
    if (f.later === true) dest = null;
    else if (f.milestone_id != null) { dest = p.milestones.find((m) => m.id === f.milestone_id) || null; if (!dest) return err(422, '중간 목표를 찾을 수 없습니다.'); }
    else if (f.later === false && !fr.milestone) return err(422, '현재 범위로 올릴 중간 목표를 지정해 주세요.');
    const reason = txt(body.reason);
    if (!reason) return err(422, '변경 사유를 적어 주세요.');
    if (reason.length > 500) return err(422, '변경 사유는 500자까지 입력할 수 있습니다.');
    const changes = [];
    if (title !== r.title) changes.push({ field: 'title', label: '제목', from: r.title, to: title });
    if (note !== (r.note || '')) changes.push({ field: 'note', label: '메모', from: r.note || '(비어 있음)', to: note || '(비어 있음)' });
    const content = changes.length > 0, moved = dest !== fr.milestone;
    if (moved) changes.push({ field: 'milestone_id', label: '중간 목표', from: placeOf(fr.milestone), to: placeOf(dest), from_id: fr.milestone ? fr.milestone.id : null, to_id: dest ? dest.id : null });
    // 재검증 여부는 짐작하지 않는다. 제목이나 메모가 바뀌면 바꾸는 사람이 정해야 한다.
    if (content && typeof body.reverify !== 'boolean') return err(422, '제목이나 메모를 바꿀 때는 재검증 여부를 정해 주세요. 내용이 실제로 달라졌으면 재검증 필요(reverify: true), 표현만 다듬었으면 재검증 불필요(reverify: false)로 지정합니다. 정하지 않은 변경은 저장하지 않습니다.');
    if (!content && body.reverify === true) return err(422, '제목과 메모가 바뀌지 않아 재검증을 요구할 수 없습니다. 중간 목표를 옮기거나 후순위로 돌리는 것은 검증 결과에 영향을 주지 않습니다.');
    if (title !== r.title && sameTitle(p, title, r)) return err(409, '같은 프로젝트에 같은 제목의 요구사항이 이미 있습니다.');
    if (!changes.length) return ok(Object.assign({ saved: { summary: '바뀐 항목이 없어 저장하지 않았습니다.', changes: [] } }, reqDetail(state, fr, uid)));
    const reverify = content ? body.reverify : null;
    r.title = title;
    if (note) r.note = note; else delete r.note;
    if (moved) {
      placeReq(p, r, fr.milestone ? fr.milestone.requirements : p.later, dest ? dest.requirements : p.later);
      // 후순위는 업무가 없는 동안 보류로, 현재 범위는 시작 전으로 보인다.
      if (dest) delete r.own_status; else if (!r.own_status) r.own_status = 'hold';
    }
    // 내용이 실제로 달라졌으면 그 요구사항의 업무 가운데 효력을 잃을 것이 있는 업무(볼 수 없는 업무 포함)를 새 기준으로 돌린다.
    // 구현 보고도 검증도 요청도 없던 업무는 그대로 둔다. 이동은 검증에 영향을 주지 않는다.
    const edited = changes.length;
    let rebased = 0, reopened = 0;
    if (reverify) {
      const why = changes.filter((c) => c.field !== 'milestone_id').map((c) => `${c.label}: ${c.from} → ${c.to}`).join('\n') + `\n변경 사유: ${reason}`;
      tasksOfReq(state, r.id).filter((t) => hasBasis(state, t)).forEach((t) => { rebased += 1; if (rebaseTask(state, uid, t, why, now)) reopened += 1; });
    }
    r.rev = reqRev(r) + 1;
    r.history = (r.history || []).concat([{ kind: content ? 'edit' : 'move', by: uid, at: now, reason, reverify, reverified_tasks: rebased, changes: changes.map((c) => Object.assign({}, c)) }]);
    const names = changes.filter((c) => c.field !== 'milestone_id').map((c) => c.label).join('·');
    const what = [content ? `요구사항 ${names} 변경` : '', reverify && rebased ? `업무 ${rebased}건 재검증 필요` : '',
      moved ? (!dest ? '요구사항을 후순위로 옮김' : !fr.milestone ? '요구사항을 현재 범위로 옮김' : '요구사항의 중간 목표 변경') : ''].filter(Boolean).join('. ');
    logReqChange(state, p, r, what, uid, now);
    // 저장 후에 반영된 것을 사실대로 적는다: 재검증 대상이 된 업무와 완료가 풀린 업무.
    if (reverify) changes.push({ field: 'reverify', label: '지금까지의 검증 결과', from: '', to: rebased ? `업무 ${rebased}건은 종전 기준으로 남음 · 새 내용으로 다시 검증` : '재검증할 업무 없음' });
    if (reopened) changes.push({ field: 'reopened', label: '완료된 업무', from: '', to: `${reopened}건의 완료가 풀림 · 진행 중으로 변경` });
    if (reverify === false) changes.push({ field: 'reverify', label: '지금까지의 검증 결과', from: '', to: '그대로 유지 · 표현만 변경' });
    const tail = reverify ? (rebased ? ` 업무 ${rebased}건의 지금까지의 검증 결과는 종전 기준으로 남으며, 재검증이 필요합니다.${reopened ? ` 완료된 업무 ${reopened}건은 완료가 풀렸습니다.` : ''}` : ' 재검증할 업무가 없습니다.') : reverify === false ? ' 검증 결과는 그대로입니다.' : moved ? ' 검증 결과에는 영향이 없습니다.' : '';
    const crossed = moved && !dest !== !fr.milestone, open = crossed ? tasksOfReq(state, r.id).filter((t) => t.status !== 'done').length : 0;
    const todo = !open ? '' : dest ? ` 끝나지 않은 업무 ${open}건이 처리할 업무로 돌아옵니다.` : ` 끝나지 않은 업무 ${open}건은 처리할 업무에서 빠집니다.`;
    return ok(Object.assign({ saved: { summary: `${edited}개 항목이 반영되었습니다.${tail}${todo}`, changes, reverify, reverified_tasks: rebased, reopened_tasks: reopened } }, reqDetail(state, findReq(state, r.id), uid)));
  }

  // 취소: 요구사항을 지우지 않고 진척과 처리할 업무에서만 뺀다. 업무와 기록은 손대지 않으므로 복원하면 그대로 돌아온다.
  function cancelReq(state, uid, fr, body, now) {
    const r = fr.req;
    if (!body || typeof body !== 'object' || Array.isArray(body)) return err(422, '취소 내용이 올바르지 않습니다.');
    if (body.rev !== reqRev(r)) return err(409, '다른 사람이 먼저 이 요구사항을 바꿨습니다. 최신 내용을 확인한 뒤 다시 취소해 주세요.', reqDetail(state, fr, uid));
    if (r.cancelled) return err(409, '이미 취소된 요구사항입니다.', reqDetail(state, fr, uid));
    if (notText(body, ['reason'])) return notText(body, ['reason']);
    const reason = txt(body.reason);
    if (!reason) return err(422, '취소 사유를 적어 주세요.');
    if (reason.length > 500) return err(422, '취소 사유는 500자까지 입력할 수 있습니다.');
    r.cancelled = { by: uid, at: now, reason };
    r.rev = reqRev(r) + 1;
    r.history = (r.history || []).concat([{ kind: 'cancel', by: uid, at: now, reason, reverify: null, changes: [] }]);
    // 후순위였던 요구사항은 처음부터 진척과 처리할 업무에 없었다. 빠진다고도 돌아온다고도 적지 않는다.
    const inScope = !!fr.milestone, open = inScope ? tasksOfReq(state, r.id).filter((t) => t.status !== 'done').length : 0;
    logReqChange(state, fr.project, r, '요구사항 취소', uid, now);
    return ok(Object.assign({ saved: { summary: `요구사항이 취소되었습니다.${inScope ? ' 진척에서 빠집니다.' : ''}${open ? ` 끝나지 않은 업무 ${open}건은 처리할 업무에서 빠집니다.` : ''} 업무와 기록은 지워지지 않으며, 복원하면 그대로 돌아옵니다.`, open_tasks: open,
      changes: [{ field: 'cancelled', label: '요구사항', from: '', to: inScope ? '취소됨 · 진척과 처리할 업무에서 빠짐' : '취소됨' }] } }, reqDetail(state, fr, uid)));
  }
  function restoreReq(state, uid, fr, body, now) {
    const r = fr.req;
    if (!body || typeof body !== 'object' || Array.isArray(body)) return err(422, '복원 내용이 올바르지 않습니다.');
    if (body.rev !== reqRev(r)) return err(409, '다른 사람이 먼저 이 요구사항을 바꿨습니다. 최신 내용을 확인한 뒤 다시 복원해 주세요.', reqDetail(state, fr, uid));
    if (!r.cancelled) return err(409, '취소된 요구사항이 아닙니다. 복원할 것이 없습니다.', reqDetail(state, fr, uid));
    if (sameTitle(fr.project, r.title, r)) return err(409, '같은 프로젝트에 같은 제목의 요구사항이 이미 있어 복원할 수 없습니다. 그 요구사항의 제목을 바꾸거나 취소한 뒤 다시 복원해 주세요.', reqDetail(state, fr, uid));
    if (notText(body, ['reason'])) return notText(body, ['reason']);
    const reason = txt(body.reason);
    if (reason.length > 500) return err(422, '복원 사유는 500자까지 입력할 수 있습니다.');
    delete r.cancelled;
    r.rev = reqRev(r) + 1;
    r.history = (r.history || []).concat([{ kind: 'restore', by: uid, at: now, reason, reverify: null, changes: [] }]);
    const inScope = !!fr.milestone, open = inScope ? tasksOfReq(state, r.id).filter((t) => t.status !== 'done').length : 0;
    logReqChange(state, fr.project, r, '요구사항 복원', uid, now);
    return ok(Object.assign({ saved: { summary: `${inScope ? '요구사항이 복원되었습니다. 진척에 다시 들어갑니다.' : '요구사항이 후순위로 복원되었습니다.'}${open ? ` 끝나지 않은 업무 ${open}건이 처리할 업무로 돌아옵니다.` : ''}`, open_tasks: open,
      changes: [{ field: 'cancelled', label: '요구사항', from: '취소됨', to: inScope ? '복원됨 · 진척과 처리할 업무에 다시 포함' : '복원됨 · 후순위' }] } }, reqDetail(state, fr, uid)));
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
    if (!has(state.users, owner) || !canSee(state, task, owner)) return err(422, '결정권자는 이 업무를 열람할 수 있는 사람이어야 합니다.');
    if (state.users[owner].kind !== 'human') return err(422, `${nameOf(state, owner)}${state.users[owner].kind === 'ai' ? '는 AI여서' : ' 님은'} 결정권자로 지정할 수 없습니다. 결정은 사람이 내립니다.`);
    if (!Array.isArray(body.options) || body.options.length < 2 || body.options.length > 5) return err(422, '선택지는 2~5개여야 합니다.');
    const options = [];
    for (let i = 0; i < body.options.length; i++) {
      const o = body.options[i] || {};
      const label = txt(o.label), effect = txt(o.effect), na = txt(o.next_action);
      if (!label || label.length > 100 || !effect || effect.length > 300 || !na || na.length > 500) return err(422, '선택지마다 이름, 영향, 선택 시 다음 조치를 적어 주세요.');
      if (!has(state.users, o.next_owner_id) || !canSee(state, task, o.next_owner_id)) return err(422, '선택지의 다음 조치 담당자는 이 업무를 열람할 수 있는 구성원이어야 합니다.');
      options.push({ id: String.fromCharCode(97 + i), label, effect, next_action: na, next_owner_id: o.next_owner_id });
    }
    // 추천은 선택지 가운데 하나여야 한다(0부터 센 차례). 벗어난 값을 조용히 버리지 않는다.
    if (body.recommended != null && !(Number.isInteger(body.recommended) && body.recommended >= 0 && body.recommended < options.length)) return err(422, `추천할 선택지는 1~${options.length}번 가운데에서 지정해 주세요.`);
    const rec = body.recommended != null ? options[body.recommended].id : null;
    task.decision = { question, why: why || '사람의 판단이 필요합니다', owner_id: owner, requested_by: uid, requested_at: now, recommended: rec, unblocks: true, options, chosen: null, chosen_at: null };
    task.status = 'blocked'; task.blocked_reason = reason; task.next_owner_id = owner; task.next_action = '결정한다: ' + question;
    task.handoff_from = uid; task.handed_at = now; task.handoff_kind = 'decision'; task.rev += 1; task.updated_at = now;
    state.records.push({ id: nextId(state, 'c'), task_id: task.id, author_id: uid, kind: 'note', outcome: null, body: `결정 요청: ${question}`, evidence: reason, proof: null, criteria_version: task.criteria_version, at: now, asks: true });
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
  // 그 저장 뒤에 같은 업무·요구사항이 다시 바뀌었는가. 다시 보낸 저장의 응답과 반영 여부 조회가 같은 판단을 쓴다.
  function savedSince(state, prev) {
    if (prev.task_id) { const t = has(state.tasks, prev.task_id) ? state.tasks[prev.task_id] : null; return !t || t.rev !== prev.rev_after; }
    if (prev.requirement_id) { const fr = findReq(state, prev.requirement_id); return !fr || reqRev(fr.req) !== prev.rev_after; }
    return false;
  }
  // 업무에 쓰는 요청(수정·기록·결정·결정 요청) 하나. 저장 전 미리 보기도 같은 길을 지난다.
  function writeTask(state, uid, task, m, p, body, now) {
    const before = Object.assign({}, task);
    const counted = stagesOf(state, task).filter((x) => ['pass', 'fail'].includes(x.state)).map((x) => x.key);
    let res = null;
    // 취소된 요구사항의 업무는 읽을 수만 있다. 기록·수정·결정은 요구사항을 복원한 뒤에 한다.
    const write = (m === 'PATCH' && p.length === 2) || (m === 'POST' && p.length === 3 && ['records', 'decision', 'decision-request'].includes(p[2]));
    if (write && reqCancelled(state, task.requirement_id)) return err(422, REQ_CANCELLED, { task: taskDetail(state, task, uid) });
    if (m === 'PATCH' && p.length === 2) res = editTask(state, uid, task, body, now);
    else if (m === 'POST' && p.length === 3 && p[2] === 'records') res = addRecord(state, uid, task, body, now);
    else if (m === 'POST' && p.length === 3 && p[2] === 'decision') res = decide(state, uid, task, body, now);
    else if (m === 'POST' && p.length === 3 && p[2] === 'decision-request') res = requestDecision(state, uid, task, body, now);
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
        // 후순위 요구사항의 업무를 넘기거나 요청했으면, 받는 사람의 목록에 아직 나오지 않는다는 것까지 적는다.
        if (deferred(state, task.requirement_id) && task.status !== 'done' && task.next_owner_id && (task.next_owner_id !== before.next_owner_id || (body && body.handoff))) {
          res.body.saved.summary = (res.body.saved.summary || '') + ' ' + LATER_NOTICE;
          if (res.body.saved.changes) res.body.saved.changes.push({ field: 'later', label: '처리할 업무', from: '', to: '표시되지 않음 · 후순위 요구사항' });
        }
        if (touched) res.body.task = taskDetail(state, task, uid);
      }
      if (res.status === 200) noteChanges(state, task, before);
      else if (body && Number.isInteger(body.rev) && body.rev < task.rev) res.body.changes_since = changesSince(state, task, body.rev); // 보던 화면 뒤에 누가 무엇을 바꿨는지 함께 알린다
      return res;
    }
    return null;
  }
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
      return ok({ applied: true, summary: (prev.saved && prev.saved.summary) || '', voided: !!(rec && rec.void), changed_since: savedSince(state, prev), task_rev: t && canSee(state, t, uid) ? t.rev : null });
    }
    if (m === 'GET' && p[0] === 'projects' && p.length === 2) return projectView(state, uid, p[1]);
    if (m === 'GET' && p[0] === 'requirements' && p.length === 2) {
      // 후순위이거나 취소된 요구사항도 내용과 이력을 읽을 수 있다. 업무를 등록할 수 있는지는 can_add_task와 add_task_refusal이 알린다.
      const fr = findReq(state, p[1]);
      return fr && fr.project.members.includes(uid) ? ok(reqDetail(state, fr, uid)) : err(404, '요구사항을 찾을 수 없습니다.');
    }
    if (m === 'POST' && p[0] === 'projects' && p.length === 3 && p[2] === 'requirements') return createReq(state, uid, p[1], req.body, now);
    if (p[0] === 'requirements' && p[1] && ((m === 'PATCH' && p.length === 2) || (m === 'POST' && p.length === 3 && ['cancel', 'restore'].includes(p[2])))) {
      const fr = findReq(state, p[1]);
      // 볼 수 없는 프로젝트의 요구사항은 없는 요구사항과 똑같이 응답한다.
      if (!fr || !fr.project.members.includes(uid)) return err(404, '요구사항을 찾을 수 없습니다.');
      if (state.users[uid].kind !== 'human') return err(403, AI_REQ);
      return m === 'PATCH' ? editReq(state, uid, fr, req.body, now) : p[2] === 'cancel' ? cancelReq(state, uid, fr, req.body, now) : restoreReq(state, uid, fr, req.body, now);
    }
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
      const res = writeTask(state, uid, task, m, p, req.body, now);
      if (res) return res;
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
        return ok({ saved: prev.saved, replayed: true, changed_since: savedSince(state, prev), task: t && canSee(state, t, uid) ? taskDetail(state, t, uid) : null });
      }
      if (prev.requirement_id) { // 결과만 보관하고, 요구사항은 지금 모습으로 다시 읽는다
        const fr = findReq(state, prev.requirement_id), vis = fr && fr.project.members.includes(uid);
        return ok(Object.assign({ saved: prev.saved, replayed: true, changed_since: savedSince(state, prev) }, vis ? reqDetail(state, fr, uid) : { requirement: null }));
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
      state.idem[key] = JSON.stringify(res.body.task ? { print, saved: res.body.saved || null, task_id: res.body.task.id, rev_after: res.body.task.rev }
        : res.body.saved && res.body.requirement ? { print, saved: res.body.saved, requirement_id: res.body.requirement.id, rev_after: res.body.requirement.rev } : { print, res });
    }
    return res;
  }

  return { seed, handle, STATUS, KINDS, STAGES, EDITABLE };
});
