# 한어울 그랑프리

웹캠 손동작(또는 게임패드·키보드)으로 즐기는 2인 대전 3D 카트 레이싱. 브라우저에서 바로 돌아간다 —
빌드 도구도, 설치도 필요 없다. 2026 한어울제에서 운영했다.

## 폴더 구성

| 폴더 | 내용 | GitHub |
|---|---|---|
| `game/` | 게임 본체. 배포할 PC에는 이 폴더만 복사하면 된다 | 올림 |
| `leaderboard/` | 리더보드 서버와 순위표 화면 (`leaderboard/README.md`) | 올림 |
| `autosave/` | 행사 중 리더보드 기록을 이 컴퓨터에 계속 저장하는 도구 (`autosave/README.md`) | 올림 |
| `results/` | 연도별 행사 결과. 본명이 들어 있어 이 컴퓨터에만 둔다 | `.gitignore` |
| `docs/`, `design/` | 개발 문서, UI 시안, 홍보 이미지 | 올림 |

서버 주소·저장 암호·SSH 접속 정보는 저장소 루트의 `.env`에 둔다(`.env.example` 참고, `.gitignore`에 들어 있다).

## 실행

### 처음 설치하는 경우 (파이썬만 있으면 된다)

`game/설치.bat` 파일 하나만 빈 폴더에 넣고 더블클릭한다. 게임 다운로드, 필요한 프로그램 설치(게임 폴더 안의
`.venv`에만 설치된다), 손 인식 모델까지 차례로 처리하고 게임을 켠다. 드라이버는 필요 없다.
그다음부터는 같은 폴더에 생긴 `게임 실행.bat`을 더블클릭하면 된다.

### 직접 실행

```bash
cd game
python run.py
```

웹서버를 띄우고 브라우저를 열어 준다. 손동작 조작을 쓸 때는 그것까지 함께 띄운다.
종료는 그 창에서 Ctrl+C. 윈도우라면 `game/실행.bat` 을 더블클릭해도 된다.

three.js는 `game/vendor/three/`에 들어 있어 인터넷 없이도 실행된다. 리더보드에 기록을 올릴 때만 인터넷이 필요하다.

### 배포판 만들기 (USB로 복사해 설치 없이 실행)

1. `game/` 폴더를 통째로 복사한다.
2. 손 인식 모델 `handsteer/hand_landmarker.task`가 들어 있는지 확인한다(없으면 `설치.bat`이 받는 주소에서 받는다).
3. 그 폴더에 `.env`를 만들어 `LEADERBOARD_URL`, `LEADERBOARD_REV` 두 줄만 넣는다(SSH 정보는 넣지 않는다).
4. 설치 없이 실행하려면 Python 3.12 embeddable 판을 `python/` 폴더에 풀고, `.venv`의 `Lib/site-packages`
   (mediapipe, opencv 등)를 `python/Lib/site-packages`로 복사한다. `python312._pth`에 `Lib\site-packages`와
   `import site`를 넣는다. `실행.bat`은 `python/python.exe`가 있으면 그것을 먼저 쓴다.

### 조작 방식 전환

`game/run.py` 위쪽 한 줄로 바뀐다.

```python
HAND_STEERING = True    # 손동작 (배포용) — 게임 화면 모서리에 손 영상이 뜬다
HAND_STEERING = False   # 키보드 (테스트용) — P1: WASD / P2: 방향키, 카메라 칸 없음

DEBUG_WINDOW = True     # 인식 디버그 창(OpenCV)을 띄운다. 임계값을 숫자키로 조절할 수 있다
DEBUG_WINDOW = False    # 안 띄운다 — 배포할 때는 이쪽
```

`HAND_STEERING = True` 인데 카메라·패키지·모델이 준비되지 않았으면 이유를 알려주고
키보드로 넘어간다. 게임을 못 켜는 일은 없다.

서버만 따로 띄우고 싶으면 예전처럼 해도 된다.

```bash
python -m http.server 8000      # 또는: npx serve
```

## 조작

Xbox 컨트롤러를 연결하고 아무 버튼이나 누르면 인식된다. 패드가 없는 플레이어는 키보드로 넘어간다.

| | 게임패드 | P1 키보드 | P2 키보드 |
|---|---|---|---|
| 가속 / 브레이크 | RT / LT | W / S | ↑ / ↓ |
| 조향 | 왼쪽 스틱 | A · D | ← · → |
| 드리프트 | A 또는 RB | Space | 0 (메인) |
| 아이템 | X 또는 LB | 왼쪽 Shift | 오른쪽 Shift |
| 시작 / 일시정지 | Menu(Start) | Enter / Esc | |

## 특징

**동적 분할화면** — 두 카트가 코스 중심선을 따라 39m 안쪽으로 붙으면 한 화면으로 합쳐지고, 51m 넘게
벌어지면 세로로 갈라진다. 히스테리시스를 둬서 경계에서 떨리지 않는다. 설정에서 자동/항상 분할/항상 한 화면 중
고를 수 있다.

**드리프트 미니터보** — 드리프트를 물고 버틴 시간에 따라 3단계로 차지되고, 놓으면 그만큼 부스트가
터진다.

**아이템 4종** — 버섯(가속)·등껍질(전방 발사)·바나나(후방 설치)·스타(무적). 뒤처진 쪽에 좋은
아이템이 나올 확률이 높다.

**부스터 패드** — 코스 곳곳의 발광 셰브론을 밟으면 부스트. 코너 탈출부에 깔려 있다.

**견인(러버밴딩)** — 선두와 30m 이상 벌어지면 최고속과 가속에 배율이 붙는다(130m에서 최대 1.25배).
접전 구간에서는 개입하지 않는다.

**맵 테마별 코스** — 각 맵이 형상·도로폭·색·안개·장식을 따로 갖는다. 타이틀 화면에서 ◀▶로 고른다.

## 구조

에셋 로딩은 전부 폴백을 갖는다. GLB/PNG/OGG 중 무엇이 실패해도 `null`로 흡수되고 절차 생성 메시와
WebAudio 합성음으로 되돌아가므로, 에셋 없이도 게임은 돌아간다.

```
game/
  설치.bat          처음 설치용 (게임 다운로드 + 파이썬 패키지 + 모델)
  실행.bat          설치 후 실행용 (python/ → .venv → PC 파이썬 순서로 run.py 를 띄운다)
  run.py            웹서버 + 손 인식 프로세스 실행기
  index.html        importmap + 부팅
  src/              게임 코드 (모듈별 설명은 src/README.md)
  handsteer/        웹캠 손 인식 → 게임으로 입력 전송 (handsteer/README.md)
  assets/           에셋 (assets/README.md, CREDITS.md)
  vendor/three/     three.js r170 (MIT, LICENSE 포함)
leaderboard/        리더보드 서버 + 순위표 화면 (leaderboard/README.md)
autosave/           리더보드 기록 자동저장 (autosave/README.md)
results/            연도별 행사 결과 (GitHub에 올리지 않음)
design/             UI 시안 소스 (.dc.html) — 게임 실행에는 쓰이지 않는다
docs/               개발 문서 — 모듈 간 계약, 에셋 배치 근거, 작업 큐, 홍보 이미지
```

모듈 간 계약은 `docs/CONTRACTS.md`, 에셋 배치 근거는 `docs/ASSETS-PLAN.md`에 적어 두었다.

## 라이선스

이 저장소의 코드는 **Apache License 2.0** (`LICENSE`). 함께 쓰는 외부 구성 요소는 각자의 라이선스를 따르며,
자세한 내용은 `CREDITS.md`에 있다.

| 구성 요소 | 라이선스 | 저장소에 포함 |
|---|---|---|
| Kenney 에셋 (`game/assets/`) | CC0 | 포함 |
| 직접 제작한 카트·음악·효과음 | 이 저장소의 라이선스 | 포함 |
| three.js r170 (`game/vendor/three/`) | MIT. 저작권 고지와 허가 문구를 `game/vendor/three/LICENSE`로 함께 둔다 | 포함 |
| MediaPipe 손 인식 모델 (`hand_landmarker.task`) | Apache 2.0 (Google) | 미포함, 설치 때 받음 |
| 파이썬 패키지 (mediapipe, opencv, numpy 등) | 각 패키지의 라이선스 | 미포함, 설치 때 받음 |
