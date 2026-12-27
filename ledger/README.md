# 원장

AI에게 한 말이 제대로 됐는지, 지금도 맞는지를 보여 준다. 하신 말, 요구, 결과물, 확인 기록, 결정을 잇고 상태는 저장하지 않고 계산한다. 결과는 휴대폰용 한 페이지와 다섯 문장 이하의 짧은 보고다.

## 실행

Node 22 이상이면 된다. 설치할 것은 없다.

```
node ledger/cli.js read     # 대화 기록에서 새 말을 더한다. 갈래는 비워 둔다
node ledger/cli.js check    # 원장의 앞뒤가 맞는지 보고 수를 센다
node ledger/cli.js build    # ledger-data/out/ 에 페이지와 짧은 보고를 만든다
node ledger/cli.js build --until 2026-01-31 --out ledger-data/out/past   # 그날까지의 기록으로
node --test ledger/test/compute.test.js
```

대화 기록은 저장소 폴더 이름으로 찾는다. 다른 곳에 있으면 `TRANSCRIPT`에 위치를 준다.

## 파일

| 코드 | 하는 일 |
| --- | --- |
| `transcript.js` | 대화 기록의 형식을 아는 유일한 곳 |
| `store.js` | 원장 파일과 git을 읽는다 |
| `compute.js` | 상태 계산. 순수 함수 |
| `check.js` | 원장 검사 |
| `view.js`, `page.js` | 계산 결과를 문장과 페이지로 옮긴다 |

`ledger-data/`에는 한 줄에 하나씩 적는다.

| 자료 | 주요 항목 |
| --- | --- |
| `messages.jsonl` | `line`, `at`, `kind`(요구, 변경, 결정, 질문, 진행 신호, 참고 자료), `outcome` |
| `requirements.jsonl` | `id`, `versions`(문장, 확인 조건, 출처 줄), `cancelled`, `previous`, `continues`, `reports`, `notes` |
| `results.jsonl` | `commit` 또는 `at`, `name`, `kind`(변경, 문서), `reqs` |
| `checks.jsonl` | `who`, `aspect`, `commit`, `verdict`, `covers`(요구와 판), `source` |
| `decisions.jsonl` | `question`, `options`, `blocks`, `if_none`, `answer`, `previous` |

뜻이 바뀌면 `versions`에 새 판을 더한다. 문구만 고치면 그 판의 `wording`에 더한다. 확인 실패는 지우지 않고 새 확인을 더한다.

## 계산에서 정한 것

- 기능 확인과 화면 확인은 따로 본다. 한쪽의 통과가 다른 쪽의 실패를 덮지 않는다.
- 결과물만 바뀌면 "확인됨, 이후 변경 있음"이다. 요구의 뜻이 바뀐 경우만 "재확인 필요"다.
- 3시간 넘게 말이 없으면 다음 방문으로 본다. "지난번"은 그 전 방문의 마지막 말이다.

## 만들지 않은 것

서버, 데이터베이스, 입력 양식, 로그인, AI 실행 관리, 비용 화면, 완료율. 새 AI에게 줄 인계 출력, 작업이 끊겼을 때의 표시, 확인이 밀렸을 때의 안내도 아직 없다. 말의 갈래와 요구 문장은 자동으로 정하지 않는다. AI가 읽고 적는다.

## 개인정보

이 저장소는 공개다. 대화에서 나온 것은 모두 `ledger-data/`에만 두고 저장소에 올리지 않는다. 원문은 그곳에도 옮기지 않고 줄 번호와 시각만 적는다. `ledger-data/`가 버전 관리에서 빠져 있지 않으면 명령이 멈춘다. 새로 받은 저장소에서는 `.git/info/exclude`에 `ledger-data/`를 먼저 넣는다.
