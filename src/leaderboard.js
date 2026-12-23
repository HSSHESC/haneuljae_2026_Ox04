// src/leaderboard.js — 1인 기록 모드가 끝났을 때 이름과 닉네임을 받아 리더보드 서버로 보낸다.
// 서버와 리더보드 화면은 leaderboard/ 폴더 (leaderboard/README.md). 게임 화면에는 순위표를 띄우지 않는다.
// 다른 게임 모듈을 import하지 않는다. 이름 입력창 DOM과 스타일도 여기서 자체 해결한다.

// 리더보드 서버 주소와 저장 암호(REV)는 GitHub에 올리지 않는다. 저장소 루트의 .env 를 run.py 가 읽어
// runtime.json 의 leaderboardUrl / leaderboardRev 로 넘겨 준다 (.env.example, leaderboard/README.md).
let configPromise = null;
function loadConfig() {
  if (!configPromise) {
    configPromise = fetch(`runtime.json?t=${Date.now()}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : {}))
      .catch((e) => { configPromise = null; throw e; });
  }
  return configPromise;
}

const NAME_MAX = 12;
const DEFAULT_NICK = 'AAA';               // 닉네임을 비워 두면 이걸로 올린다
const PENDING_KEY = 'kart-lb-pending';   // 전송에 실패한 기록. 다음 전송 때 같이 다시 보낸다.
const STATUS_HOLD_MS = 2500;             // 저장 결과 문구를 보여주는 시간
const RETRIES = 2;                       // 실패하면 이만큼 더 보낸다
const TIMEOUT_MS = 4000;                 // 한 번 보낼 때 기다리는 시간

async function post(rec) {
  const { leaderboardUrl, leaderboardRev } = await loadConfig();
  if (!leaderboardUrl) throw new Error('.env 에 LEADERBOARD_URL 이 없다');
  const res = await fetch(`${leaderboardUrl}/api/scores`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...rec, rev: leaderboardRev }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function postWithRetry(rec) {
  for (let i = 0; ; i++) {
    try { return await post(rec); } catch (e) { if (i >= RETRIES) throw e; }
    await new Promise((r) => setTimeout(r, 500 * (i + 1)));
  }
}

function loadPending() {
  try { return JSON.parse(localStorage.getItem(PENDING_KEY) || '[]'); } catch (e) { return []; }
}

function savePending(list) {
  try { localStorage.setItem(PENDING_KEY, JSON.stringify(list)); } catch (e) { /* 무시 */ }
}

// 기록 하나를 보낸다. 실패하면 보관해 두고 null. 성공하면 보관분도 다시 보내 본다.
async function submit(rec) {
  try {
    const result = await postWithRetry(rec);
    const pending = loadPending();
    const left = [];
    for (const p of pending) {
      try { await post(p); } catch (e) { left.push(p); }
    }
    if (pending.length) savePending(left);
    return result;
  } catch (e) {
    console.warn('[leaderboard] 전송 실패 — 보관 후 다음에 다시 보낸다:', e);
    savePending([...loadPending(), rec]);
    return null;
  }
}

const STYLE = `
.lb-entry { position: fixed; inset: 0; z-index: 300; display: flex; align-items: center; justify-content: center;
  background: rgba(8, 12, 24, 0.72); font-family: 'Segoe UI', 'Malgun Gothic', sans-serif; color: #fff; }
.lb-entry .box { background: #18213a; border: 2px solid #ffce54; border-radius: 16px; padding: 28px 36px;
  width: 480px; box-sizing: border-box; text-align: center; box-shadow: 0 12px 40px rgba(0,0,0,0.5); }
.lb-entry h3 { margin: 0 0 6px; font-size: 20px; opacity: 0.85; }
.lb-entry .value { font-size: 44px; font-weight: bold; color: #ffce54; margin-bottom: 18px;
  font-variant-numeric: tabular-nums; }
.lb-entry input { width: 100%; box-sizing: border-box; font-size: 28px; padding: 10px 14px; border-radius: 10px; border: 2px solid #4dd0ff;
  background: #0d1426; color: #fff; text-align: center; outline: none; }
.lb-entry input::placeholder { color: #fff; opacity: 0.35; }
.lb-entry label { display: block; margin: 12px 0 4px; font-size: 16px; text-align: left; opacity: 0.85; }
.lb-entry .confirm { font-size: 26px; line-height: 1.7; }
.lb-entry .confirm b { color: #ffce54; }
.lb-entry .confirm p { margin: 8px 0 14px; font-size: 18px; }
.lb-entry button { margin: 0 6px; padding: 10px 26px; font: inherit; font-size: 20px; font-weight: bold; color: #fff;
  background: #33405f; border: 2px solid transparent; border-radius: 10px; cursor: pointer; }
.lb-entry button.ok { color: #18213a; background: #ffce54; }
.lb-entry button:focus { outline: 3px solid #4dd0ff; }
.lb-entry [hidden] { display: none; }
.lb-entry .hint { margin-top: 12px; font-size: 14px; opacity: 0.6; }
.lb-entry .status { margin-top: 14px; font-size: 22px; min-height: 30px; }
`;

let styleInjected = false;

// 이름·닉네임 입력 → 확인 창 → 저장. 입력 중 Esc로 건너뛰거나 저장이 끝나면 창을 닫고 resolve 한다.
// 순위표에는 닉네임만 나온다. 이름은 필수, 닉네임은 비우면 DEFAULT_NICK.
// rec = { mode: 'time'|'dist', track, trackName, value }  title/valueText = 표시용 문구
export function askNameAndSubmit({ title, valueText, rec }) {
  if (!styleInjected) {
    document.head.appendChild(Object.assign(document.createElement('style'), { textContent: STYLE }));
    styleInjected = true;
  }
  const wrap = document.createElement('div');
  wrap.className = 'lb-entry';
  const attrs = `type="text" maxlength="${NAME_MAX}" autocomplete="off" spellcheck="false"`;
  wrap.innerHTML = `<div class="box"><h3></h3><div class="value"></div>
    <div class="form"><label>이름 (필수)<input class="name" ${attrs}></label>
      <label>닉네임 (선택, 순위표에 나오는 이름)<input class="nick" ${attrs} placeholder="${DEFAULT_NICK}"></label></div>
    <div class="confirm" hidden><div>이름 <b class="c-name"></b></div><div>닉네임 <b class="c-nick"></b></div>
      <p>이대로 올릴까요?</p><button class="ok">확인</button><button class="edit">수정</button></div>
    <div class="hint"></div><div class="status"></div></div>`;
  const $ = (sel) => wrap.querySelector(sel);
  $('h3').textContent = title;
  $('.value').textContent = valueText;
  const nameEl = $('.name'), nickEl = $('.nick'), okBtn = $('.ok'), editBtn = $('.edit'), status = $('.status');
  document.body.appendChild(wrap);

  return new Promise((resolve) => {
    let step = 'form';       // form → confirm → saving
    let open = true;
    let focused = nameEl;
    let name = '', nick = '';
    const focus = (elm) => { focused = elm; elm.focus(); };
    const clean = (v) => v.trim().replace(/\s+/g, ' ');
    const close = () => {
      open = false;
      wrap.remove();
      resolve();
    };
    const showForm = () => {
      step = 'form';
      $('.form').hidden = false;
      $('.confirm').hidden = true;
      $('.hint').textContent = 'Enter 다음 · ↑↓ 칸 이동 · Esc 저장 안 함';
      focus(nameEl);
    };
    const showConfirm = () => {
      name = clean(nameEl.value);
      nick = clean(nickEl.value) || DEFAULT_NICK;
      if (!name) {
        status.textContent = '이름을 적어 주세요';
        focus(nameEl);
        return;
      }
      status.textContent = '';
      step = 'confirm';
      $('.c-name').textContent = name;
      $('.c-nick').textContent = nick;
      $('.form').hidden = true;
      $('.confirm').hidden = false;
      $('.hint').textContent = 'Enter 선택 · ←→ 이동 · Esc 수정';
      focus(okBtn);
    };
    const save = async () => {
      if (step !== 'confirm') return;
      step = 'saving';
      status.textContent = '저장 중…';
      const result = await submit({ ...rec, name: nick, realName: name });
      status.textContent = result
        ? `저장 완료 — ${result.total}명 중 ${result.rank}위`
        : '서버 연결 실패 — 기록은 보관했다가 다음에 보냅니다';
      setTimeout(close, STATUS_HOLD_MS);
    };
    okBtn.addEventListener('click', save);
    editBtn.addEventListener('click', () => { if (step === 'confirm') showForm(); });

    wrap.addEventListener('focusin', (e) => { focused = e.target; });
    // 마우스를 쓰지 않으므로 창 밖으로 포커스가 빠지면 바로 되찾는다.
    wrap.addEventListener('focusout', () => {
      setTimeout(() => { if (open && !wrap.contains(document.activeElement)) focused.focus(); }, 0);
    });
    wrap.addEventListener('keydown', (e) => {
      // 입력 중인 글자(WASD, Enter, Backspace, Esc …)가 게임 조작으로 새지 않게 막는다.
      // keyup은 막지 않는다 — 입력창이 뜰 때 누르고 있던 키가 게임 쪽에서 '눌린 채'로 남지 않도록.
      e.stopPropagation();
      if (e.isComposing || e.keyCode === 229) return;   // 한글 조합 중 Enter는 글자 확정용
      if (step === 'form') {
        if (e.key === 'Escape') close();
        else if (e.key === 'ArrowDown') focus(nickEl);
        else if (e.key === 'ArrowUp') focus(nameEl);
        else if (e.key === 'Enter' && !e.repeat) {
          status.textContent = '';
          if (e.target === nameEl && clean(nameEl.value)) focus(nickEl);
          else showConfirm();
        } else return;
        e.preventDefault();
      } else if (step === 'confirm') {
        if (e.key === 'Escape') showForm();
        else if (e.key === 'ArrowLeft') focus(okBtn);
        else if (e.key === 'ArrowRight') focus(editBtn);
        else if (e.key === 'Enter') { if (!e.repeat) (e.target === editBtn ? showForm : save)(); }
        else return;
        e.preventDefault();
      } else {
        e.preventDefault();   // 저장 중에는 아무 키도 받지 않는다
      }
    });
    setTimeout(showForm, 0);
  });
}
