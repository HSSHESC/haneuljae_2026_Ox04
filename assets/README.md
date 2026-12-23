# assets/ — 게임 에셋

기본 에셋은 Kenney의 CC0 에셋이다. 팩별 출처는 루트의 `CREDITS.md`, 배치 근거는 `docs/ASSETS-PLAN.md`에 있다.
로딩과 전처리(스케일, 방향 보정, 틴트)는 `src/assets.js`가 담당한다.

| 폴더 | 내용 |
|---|---|
| `karts/Frost.glb` | 공용 포뮬러 카트와 내장 도색 아틀라스 (512×1024, 빨강 P1·파랑 P2) |
| `karts/kart-*.glb` | 이전 Kenney 카트 2종 (보관용) |
| `props/` | 도로변 프롭 (가로등 · 표지판 · 신호등 · 콘 · 바리케이드) |
| `props-space/` | 우주 테마 맵 프롭 |
| `props-castle/` | 성 테마 맵 프롭 |
| `items/` | 아이템 박스, 물풍선 |
| `textures/` | 노면 · 지면 · 벽 텍스처 |
| `textures/wall-winter.svg` | 직접 제작한 눈꽃 리본 벽면 패턴 (1024×64) |
| `audio/sfx/`, `audio/engine/` | 기존 효과음과 엔진 루프. 게임은 피격음 hit만 사용 |
| `audio/preview/index.html`, `tracks.js` | 검토용 사운드 체크 화면과 음원 목록. Chrome에서 index.html을 열어 재생·메모 |
| `audio/preview/music/`, `drive/`, `items/`, `events/` | 직접 제작한 배경음악 4곡과 효과음 29개 (OGG Vorbis, 게임에서 직접 사용. grid는 출발 신호 합본으로 검토 전용) |
| `audio/preview/v1/` | 1차 첨삭 전 비교용 음원 9개 (출발 카운트다운 포함) |
| `audio/preview/v2/` | 2차 첨삭 전 비교용 음원 7개 (25~29번, 31~32번) |
| `audio/preview/v3/` | 3차 첨삭 전 비교용 음원 5개 (26~29번, 31번) |
| `audio/preview/v4/` | 4차 첨삭 전 비교용 음원 3개 (26·27·29번) |
| `audio/preview/v5/` | 5차 첨삭 전 비교용 음원 4개 (25·26·27·29번) |
| `audio/preview/v6/` | 6차 첨삭 전 비교용 음원 2개 (26·27번) |
| `audio/preview/v7/` | 7차 첨삭 전 비교용 음원 2개 (26·27번) |
| `audio/preview/v8/` | 8차 첨삭 전 비교용 음원 2개 (26·27번) |
| `audio/preview/v9/` | 9차 첨삭 전 비교용 음원 2개 (25·27번) |
| `audio/preview/source/compose.py` | 검토용 음원과 목록 재생성 스크립트 (NumPy, SciPy, imageio-ffmpeg) |
| `ui/` | 폰트, 결과 화면 메달 |

## 주의

- GLB가 텍스처를 상대경로 `Textures/…png`로 참조한다. `.glb`와 옆의 `Textures/` 폴더는 같이 옮겨야 한다.
- 파일 이름은 `src/assets.js`가 그대로 찾는다. 이름을 바꾸거나 교체할 때는 `assets.js`의 경로도 같이 바꾼다.
- 어떤 파일이 없거나 로드에 실패해도 게임은 돌아간다. 절차 생성 메시와 합성음으로 대체된다.
