"""
리더보드 서버의 기록을 이 컴퓨터에도 계속 저장한다 (서버가 죽어도 기록이 남게).
"자동저장 켜기.bat" 으로 켠다. 서버 접속 정보는 저장소 루트(또는 이 폴더)의 .env 에서 읽는다.

저장 위치는 results/<올해>/자동저장/ 이다. results/ 는 .gitignore 에 있어 GitHub에 올라가지 않는다.
  scores.db   원본과 같은 형식. 서버에서 지워진 기록도 여기서는 지우지 않는다
  기록.csv    엑셀로 여는 용도 (본명 포함)
"""

import csv
import json
import os
import sqlite3
import subprocess
import time

HERE = os.path.dirname(os.path.abspath(__file__))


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


ENV = {**load_env(os.path.join(HERE, "..", ".env")), **load_env(os.path.join(HERE, ".env"))}
HOST, PORT = "root@" + ENV.get("LEADERBOARD_SSH_HOST", ""), ENV.get("LEADERBOARD_SSH_PORT", "")
KEY = os.path.expanduser("~/.ssh/vastai.pem")
OUT_DIR = os.path.normpath(os.path.join(HERE, "..", "results", time.strftime("%Y"), "자동저장"))
RETRY_SEC = 10
COLS = "mode, track, track_name, name, value, created, real_name"

# 서버에서 도는 쪽: 접속하면 모든 기록을, 그 뒤로는 새 기록을 2초마다 한 줄씩 보낸다.
REMOTE = f"""
import json, sqlite3, time
last = 0
while True:
    con = sqlite3.connect("/root/leaderboard/scores.db", timeout=10)
    for r in con.execute("SELECT id, {COLS} FROM scores WHERE id > ? ORDER BY id", (last,)):
        last = r[0]
        print(json.dumps(r[1:]), flush=True)
    con.close()
    print(flush=True)   # 빈 줄 = 살아 있음. 접속이 끊겼으면 여기서 죽는다
    time.sleep(2)
"""


def open_db():
    con = sqlite3.connect(os.path.join(OUT_DIR, "scores.db"), timeout=10)
    con.execute(
        "CREATE TABLE IF NOT EXISTS scores (id INTEGER PRIMARY KEY AUTOINCREMENT,"
        " mode TEXT NOT NULL, track TEXT NOT NULL, track_name TEXT NOT NULL, name TEXT NOT NULL,"
        " value REAL NOT NULL, created REAL NOT NULL, real_name TEXT NOT NULL DEFAULT '')"
    )
    return con


def save(con, row):
    """새 기록이면 넣고 True. 다시 접속할 때 전부 다시 받으므로 이미 있는 것은 건너뛴다."""
    mode, track, _, name, value, created, _ = row
    with con:
        return con.execute(
            f"INSERT INTO scores ({COLS}) SELECT ?,?,?,?,?,?,? WHERE NOT EXISTS ("
            " SELECT 1 FROM scores WHERE mode=? AND track=? AND name=? AND value=? AND created=?)",
            (*row, mode, track, name, value, created),
        ).rowcount > 0


def cell(text):
    """엑셀이 '='로 시작하는 이름을 수식으로 실행하지 않게 한다."""
    return "'" + text if text[:1] in ("=", "+", "-", "@") else text


def write_csv(con):
    rows = con.execute(
        "SELECT mode, track_name, name, real_name, value, created FROM scores"
        " ORDER BY track_name, mode, CASE mode WHEN 'time' THEN value ELSE -value END"
    )
    path = os.path.join(OUT_DIR, "기록.csv")
    with open(path + ".tmp", "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(["종목", "맵", "닉네임", "이름", "기록", "올린 시각"])
        for mode, track, name, real, value, created in rows:
            w.writerow([{"time": "타임어택(초)", "dist": "1분 30초 주행(m)"}[mode], cell(track), cell(name), cell(real), value,
                        time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(created))])
    os.replace(path + ".tmp", path)


def run():
    if HOST == "root@" or not PORT:
        raise SystemExit(".env 에 LEADERBOARD_SSH_HOST, LEADERBOARD_SSH_PORT 가 없다(.env.example 참고).")
    os.makedirs(OUT_DIR, exist_ok=True)
    con = open_db()
    dirty = True          # CSV를 다시 써야 하는가
    connected = False
    while True:
        proc = subprocess.Popen(
            ["ssh", "-i", KEY, "-p", PORT, "-o", "BatchMode=yes", "-o", "ConnectTimeout=10",
             "-o", "ServerAliveInterval=10", "-o", "ServerAliveCountMax=3", HOST, "python3 -u -"],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, encoding="utf-8",
        )
        try:
            proc.stdin.write(REMOTE)
            proc.stdin.close()
        except OSError:
            pass          # 접속 실패. 아래에서 바로 끝난다
        for line in proc.stdout:
            if line.strip():
                row = json.loads(line)
                if save(con, row):
                    dirty = True
                    print(f"[기록] 새 기록 저장: {row[2]} / {row[3]} / {row[4]}", flush=True)
                continue
            if not connected:
                connected = True
                print(f"[기록] 서버와 연동됨. 저장 위치: {OUT_DIR}", flush=True)
            if dirty:
                try:
                    write_csv(con)
                    dirty = False
                except PermissionError:
                    pass  # 엑셀로 열어 둔 동안은 못 쓴다. 2초 뒤 다시 해 본다
        proc.wait()
        print(f"[기록] 서버 연결 끊김. {RETRY_SEC}초마다 다시 연결한다.", flush=True)
        connected = False
        time.sleep(RETRY_SEC)


if __name__ == "__main__":
    run()
