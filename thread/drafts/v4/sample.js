/* 예시 데이터. core.js에는 아직 없는 항목을 "이렇게 보인다"를 보이려고 지어 넣은 값이다.
   검증 종류별 건수, 산출물, 이전→이후, 완료 후 후속 조치, 요구사항 변경, 취소한 요구사항.
   checks: need = 이 요구사항에 필요한 확인 건수, pass/fail = 구현자가 아닌 사람이 기록한 결과 건수. 필요 없는 종류는 적지 않는다. */
window.ThreadSample = {
  p1: {
    reqs: {
      r1: {
        before: '배포한 뒤에야 설정 오류를 발견했다',
        after: '배포 전에 자동 시험과 설정 검사가 오류를 걸러 낸다',
        checks: [
          { type: '기능', need: 6, pass: 6, fail: 0 },
          { type: '권한·보안', need: 2, pass: 2, fail: 0 }
        ],
        deliverables: ['배포 전 검사 항목 정의서', '자동 시험 실행 설정', '검사 결과 화면'],
        followup: { text: '운영 배포 후 문제 보고: 설정 검사가 인증서 만료를 잡지 못했다', owner: '이하람(시스템운영팀)', state: '조치 전' }
      },
      r2: {
        before: '새 버전을 모든 서버에 한꺼번에 내보냈다',
        after: '서버 10%에 먼저 내보내고 이상이 없을 때만 넓힌다',
        checks: [
          { type: '기능', need: 4, pass: 4, fail: 0 },
          { type: '화면', need: 2, pass: 2, fail: 0 }
        ],
        deliverables: ['단계별 내보내기 설정', '이상 판정 기준서']
      },
      r3: {
        before: '되돌리려면 운영팀에 요청하고 평균 40분을 기다렸다',
        after: '서비스 담당자가 되돌리기 버튼으로 직접 되돌린다',
        change: {
          from: '서비스 담당자가 기간 제한 없이 되돌린다',
          to: '서비스 담당자가 배포 후 24시간 안에만 되돌린다'
        },
        checks: [
          { type: '기능', need: 6, pass: 4, fail: 1 },
          { type: '화면', need: 3, pass: 3, fail: 0 },
          { type: '권한·보안', need: 2, pass: 0, fail: 0 }
        ],
        deliverables: ['되돌리기 버튼 화면', '되돌리기 안내문 v3']
      },
      r4: {
        before: '배포 금지 시간인지 배포를 눌러 본 뒤에야 알았다',
        after: '배포하기 전에 화면에서 배포 금지 시간을 안내한다',
        checks: [
          { type: '기능', need: 2, pass: 0, fail: 0 },
          { type: '화면', need: 3, pass: 0, fail: 0 }
        ],
        deliverables: []
      },
      r5: {
        before: '배포 결과를 담당자가 직접 찾아봐야 했다',
        after: '배포나 되돌리기가 끝나면 담당자에게 알림이 간다',
        checks: [{ type: '기능', need: 3, pass: 0, fail: 0 }],
        deliverables: []
      },
      r6: {
        before: '배포 실패율을 분기마다 수작업으로 집계했다',
        after: '서비스별 배포 실패율을 개편 전후로 화면에서 비교한다',
        checks: [
          { type: '화면', need: 2, pass: 0, fail: 0 },
          { type: '데이터 적재', need: 3, pass: 0, fail: 0 }
        ],
        deliverables: []
      },
      r7: {
        before: '새 배포 절차를 써 본 개발팀이 없다',
        after: '개발팀 2곳이 2주간 새 절차로 배포한다',
        checks: [],
        deliverables: ['시범 운영 점검표']
      }
    },
    cancelled: [
      { id: 'x1', milestone: 'm2', title: '배포 승인을 운영팀에 메신저로 요청한다', reason: '개발팀이 직접 배포하기로 방침이 바뀌어 승인 요청 절차가 필요 없어졌다' }
    ]
  },
  p0: {
    reqs: {
      r01: {
        before: '처리할 업무가 대화 안에만 남아 있었다',
        after: '홈에서 결정 대기 업무와 인계받은 업무를 나눠 본다',
        checks: [
          { type: '기능', need: 3, pass: 0, fail: 0 },
          { type: '화면', need: 4, pass: 0, fail: 0 }
        ],
        deliverables: ['홈 화면']
      },
      r06: {
        before: '저장을 다시 누르면 같은 기록이 두 건 남았다',
        after: '저장을 재시도해도 결과는 한 건만 남는다',
        checks: [
          { type: '기능', need: 4, pass: 0, fail: 0 },
          { type: '데이터 적재', need: 2, pass: 0, fail: 0 }
        ],
        deliverables: ['중복 저장 방지 규칙', '규칙 시험 결과']
      },
      r07: {
        before: '이름이 같은 다른 사람에게 업무가 보일 수 있었다',
        after: '열람 권한이 없는 사람에게는 업무·자료가 보이지 않는다',
        checks: [
          { type: '기능', need: 3, pass: 0, fail: 0 },
          { type: '권한·보안', need: 5, pass: 0, fail: 0 }
        ],
        deliverables: ['열람 권한 규칙']
      }
    },
    cancelled: []
  }
};
