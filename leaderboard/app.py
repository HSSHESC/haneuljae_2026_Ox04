"""
한어울 그랑프리 리더보드 서버 — 표준 라이브러리만 쓴다 (설치할 패키지 없음).

    python app.py              # 로컬 테스트: http://localhost:8787
    gunicorn app:app           # Azure App Service 시작 명령 (README.md 참고)

  GET  /                       리더보드 화면 (board.html)
  GET  /api/board?track=ID     한 맵의 타임어택 / 1분 30초 주행 상위 기록. track 을 빼면 가장 최근 기록의 맵
  POST /api/scores             기록 저장 {mode, track, trackName, name, realName, value} → {rank, total}

기록 DB 위치는 환경변수 LEADERBOARD_DB (기본: 이 폴더의 scores.db).
저장 암호 REV 는 환경변수 LEADERBOARD_REV 또는 이 폴더(없으면 저장소 루트)의 .env 에서 읽는다.
"""

import json
import os
import sqlite3
import threading
import time
from contextlib import closing
from socketserver import ThreadingMixIn
from wsgiref.simple_server import WSGIRequestHandler, WSGIServer, make_server

HERE = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.environ.get("LEADERBOARD_DB") or os.path.join(HERE, "scores.db")
BOARD_HTML = os.path.join(HERE, "board.html")

def load_env(path):
    """KEY=VALUE 줄로 된 .env 파일을 읽는다(# 주석, 빈 줄 무시). 파일이 없으면 빈 dict."""
    env = {}
    try:
        with open(path, encoding="utf-8-sig") as f:
            for line in f:
                line = line.strip()
                if line and not line.startswith("#") and "=" in line:
                    k, v = line.split("=", 1)
                    env[k.strip()] = v.strip().strip('"').strip("'")
    except OSError:
        pass
    return env


# 게임이 runtime.json 으로 보내는 leaderboardRev 와 같아야 저장한다. GitHub에 올리지 않으려고 .env 에 둔다.
REV = (os.environ.get("LEADERBOARD_REV") or load_env(os.path.join(HERE, ".env")).get("LEADERBOARD_REV")
       or load_env(os.path.join(HERE, "..", ".env")).get("LEADERBOARD_REV"))
TOP_N = 10
NAME_MAX = 12
# mode → (값의 허용 범위, 정렬 방향). time 은 3바퀴 완주 시간(초, 작을수록 좋다),
# dist 는 1분 30초 동안 중심선을 따라 간 거리(m, 클수록 좋다).
MODES = {
    "time": ((10.0, 3600.0), "ASC"),
    "dist": ((0.0, 20000.0), "DESC"),
}

_lock = threading.Lock()


def _db():
    os.makedirs(os.path.dirname(DB_PATH) or ".", exist_ok=True)
    con = sqlite3.connect(DB_PATH, timeout=10)
    con.execute(
        "CREATE TABLE IF NOT EXISTS scores ("
        " id INTEGER PRIMARY KEY AUTOINCREMENT,"
        " mode TEXT NOT NULL, track TEXT NOT NULL, track_name TEXT NOT NULL,"
        " name TEXT NOT NULL, value REAL NOT NULL, created REAL NOT NULL,"
        " real_name TEXT NOT NULL DEFAULT '')"
    )
    if "real_name" not in [r[1] for r in con.execute("PRAGMA table_info(scores)")]:   # 예전 DB
        con.execute("ALTER TABLE scores ADD COLUMN real_name TEXT NOT NULL DEFAULT ''")
    return con


# 기록은 모두 저장하지만, 순위표와 등수는 같은 닉네임 중 가장 좋은 기록 하나만 센다.
def _agg(order):
    return "MIN" if order == "ASC" else "MAX"


def _top(con, mode, track):
    order = MODES[mode][1]
    rows = con.execute(
        f"SELECT name, {_agg(order)}(value) AS best, created FROM scores WHERE mode=? AND track=?"
        f" GROUP BY name ORDER BY best {order}, created ASC LIMIT ?",
        (mode, track, TOP_N),
    ).fetchall()
    return [{"rank": i + 1, "name": r[0], "value": r[1], "created": r[2]} for i, r in enumerate(rows)]


def board(track):
    with _lock, closing(_db()) as con, con:
        if not track:
            row = con.execute("SELECT track FROM scores ORDER BY created DESC LIMIT 1").fetchone()
            track = row[0] if row else ""
        row = con.execute(
            "SELECT track_name FROM scores WHERE track=? ORDER BY created DESC LIMIT 1", (track,)
        ).fetchone()
        return {
            "track": track,
            "trackName": row[0] if row else "",
            "time": _top(con, "time", track) if track else [],
            "dist": _top(con, "dist", track) if track else [],
        }


def add_score(data):
    if data.get("rev") != REV:
        raise ValueError("rev")
    mode = data.get("mode")
    if mode not in MODES:
        raise ValueError("mode")
    track = str(data.get("track") or "").strip()[:64]
    track_name = str(data.get("trackName") or track).strip()[:64]
    name = " ".join(str(data.get("name") or "").split())[:NAME_MAX]   # 순위표에 나오는 닉네임
    # 본명은 DB에만 둔다. 어떤 API 응답에도 넣지 않는다.
    real_name = " ".join(str(data.get("realName") or "").split())[:NAME_MAX]
    value = data.get("value")
    (lo, hi), order = MODES[mode]
    if not track or not name or not isinstance(value, (int, float)) or not (lo <= value <= hi):
        raise ValueError("field")
    value = round(float(value), 3 if mode == "time" else 1)
    with _lock, closing(_db()) as con, con:
        # 저장은 됐는데 응답만 끊겨 게임이 다시 보낸 기록은 두 번 넣지 않는다.
        if not con.execute(
            "SELECT 1 FROM scores WHERE mode=? AND track=? AND name=? AND real_name=? AND value=?",
            (mode, track, name, real_name, value),
        ).fetchone():
            con.execute(
                "INSERT INTO scores (mode, track, track_name, name, value, created, real_name) VALUES (?,?,?,?,?,?,?)",
                (mode, track, track_name, name, value, time.time(), real_name),
            )
        better = "<" if order == "ASC" else ">"
        rank = con.execute(
            f"SELECT COUNT(*) FROM (SELECT name FROM scores WHERE mode=? AND track=? AND name<>?"
            f" GROUP BY name HAVING {_agg(order)}(value) {better} ?)",
            (mode, track, name, value),
        ).fetchone()[0] + 1
        total = con.execute(
            "SELECT COUNT(DISTINCT name) FROM scores WHERE mode=? AND track=?", (mode, track)
        ).fetchone()[0]
    return {"rank": rank, "total": total}


# 게임은 http://localhost:8000 에서 돌고 이 서버는 다른 주소라 CORS 허용이 필요하다.
CORS = [
    ("Access-Control-Allow-Origin", "*"),
    ("Access-Control-Allow-Methods", "GET, POST, OPTIONS"),
    ("Access-Control-Allow-Headers", "Content-Type"),
]


def app(environ, start_response):
    method = environ.get("REQUEST_METHOD", "GET")
    path = environ.get("PATH_INFO", "/")

    def send(status, body, ctype="application/json; charset=utf-8"):
        if not isinstance(body, bytes):
            body = json.dumps(body, ensure_ascii=False).encode("utf-8")
        start_response(status, [("Content-Type", ctype), ("Content-Length", str(len(body))),
                                ("Cache-Control", "no-store")] + CORS)
        return [body]

    if method == "OPTIONS":
        return send("204 No Content", b"")

    if path in ("/", "/board.html") and method == "GET":
        with open(BOARD_HTML, "rb") as f:
            return send("200 OK", f.read(), "text/html; charset=utf-8")

    if path == "/api/board" and method == "GET":
        from urllib.parse import parse_qs
        q = parse_qs(environ.get("QUERY_STRING", ""))
        return send("200 OK", board((q.get("track") or [""])[0]))

    if path == "/api/scores" and method == "POST":
        try:
            size = int(environ.get("CONTENT_LENGTH") or 0)
            data = json.loads(environ["wsgi.input"].read(min(size, 4096)) or b"{}")
            return send("200 OK", add_score(data))
        except (ValueError, TypeError, AttributeError):
            return send("400 Bad Request", {"error": "잘못된 기록"})

    return send("404 Not Found", {"error": "not found"})


# 아무것도 보내지 않는 연결 하나가 서버 전체를 막지 않도록 연결마다 스레드를 쓰고 10초 뒤 끊는다.
class Server(ThreadingMixIn, WSGIServer):
    daemon_threads = True
    request_queue_size = 128   # 동시에 몰린 연결이 거절되지 않게 대기열을 늘린다 (기본 5)


class Handler(WSGIRequestHandler):
    timeout = 10


if __name__ == "__main__":
    if not REV:
        raise SystemExit("LEADERBOARD_REV 가 없다. .env 에 LEADERBOARD_REV=... 를 넣는다(.env.example 참고).")
    port = int(os.environ.get("PORT", "8787"))
    print(f"리더보드 서버: http://localhost:{port}  (DB: {DB_PATH})  종료는 Ctrl+C")
    with make_server("", port, app, Server, Handler) as httpd:
        httpd.serve_forever()
