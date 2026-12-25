# leaderboard/ — 리더보드 서버

1인 기록 모드(타임어택 3바퀴, 1분 30초 주행)의 기록을 받아 저장하고 순위표 화면을 보여준다.
게임 화면에는 순위표가 뜨지 않는다. 순위표는 이 서버 주소를 브라우저로 열어야 보인다.

| 파일 | 내용 |
|---|---|
| `app.py` | 서버. 파이썬 표준 라이브러리만 쓴다 (설치할 패키지 없음). 기록은 SQLite 파일 하나 |
| `board.html` | 순위표 화면. 5초마다 갱신 |
| `requirements.txt` | Azure App Service 같은 곳에 올릴 때만 필요 (gunicorn) |
| `leaderboard.conf` | vast.ai 서버의 supervisor 설정 (`/etc/supervisor/conf.d/`에 둔다) |

게임 쪽 코드는 `game/src/leaderboard.js`이고, 서버 주소는 `.env`의 `LEADERBOARD_URL`을 `game/run.py`가 넘겨 준다.
순위표는 같은 닉네임 중 가장 좋은 기록 하나만 보여 주고 등수도 그렇게 센다. DB에는 모든 기록이 남는다.
행사 중 기록을 이 컴퓨터에도 계속 저장하려면 `autosave/`를 쓴다.

## 로컬에서 테스트

```bash
python leaderboard/app.py        # http://localhost:8787 에 순위표, 기록은 leaderboard/scores.db
```

로컬 서버로 시험하려면 `.env`의 `LEADERBOARD_URL`을 잠시 `http://localhost:8787`로 바꾸고 `game/run.py`를 다시 켠다.

## 설정 (.env)

서버 주소, SSH 접속 정보, 저장 암호(REV)는 GitHub에 올리지 않는다. 저장소 루트의 `.env.example`을 `.env`로
복사해 값을 채운다(`.env`는 `.gitignore`에 들어 있다). `run.py`가 `.env`를 읽어 게임에 서버 주소와 REV를 넘기고,
서버의 `app.py`는 자기 폴더의 `.env`(또는 환경변수 `LEADERBOARD_REV`)에서 REV를 읽는다. 둘이 같아야 저장된다.

## vast.ai 에 올리기

아래 명령의 `$HOST`, `$SSH_PORT`는 `.env`의 `LEADERBOARD_SSH_HOST`, `LEADERBOARD_SSH_PORT`다.
키는 `~/.ssh/vastai.pem` (개인키는 커밋하지 않는다).

```bash
set -a; . ./.env; set +a; HOST=$LEADERBOARD_SSH_HOST; SSH_PORT=$LEADERBOARD_SSH_PORT
```

- 서버는 컨테이너 안 `/root/leaderboard/`에 있고 내부 포트 10100으로 뜬다.
  vast.ai가 이미 열어 둔 포트 중 하나라 `-p` 옵션 없이 외부 포트로 바로 닿는다. 그 주소가 `.env`의 `LEADERBOARD_URL`이다.
  (외부 포트는 `env | grep VAST_TCP_PORT_10100` 으로 확인)
- supervisor 서비스(`/etc/supervisor/conf.d/leaderboard.conf`)로 등록돼 있어서, 죽거나 인스턴스를 stop/start 해도 다시 뜬다.
- 순위표: `LEADERBOARD_URL` 주소를 브라우저로 연다.

```bash
# 접속
ssh -i ~/.ssh/vastai.pem -p $SSH_PORT root@$HOST
# 파일 갱신 후 재시작 (서버의 .env 에는 LEADERBOARD_REV 한 줄만 있으면 된다)
scp -i ~/.ssh/vastai.pem -P $SSH_PORT leaderboard/app.py leaderboard/board.html root@$HOST:/root/leaderboard/
ssh -i ~/.ssh/vastai.pem -p $SSH_PORT root@$HOST supervisorctl restart leaderboard
# 로그
ssh -i ~/.ssh/vastai.pem -p $SSH_PORT root@$HOST tail -f /root/leaderboard/lb.log
```

본명까지 같이 보려면(순위표에는 닉네임만 나온다) 접속해서:

```bash
python3 -c "import sqlite3; [print(*r) for r in sqlite3.connect('/root/leaderboard/scores.db').execute('select mode, value, name, real_name from scores order by mode, value')]"
```

새 인스턴스로 옮기면 IP와 포트가 바뀐다. `.env`의 값을 고치고, 새 서버 `/root/leaderboard/.env`에 REV를 넣는다.

**인스턴스를 destroy 하면 기록도 같이 사라진다** (이 인스턴스는 볼륨이 없다). 지우기 전에 DB를 받아 둔다.

```bash
scp -i ~/.ssh/vastai.pem -P $SSH_PORT root@$HOST:/root/leaderboard/scores.db ./scores-backup.db
```

## API

- `GET /api/board?track=<맵 id>`: 그 맵의 타임어택/1분 30초 주행 상위 10개. `track`을 빼면 가장 최근 기록의 맵
- `POST /api/scores` `{mode: "time"|"dist", track, trackName, name, realName, value}` → `{rank, total}`
  - `name`은 순위표에 나오는 닉네임, `realName`은 본명이다. 본명은 DB(`real_name`)에만 저장하고 어떤 응답에도 넣지 않는다
  - `time`은 완주 시간(초, 작을수록 위), `dist`는 중심선 기준 거리(m, 클수록 위)
