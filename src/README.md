# src/ — 게임 코드

빌드 없이 브라우저가 바로 읽는 ES module들이다. 진입점은 루트의 `index.html`이고,
importmap이 `three`를 CDN(three.js r170)으로 연결한다.

| 파일 | 역할 |
|---|---|
| `main.js` | 상태 머신(타이틀→카운트다운→레이스→결과), 모듈 조립, 순위, 견인, 부스터 판정 |
| `tracks.js` | 맵 데이터 (순수 데이터: 제어점 · 테마 · 부스터 패드 · 지름길 · 오버패스) |
| `track.js` | 스플라인에서 트랙 지오메트리 생성 (도로 · 연석 · 벽 · 프롭 · 장식), `sample()` 위치 판정 |
| `kart.js` | 아케이드 물리, 코너 차지, 랩 판정, 벽 슬라이드 충돌 |
| `boostTrail.js` | 부스트 중 배기구의 이동 경로를 따라 사라지는 잔광 |
| `view.js` | 체이스캠 2개 + 동적 분할화면 |
| `items.js` | 아이템 박스 · 발사체 · 설치물 |
| `input.js` | Gamepad API 폴링 + 키보드 폴백 + 리매핑 + 메뉴 입력 |
| `hud.js` | DOM 오버레이 HUD · 타이틀 · 결과 패널 |
| `audio.js` | 배경음악 스트리밍, 주행음·효과음 믹싱, WebAudio 합성 폴백 |
| `assets.js` | GLB/텍스처/오디오/폰트 로딩과 전처리 |
| `settings.js` | 설정 모달 (localStorage 저장) |
| `leaderboard.js` | 1인 기록 모드 종료 후 이름 입력창 + 리더보드 서버 전송 (서버 주소는 `.env`의 `LEADERBOARD_URL`) |
| `camview.js` | 게임 화면 모서리의 손 인식 영상 (handsteer가 켜져 있을 때만) |

## 규칙

- 모듈끼리 서로 import하지 않는다(three, 데이터 모듈 `assets.js`/`tracks.js` 제외). 조립은 전부 `main.js`가 한다.
- 좌표계는 Y-up, 전방 -Z, 단위는 미터와 초.
- 각 모듈의 공개 API와 수치 근거는 `docs/CONTRACTS.md`에 있다. 고치기 전에 해당 절을 먼저 읽는다.
