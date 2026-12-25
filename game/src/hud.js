// src/hud.js
// DOM 오버레이 HUD: 랩/순위/아이템/속도/타임, 카운트다운, 타이틀, 결과 패널.
// 계약(CONTRACTS.md)에 명시된 export만 제공. 다른 모듈은 import하지 않음.
//
// v5 변경점
//  - 드리프트 게이지 제거. kart.cornerCharge(0..3) / kart.chargeRatio(0..1) 기반 '코너 차지' 게이지로 교체.
//  - 아이템 아이콘: 이모지 → 인라인 SVG(itemIconSVG). 폰트 의존/로드 실패 경로가 없다.
//  - 메뉴 포커스 박스: setTitleFocus / setResultsFocus (WASD 4키 조작에 대응하는 시각 표시).
//
// v6 변경점
//  - 결과 화면 자동 복귀 잔여시간 표시: setResultsTimeout(sec) 추가(RESULTS 제목과 기록 목록 사이).

// 아이템 아이콘 — 24×24 viewBox 인라인 SVG. fill="currentColor"라 부모의 color가 그대로 주 색이 된다.
// 이모지를 쓰지 않는 이유: 폰트마다 모양이 달라지고, 크기/정렬을 CSS로 제어할 수 없다.
function itemIconSVG(key, size = 24) {
  const s = Math.round(size);
  const open = `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="currentColor" aria-hidden="true" focusable="false">`;
  let body;
  switch (key) {
    case 'mushroom':
      body = '<path d="M2,13 A10,9 0 0 1 22,13 Z"/>' +
             '<rect x="9" y="13" width="6" height="8" rx="2" fill="#f2e8d5"/>';
      break;
    case 'shell':
      body = '<path d="M3,15 A9,8 0 0 1 21,15 Z"/>' +
             '<rect x="3" y="15" width="18" height="4" rx="2" fill="#e8d9a0"/>' +
             '<g stroke="rgba(0,0,0,.25)" stroke-width="1" fill="none">' +
             '<path d="M12,7 L12,15"/><path d="M6.2,11.2 L12,12.4"/><path d="M17.8,11.2 L12,12.4"/></g>';
      break;
    case 'banana':
      body = '<path d="M4,18 C6,8 14,3 20,5 C16,6 9,11 8,19 Z"/>' +
             '<rect x="19" y="3.5" width="2.4" height="2.4" rx="1" fill="#6b4a1e"/>';
      break;
    case 'star':
      body = '<polygon points="12,2 15,9 22,9.5 16.5,14 18.5,21 12,17.2 5.5,21 7.5,14 2,9.5 9,9"/>';
      break;
    case 'balloon':
      body = '<path d="M12,3 C16,9 19,12 19,15.5 A7,7 0 0 1 5,15.5 C5,12 8,9 12,3 Z"/>' +
             '<ellipse cx="9.5" cy="14" rx="1.6" ry="2.4" fill="rgba(255,255,255,.55)"/>';
      break;
    default:
      // 미지의 키: '?' 대신 빈 사각 테두리. 레이아웃이 흔들리지 않는다.
      body = '<rect x="3" y="3" width="18" height="18" rx="4" fill="none" stroke="currentColor" stroke-width="2" opacity="0.6"/>';
      break;
  }
  return open + body + '</svg>';
}

// 아이템 설명 — 사용 토스트에 표시한다.
// desc는 확정 문구(그대로 유지). short는 수치 요약 pill.
// 주의: 스타의 "부딪힌 쪽이 튕겨 나간다"는 코드상 상대 kart.spin()(1초 스핀)이다. 문구는 확정본이라 그대로 둔다.
const ITEM_INFO = {
  mushroom: { name: '버섯',   color: '#e8593a', short: '1.2초',      desc: '짧고 강한 가속' },
  shell:    { name: '등껍질', color: '#3fa85a', short: '전방 발사',  desc: '정면으로 날아가 상대를 돌려세운다' },
  banana:   { name: '바나나', color: '#e8b23a', short: '설치',      desc: '뒤에 놓아 추격자를 노린다' },
  star:     { name: '스타',   color: '#f2d14b', short: '5초',       desc: '잠시 무적. 부딪힌 쪽이 튕겨 나간다' },
  balloon:  { name: '물풍선', color: '#3fb6e8', short: '8초 웅덩이', desc: '바닥을 적신다. 밟으면 접지를 잃는다' },
};

// 코너 차지 티어별 게이지 색(1/2/3).
const CHARGE_COLORS = ['#ffe066', '#ff8c00', '#ff2d55'];

function el(tag, className, parent) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (parent) parent.appendChild(e);
  return e;
}

function fmtTime(sec) {
  if (sec == null || !isFinite(sec)) return '--:--.--';
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}

const STYLE = `
.hud-root {
  position: fixed;
  inset: 0;
  pointer-events: none;
  font-family: 'Malgun Gothic', 'Segoe UI', sans-serif;
  color: #fff;
  z-index: 100;
  user-select: none;
}
.hud-corner {
  position: absolute;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px 16px;
  background: #032e30da;
  border-radius: 12px;
  border: 1px solid rgba(255,255,255,0.12);
  box-shadow: 0 4px 18px rgba(0,0,0,0.35);
  border-top: 3px solid #ffd786;
  min-width: 150px;
  transition: left 0.3s ease, right 0.3s ease, top 0.3s ease;
}
.hud-corner .name-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 700;
  font-size: 15px;
}
.hud-corner .color-dot {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  box-shadow: 0 0 6px currentColor;
}
.hud-corner .rank {
  font-size: 22px;
  font-weight: 900;
  letter-spacing: 0.5px;
  text-shadow: 0 2px 6px rgba(0,0,0,0.6);
  font-family: 'Kenney Future', 'Segoe UI', Arial, sans-serif;
}
.hud-corner .lap {
  font-size: 13px;
  opacity: 0.85;
  font-family: 'Kenney Future', 'Segoe UI', Arial, sans-serif;
}
.hud-corner .stat-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 13px;
  gap: 10px;
}
.hud-corner .speed {
  font-size: 20px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  font-family: 'Kenney Future', 'Segoe UI', Arial, sans-serif;
}
.hud-corner .item-slot {
  width: 34px;
  height: 34px;
  border-radius: 8px;
  background: rgba(255,255,255,0.08);
  border: 1px solid rgba(255,255,255,0.2);
  display: flex;
  align-items: center;
  justify-content: center;
}
.hud-corner .item-slot svg { display: block; }
.hud-corner .charge-bar {
  width: 100%;
  height: 5px;
  border-radius: 3px;
  background: rgba(255,255,255,0.15);
  overflow: hidden;
}
.hud-corner .charge-fill {
  height: 100%;
  width: 0%;
  background: rgba(255,255,255,0.35);
  border-radius: 3px;
  transition: width 0.1s linear, background 0.12s ease;
}
.hud-timer {
  position: absolute;
  top: 14px;
  left: 50%;
  transform: translateX(-50%);
  padding: 8px 22px;
  background: rgba(10,12,20,0.45);
  border-radius: 10px;
  border: 1px solid rgba(255,255,255,0.12);
  font-size: 20px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: 1px;
  font-family: 'Kenney Future', 'Segoe UI', Arial, sans-serif;
}
/* 1분 30초 주행에서 달린 거리. 켜지면 맵 이름 배지가 그 아래로 내려간다. */
.hud-dist {
  display: none;
  position: absolute;
  top: 60px;
  left: 50%;
  transform: translateX(-50%);
  white-space: nowrap;
  font-size: 34px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  color: #ffda87;
  text-shadow: 0 2px 6px rgba(0,0,0,0.8);
}
.hud-dist.on { display: block; }
.hud-dist.on ~ .hud-map-badge { top: 108px; }
/* 랩과 완주 배지는 폭을 고정해 글자가 바뀌어도 중심이 움직이지 않는다. */
.hud-lapbig {
  --trim: #ffda87;
  display: none;
  position: absolute;
  top: 14px;
  transform: translateX(-50%) skewX(-7deg);
  box-sizing: border-box;
  width: clamp(128px, 12vw, 184px);
  height: 44px;
  border: 1px solid #ffffff52;
  border-radius: 9px;
  background: linear-gradient(165deg, #114945, #052432 75%);
  box-shadow: inset 5px 0 var(--trim), 0 3px 0 #031b23, 0 5px 10px #00151c55;
  font: 900 clamp(22px, 2vw, 30px)/1 'Segoe UI', 'Malgun Gothic', sans-serif;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  color: #fffbed;
  text-shadow: 0 2px #001922;
}
.hud-lapbig.on { display: flex; align-items: center; justify-content: center; }
.hud-lapbig.p1 { left: 25%; --trim: #ff5662; }
.hud-lapbig.p2 { left: 75%; --trim: #65baff; }
.hud-lapbig.solo { left: 50%; top: 64px; --trim: #ffda87; }
.hud-lapbig.on.solo ~ .hud-map-badge { top: 118px; }
.hud-lapbig.done {
  z-index: 1;
  color: #69ff90;
  font-size: clamp(25px, 2.1vw, 31px);
  letter-spacing: -.04em;
  border: 2px solid #ffe195;
  background: linear-gradient(#086149, #01382e);
  box-shadow: 0 3px 0 #624225, 0 5px 12px #00151c66;
  text-shadow: 0 2px #003123, 0 0 9px #4eff9255;
}
.hud-lapbig.done::before, .hud-lapbig.done::after {
  content: '';
  width: 15%;
  height: 24px;
  position: absolute;
  left: 5%;
  background: repeating-conic-gradient(#fff6cf 0 25%, transparent 0 50%) 0 0 / 12px 12px;
  mask-image: linear-gradient(to right, black, #0003);
}
.hud-lapbig.done::after { left: auto; right: 5%; transform: scaleX(-1); }
/* 카메라가 있는 작은 화면에서는 배지를 안쪽으로 이동한다. */
@media (max-width: 1500px) {
  body:has(.camview) .hud-lapbig.p1:not(.solo) { left: max(25%, 270px + max(74px, 6.9vw)); }
  body:has(.camview) .hud-lapbig.p2 { left: min(75%, 100% - 270px - max(74px, 6.9vw)); }
}
@media (max-width: 1020px) {
  body:has(.camview) .hud-lapbig:not(.solo) { top: 168px; }
  body:has(.camview) .hud-lapbig.p1:not(.solo) { left: 25%; }
  body:has(.camview) .hud-lapbig.p2 { left: 75%; }
}
@media (prefers-reduced-motion: no-preference) {
  .hud-lapbig.pop { animation: lapbig-pop .42s ease-out; }
  .hud-lapbig.done.pop { animation-duration: .6s; }
}
@keyframes lapbig-pop {
  0% { transform: translateX(-50%) skewX(-7deg) scale(.91); }
  28% { transform: translateX(-50%) skewX(-7deg) scale(1.15); }
  60% { transform: translateX(-50%) skewX(-7deg) scale(.98); }
  100% { transform: translateX(-50%) skewX(-7deg) scale(1); }
}
.hud-map-badge {
  position: absolute;
  top: 58px;
  left: 50%;
  transform: translateX(-50%);
  padding: 3px 14px;
  background: rgba(10,12,20,0.35);
  border-radius: 8px;
  font-size: 12px;
  font-weight: 600;
  opacity: 0.85;
  letter-spacing: 0.5px;
  font-family: 'Kenney Future', 'Segoe UI', Arial, sans-serif;
}
.hud-countdown {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}
.hud-countdown .num {
  font-size: 180px;
  font-weight: 900;
  color: #fff;
  text-shadow: 0 0 40px rgba(255,140,0,0.8), 0 6px 16px rgba(0,0,0,0.6);
  animation: hud-pop 0.5s ease-out;
  font-family: 'Kenney Future', 'Segoe UI', Arial, sans-serif;
}
.hud-countdown .go {
  color: #4dff88;
  text-shadow: 0 0 50px rgba(77,255,136,0.9), 0 6px 16px rgba(0,0,0,0.6);
}
@keyframes hud-pop {
  0% { transform: scale(0.4); opacity: 0; }
  60% { transform: scale(1.15); opacity: 1; }
  100% { transform: scale(1); opacity: 1; }
}
.hud-split-line {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 50%;
  width: 2px;
  background: rgba(255,255,255,0.5);
  box-shadow: 0 0 8px rgba(0,0,0,0.6);
  transform: translateX(-50%);
}

/* ── 메뉴 포커스 박스 ──
   border가 아니라 outline을 쓴다: 박스 크기에 영향이 없어 포커스가 옮겨 다녀도 형제가 밀리지 않는다. */
.hud-focus {
  position: relative;
  outline: 2px solid var(--focus-color, #ffda87);
  outline-offset: 6px;
  border-radius: 10px;
  animation: hud-focus-breathe 1.6s ease-in-out infinite;
}
@keyframes hud-focus-breathe {
  0%,100% { box-shadow: 0 0 0 6px rgba(255,203,94,0.12), 0 0 18px rgba(255,203,94,0.35); }
  50%     { box-shadow: 0 0 0 6px rgba(255,203,94,0.20), 0 0 26px rgba(255,203,94,0.55); }
}
/* 이동 순간 팝 1회 + 숨쉬기 유지(두 애니메이션을 같이 건다 — 하나만 쓰면 상시 애니메이션이 죽는다) */
.hud-focus.hud-focus-pop {
  animation: hud-focus-pop 0.14s ease-out, hud-focus-breathe 1.6s ease-in-out infinite;
}
@keyframes hud-focus-pop {
  from { transform: scale(0.97); }
  to   { transform: scale(1); }
}

.hud-title {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: clamp(6px, 2.25vh, 26px);
  background: radial-gradient(ellipse, #00352999, #021b28df);
  text-align: center;
}
.hud-title::before {
  content: '❄   CHRISTMAS CUP   ❄';
  color: #ffda87;
  font: 800 clamp(12px, 2vh, 20px) 'Segoe UI', sans-serif;
  letter-spacing: .27em;
}
.hud-title h1 {
  margin: 0 0 2vh;
  font-size: min(9vw, 10vh, 90px);
  font-weight: 900;
  letter-spacing: -.06em;
  color: ivory;
  text-shadow: 0 .07em #b71636, 0 .12em #650f24, 0 .2em .4em #042621;
}
.hud-title .map-select {
  display: grid;
  grid-template-columns: 16% 8% 1fr 8%;
  align-items: center;
  box-sizing: border-box;
  width: min(90vw, 520px);
  padding-block: 1.7vh;
  padding-inline: min(3vw, 22px);
  font-size: min(4vw, 3vh, 24px);
  font-weight: 800;
  background: #042b2df0;
  border: 1px solid #ffffff60;
  border-radius: 12px;
}
.hud-title .map-name.long { font-size: min(1em, 18px, 2.7vw); letter-spacing: -.035em; }
.hud-title .map-select.hud-focus { background: #aa1632; }
.hud-title .map-select::before {
  content: attr(data-label);
  font-size: .78em;
  border-right: 1px solid #ffffff52;
  color: #ffe29e;
}
.hud-title .arrow { color: #ffdb84; font-size: .75em; }
.hud-title .map-lock { display: none; width: 1em; height: 1em; margin-left: .4em; vertical-align: -.12em; }
.hud-title .map-select.locked .map-lock { display: inline-block; }
.hud-title .map-select.locked .arrow { visibility: hidden; }
.hud-title .map-difficulty { color: #ffe39f; letter-spacing: .2em; }
.gesture-guide {
  display: flex;
  gap: 1.2em;
  padding: .45em 1em;
  border-radius: 12px;
  background: #032329dc;
  border: 1px solid #ffdf913d;
  font-size: clamp(13px, min(2.3vh, 2.6vw), 22px);
  font-weight: 800;
}
.gesture-guide > div:not([hidden]) { display: flex; align-items: center; gap: .4em; }
.gesture-guide > div + div { border-left: 1px solid #fff4; padding-left: 1.2em; }
.gesture-guide svg { height: 2.15em; }
.gesture-guide span { color: #fffad6; font-size: 1.25em; }
.gesture-guide b { color: #ffda87; font: 900 1.35em 'Segoe UI', sans-serif; }
.gesture-guide div + div b { color: #8dffb0; }
.hud-title .prompt {
  padding: 1.1vh 2em;
  color: #07352c;
  background: #ffe19b;
  border-radius: 2em;
  font-size: min(5vw, 3vh, 24px);
  font-weight: 900;
  box-shadow: 0 4px #b17a3c;
}
.hud-title .steer-tip { display: flex; gap: min(3vw, 28px); font-size: clamp(12px, 1.9vh, 17px); font-weight: 700; }
.hud-title .steer-tip svg { display: block; height: 15vh; margin: 0 auto .4em; border: 2px solid currentColor; border-radius: 8px; }
.hud-title .steer-tip .good { color: #8dffb0; }
.hud-title .steer-tip .bad { color: #ff9a9a; }
.hud-title .pad-count { display: none; }
.hud-results {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0,0,0,0.55);
  pointer-events: none;
}
.hud-results .panel {
  background: #053832f5;
  border: 1px solid rgba(255,255,255,0.15);
  border-radius: 16px;
  padding: 30px 40px;
  min-width: 340px;
  box-shadow: 0 12px 40px rgba(0,0,0,0.5);
  text-align: center;
}
.hud-results .panel { border-top: 6px solid #e63850; }
.hud-results h2 {
  color: #ffda87;
  margin: 0 0 18px 0;
  font-size: 30px;
  font-weight: 900;
  letter-spacing: 1px;
}
/* 자동 복귀 카운트다운. tabular-nums가 없으면 30 → 9에서 글자 폭이 흔들린다. */
.hud-results .result-timeout {
  margin: -8px 0 14px 0;
  font-size: 13px;
  font-weight: 700;
  opacity: 0.72;
  letter-spacing: 0.5px;
  font-variant-numeric: tabular-nums;
}
.hud-results .result-timeout.urgent { color: #ff8f6a; opacity: 1; }
.hud-results .row {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 10px 6px;
  border-bottom: 1px solid rgba(255,255,255,0.08);
  font-size: 18px;
}
.hud-results .row:last-of-type {
  border-bottom: none;
}
.hud-results .row .rank-badge {
  font-weight: 900;
  font-size: 20px;
  width: 40px;
}
.hud-results .row .dot {
  width: 14px;
  height: 14px;
  border-radius: 50%;
}
.hud-results .row .name {
  flex: 1;
  text-align: left;
  font-weight: 700;
}
.hud-results .row .time {
  font-variant-numeric: tabular-nums;
  opacity: 0.9;
}
.hud-results .row .medal {
  height: 64px;
  width: auto;
  flex-shrink: 0;
  display: block;
  object-fit: contain;
}
.hud-results .result-actions {
  margin-top: 24px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  align-items: stretch;
}
.hud-results .result-action {
  font-size: 16px;
  font-weight: 800;
  padding: 8px 18px;
  border-radius: 10px;
  background: rgba(255,255,255,0.07);
  border: 1px solid rgba(255,255,255,0.14);
  opacity: 0.72;
  transition: opacity 0.15s ease, background 0.15s ease;
}
.hud-results .result-action.hud-focus {
  opacity: 1;
  background: #a71935;
}
.hud-results .result-hint {
  margin-top: 14px;
  font-size: 12px;
  opacity: 0.6;
}

/* ── 레이스: 획득/사용 토스트 ── */
.hud-toast {
  position: absolute;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 8px 15px;
  border-radius: 12px;
  background: rgba(0, 0, 0, 0.62);
  border: 2px solid rgba(255, 255, 255, 0.28);
  border-left-width: 5px;
  font-size: 15px;
  font-weight: 800;
  white-space: nowrap;
  opacity: 0;
  transform: translateY(-6px) scale(0.96);
  transition: opacity 0.16s ease, transform 0.16s ease;
  pointer-events: none;
}
.hud-toast.show { opacity: 1; transform: translateY(0) scale(1); }
.hud-toast .t-icon { width: 21px; height: 21px; display: block; flex-shrink: 0; }
.hud-toast .t-sub { font-size: 12.5px; font-weight: 700; opacity: 0.78; }
`;

  // 홍보.png의 P2 왼쪽 주먹을 좌우 대칭으로 그린다.
const fist = (x, y, side) => `<g transform="translate(${x} ${y}) scale(${side * 0.56} 0.56)"
      fill="#efad80" stroke="#733d30" stroke-width="3" stroke-linejoin="round" stroke-linecap="round">
    <path d="M-8-28Q16-51 29-34Q38-25 33-11Q30-3 20-5L11 18Q4 44-15 42Q-31 40-31 14Z"/>
    <path d="M-34-10Q-35-34-23-36Q-6-40 10-36Q20-33 17-18Q24-10 19 1Q24 12 16 19Q18 30 5 34L-13 39Q-29 38-32 22Q-38 14-35 3Q-38-4-34-10Z" fill="#ffcf9d"/>
    <path d="M17-18Q2-21-22-19M19 1Q2 3-22 0M16 19Q2 22-19 19" fill="none" stroke="#b26b50"/>
    <path d="M-25-30Q-12-35 5-31M19-32Q26-30 26-25" fill="none" stroke="#ffe7c6" stroke-width="4"/>
  </g>`;

// 두 손을 동시에 움직이는 시작·아이템 동작.
function gestureGuide() {
  const palm = (x, side) => `<g transform="translate(${x} 28) scale(${side} 1)">
    <path d="M-16 1V-11a4 4 0 0 1 8 0v7l-1-16a4 4 0 0 1 8 0l1 14v-17a4 4 0 0 1 8 0v17l2-12a4 4 0 0 1 8 1L15 1l6-6c5-5 10 0 6 6L17 16Q10 26-4 22Q-17 19-16 1Z"
      fill="#ffcf9d" stroke="#733d30" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M15 1Q6 4 6 12M-10 3Q-5 1 0 3" fill="none" stroke="#ba714d" stroke-width="2.2" stroke-linecap="round"/>
  </g>`;
  const open = palm(18, 1) + palm(80, -1);
  const closed = fist(23, 28, 1) + fist(75, 28, -1);
  const pair = hands => `<svg viewBox="0 0 98 56" aria-hidden="true">${hands}</svg>`;
  const motion = `${pair(closed)}<span>↔</span>${pair(open)}`;
  return `<div aria-label="양손을 폈다 쥐기 2초 안에 두 번, 시작">
    ${motion}<b>×2</b>시작</div>
    <div aria-label="주행 중 양손 펴기 한 번, 아이템 사용">
    ${motion}<b>×1</b>아이템 사용</div>`;
}

// 두 주먹의 높이 차이로 조향 자세를 보여준다.
function steerTip(deg, cls, text) {
  const rad = deg * Math.PI / 180;
  const dx = 39 * Math.cos(rad), dy = 39 * Math.sin(rad);
  return `<div class="${cls}"><svg viewBox="0 0 160 134" aria-hidden="true">
    <rect width="160" height="134" fill="#162d44"/>
    <path d="M${80 - dx} ${67 - dy}L${80 + dx} ${67 + dy}" stroke="currentColor" stroke-width="3" stroke-dasharray="5 4"/>
    ${fist(80 - dx, 67 - dy, 1)}${fist(80 + dx, 67 + dy, -1)}
  </svg>${text}</div>`;
}

// 고정된 항목(기록 모드의 맵, 카메라 2대일 때의 모드)에 붙는 자물쇠
const LOCK_SVG = (label) => `<svg class="map-lock" viewBox="0 0 24 24" aria-label="${label}">`
  + '<path d="M7 11V8a5 5 0 0 1 10 0v3" fill="none" stroke="currentColor" stroke-width="2.6"/>'
  + '<rect x="4" y="11" width="16" height="11" rx="2.5" fill="currentColor"/></svg>';

export class HUD {
  constructor() {
    this.root = el('div', 'hud-root');
    document.head.appendChild(Object.assign(document.createElement('style'), { textContent: STYLE }));
    document.body.appendChild(this.root);

    // 메뉴 포커스 항목 수(main이 % 연산에 쓴다). 읽기 전용.
    this.TITLE_ITEMS = 2;   // 0 = 모드, 1 = 맵
    this.RESULT_ITEMS = 2;  // 0 = 재시작, 1 = 타이틀로

    // Player corner panels (index 0/1)
    this.playerPanels = [this._buildPlayerPanel(), this._buildPlayerPanel()];
    this.playerPanels.forEach((p) => this.root.appendChild(p.el));

    // Race timer
    this.timerEl = el('div', 'hud-timer', this.root);
    this.timerEl.textContent = fmtTime(0);
    this.timerEl.style.display = 'none';

    // Small map name badge shown during race (top center, below timer)
    this.distEl = el('div', 'hud-dist', this.root);
    // 화면 위 큰 랩 표시. 1인은 가운데(.solo), 2인은 각자 화면 가운데(.p1/.p2). 완주하면 '완주!'(.done)
    this.lapBigEls = [0, 1].map((i) => el('div', `hud-lapbig p${i + 1}`, this.root));
    this._lapBigText = [null, null];
    this.mapBadgeEl = el('div', 'hud-map-badge', this.root);
    this.mapBadgeEl.style.display = 'none';
    this._mapName = '';

    // Split divider line
    this.splitLine = el('div', 'hud-split-line', this.root);
    this.splitLine.style.display = 'none';

    // Countdown overlay
    this.countdownEl = el('div', 'hud-countdown', this.root);
    this.countdownNum = el('div', 'num', this.countdownEl);
    this.countdownEl.style.display = 'none';

    // Title screen
    this.titleEl = el('div', 'hud-title', this.root);
    const h1 = el('h1', null, this.titleEl);
    h1.textContent = '한어울 그랑프리';

    // 포커스 항목 0 — 게임 모드. W/S로 포커스 이동, A/D로 값 변경.
    const modeSelect = el('div', 'map-select', this.titleEl);
    modeSelect.dataset.label = '모드';
    this.modeSelectEl = modeSelect;
    el('span', 'arrow', modeSelect).textContent = '◀';
    this.titleModeName = el('span', 'map-name', modeSelect);
    // 카메라 2대가 연결돼 2인전으로 잠겼을 때만 보이는 자물쇠 (setModeLocked)
    this.titleModeName.insertAdjacentHTML('afterend', LOCK_SVG('모드 고정'));
    el('span', 'arrow', modeSelect).textContent = '▶';

    // 포커스 항목 1 — 맵 선택. A/D로 값 변경.
    const mapSelect = el('div', 'map-select', this.titleEl);
    mapSelect.dataset.label = '맵';
    this.mapSelectEl = mapSelect;
    const arrowLeft = el('span', 'arrow', mapSelect);
    arrowLeft.textContent = '◀';
    const mapLabel = el('span', null, mapSelect);
    this.titleMapName = el('span', 'map-name', mapLabel);
    this.titleMapName.textContent = '';
    // 기록 모드처럼 맵이 고정됐을 때만 보이는 자물쇠 (setMapLocked)
    mapLabel.insertAdjacentHTML('beforeend', LOCK_SVG('맵 고정'));
    const arrowRight = el('span', 'arrow', mapSelect);
    arrowRight.textContent = '▶';
    this.mapDifficultyEl = el('div', 'map-difficulty', this.titleEl);
    this.mapDifficultyEl.textContent = '★☆☆';
    this.gestureEl = el('div', 'gesture-guide', this.titleEl);
    this.gestureEl.innerHTML = gestureGuide();

    // 손 조향 안내: 양손 높이차로 꺾는다. 처음 하는 사람이 너무 크게 돌리지 않게 적정 각도를 보여준다.
    el('div', 'steer-tip', this.titleEl).innerHTML =
      steerTip(0, '', '직진') + steerTip(25, 'good', '✔ 적당함') + steerTip(60, 'bad', '✘ 너무 많이 꺾음');

    // '시작'은 포커스 항목이 아니다 — Enter는 포커스와 무관하게 항상 시작 하나를 뜻한다.
    const prompt = el('div', 'prompt', this.titleEl);
    prompt.textContent = 'Enter / Start 로 시작';
    this.padCountEl = el('div', 'pad-count', this.titleEl);
    this.padCountEl.textContent = '연결된 게임패드: 0';
    this.titleEl.style.display = 'none';

    // 타이틀 포커스 대상(순서 = index)
    this._titleFocusEls = [this.modeSelectEl, this.mapSelectEl];
    this._titleFocus = 0;

    // 획득/사용 토스트: 플레이어별 1개. main을 거치지 않고 players[].item 변화로 직접 감지한다.
    this.toasts = [0, 1].map(() => {
      const t = el('div', 'hud-toast', this.root);
      const ic = el('span', 't-icon', t);
      const tx = el('span', 't-text', t);
      const sb = el('span', 't-sub', t);
      return { el: t, icon: ic, text: tx, sub: sb, until: 0 };
    });
    this._prevItems = [null, null];

    // Results panel
    this.resultsEl = el('div', 'hud-results', this.root);
    const panel = el('div', 'panel', this.resultsEl);
    this.resultsTitle = el('h2', null, panel);
    this.resultsTitle.textContent = '❄ 레이스 결과 ❄';
    // 자동 복귀 카운트다운 — 기록 위. 손 제스처로만 조작하다 멈춰도 결과 화면에 갇히지 않게 한다.
    this.resultsTimeoutEl = el('div', 'result-timeout', panel);
    this.resultsTimeoutEl.style.visibility = 'hidden';
    this.resultsList = el('div', 'results-list', panel);
    // 결과 화면 포커스 항목 2개(W/S 이동, Enter 결정).
    this.resultsActionsEl = el('div', 'result-actions', panel);
    this.resultsRestartEl = el('div', 'result-action', this.resultsActionsEl);
    this.resultsRestartEl.textContent = '같은 맵 재시작';
    this.resultsTitleBtnEl = el('div', 'result-action', this.resultsActionsEl);
    this.resultsTitleBtnEl.textContent = '타이틀로 (맵 선택)';
    this.resultsHintEl = el('div', 'result-hint', panel);
    this.resultsHintEl.textContent = 'W / S 이동 · Enter(A) 결정 · Backspace(B) 타이틀로';
    // 이전 이름 호환(외부에서 참조하지는 않지만 구조를 잃지 않게 남긴다)
    this.resultsRestart = this.resultsActionsEl;
    this.resultsEl.style.display = 'none';

    this._resultFocusEls = [this.resultsRestartEl, this.resultsTitleBtnEl];
    this._resultFocus = 0;

    // 초기 포커스 반영
    this.setTitleFocus(0);
    this.setResultsFocus(0);
  }

  _buildPlayerPanel() {
    const panelEl = el('div', 'hud-corner');
    const nameRow = el('div', 'name-row', panelEl);
    const dot = el('div', 'color-dot', nameRow);
    const nameSpan = el('span', null, nameRow);
    const rank = el('div', 'rank', panelEl);
    const lap = el('div', 'lap', panelEl);
    const statRow = el('div', 'stat-row', panelEl);
    const speed = el('div', 'speed', statRow);
    const itemSlot = el('div', 'item-slot', statRow);
    const chargeBar = el('div', 'charge-bar', panelEl);
    const chargeFill = el('div', 'charge-fill', chargeBar);
    return { el: panelEl, dot, nameSpan, rank, lap, speed, itemSlot, chargeFill, itemKey: undefined };
  }

  // 포커스 박스를 목록 중 하나에 옮겨 붙인다. 이동 순간 팝 애니메이션을 재시작한다.
  _applyFocus(list, index, color) {
    if (!Array.isArray(list) || list.length === 0) return 0;
    const i = ((Math.round(index) || 0) % list.length + list.length) % list.length;
    list.forEach((node, n) => {
      if (!node) return;
      if (n === i) {
        node.style.setProperty('--focus-color', color);
        node.classList.remove('hud-focus-pop');
        node.classList.add('hud-focus');
        // 리플로우로 애니메이션 재시작(연속 이동에서도 매번 팝이 보이게)
        void node.offsetWidth;
        node.classList.add('hud-focus-pop');
      } else {
        node.classList.remove('hud-focus', 'hud-focus-pop');
      }
    });
    return i;
  }

  // i: 0 = 모드, 1 = 맵
  setTitleFocus(i) {
    this._titleFocus = this._applyFocus(this._titleFocusEls, i, '#ffda87');
    return this._titleFocus;
  }

  // i: 0 = 재시작, 1 = 타이틀로
  setResultsFocus(i) {
    this._resultFocus = this._applyFocus(this._resultFocusEls, i, '#ffce54');
    return this._resultFocus;
  }

  update({ players = [], state = 'menu', countdown = null, raceTime = 0, splitLayout = 'single', distText } = {}) {
    // Toggle major screens
    this.titleEl.style.display = state === 'menu' ? 'flex' : 'none';
    this.countdownEl.style.display = state === 'countdown' ? 'flex' : 'none';
    const showHudChrome = state === 'race' || state === 'finished' || state === 'countdown';
    this.timerEl.style.display = showHudChrome ? 'block' : 'none';
    this.playerPanels.forEach((p) => {
      p.el.style.display = showHudChrome ? 'flex' : 'none';
    });

    if (state === 'countdown' && countdown != null) {
      if (countdown === 0) {
        this.countdownNum.textContent = 'GO!';
        this.countdownNum.className = 'num go';
      } else {
        this.countdownNum.textContent = String(countdown);
        this.countdownNum.className = 'num';
      }
    }

    this.timerEl.textContent = fmtTime(raceTime);
    this.distEl.classList.toggle('on', showHudChrome && !!distText);
    this.distEl.textContent = distText || '';
    this.lapBigEls.forEach((lapEl, i) => {
      const p = players[i];
      const on = showHudChrome && !!p && !p.lapText && Number.isFinite(p.totalLaps);
      lapEl.classList.toggle('on', on);
      if (!on) {
        if (this._lapBigText[i] !== null) lapEl.classList.remove('pop');
        this._lapBigText[i] = null;
        return;
      }
      lapEl.classList.toggle('solo', players.length < 2);
      lapEl.classList.toggle('done', !!p.finished);
      const text = p.finished ? '완주!' : `LAP ${Math.min(p.lap, p.totalLaps)}/${p.totalLaps}`;
      if (text !== this._lapBigText[i]) {
        lapEl.textContent = text;
        // 랩이 오르거나 완주한 순간에만 .pop 을 다시 건다(처음 나타날 때는 제외)
        if (this._lapBigText[i] !== null) { lapEl.classList.remove('pop'); void lapEl.offsetWidth; lapEl.classList.add('pop'); }
        this._lapBigText[i] = text;
      }
    });
    this.mapBadgeEl.style.display = state === 'race' ? 'block' : 'none';

    // Layout: split vs single
    const isSplit = splitLayout === 'split';
    this.splitLine.style.display = isSplit ? 'block' : 'none';

    // 1인 모드에서는 쓰지 않는 패널을 숨긴다.
    this.playerPanels.forEach((p, i) => { if (i >= players.length) p.el.style.display = 'none'; });

    players.forEach((p, i) => {
      const panel = this.playerPanels[i];
      if (!panel) return;
      const colorHex = typeof p.color === 'number' ? `#${p.color.toString(16).padStart(6, '0')}` : (p.color || '#fff');
      panel.dot.style.background = colorHex;
      panel.dot.style.color = colorHex;
      panel.nameSpan.textContent = p.name || `P${i}`;
      panel.rank.textContent = players.length < 2 ? '' : p.rank === 1 ? '1st' : p.rank === 2 ? '2nd' : `${p.rank}th`;
      // lapText: 1분 30초 주행처럼 랩 대신 다른 값(거리)을 보여줄 때 main이 넘긴다.
      panel.lap.textContent = p.lapText || `LAP ${Math.min(p.lap, p.totalLaps)}/${p.totalLaps}`;
      panel.speed.textContent = `${Math.round((p.speed || 0) * 3.6)} km/h`;
      // 아이콘 SVG는 키가 바뀔 때만 다시 그린다(매 프레임 innerHTML 재파싱 방지).
      const itemKey = p.item || null;
      if (panel.itemKey !== itemKey) {
        panel.itemKey = itemKey;
        if (itemKey) {
          const info = ITEM_INFO[itemKey];
          panel.itemSlot.style.color = info ? info.color : '#fff';
          panel.itemSlot.innerHTML = itemIconSVG(itemKey, 22);
        } else {
          panel.itemSlot.innerHTML = '';
        }
      }
      // 아이템 변화 감지: null→X = 획득, X→null = 사용. 레이스 중에만 띄운다.
      const prev = this._prevItems[i] || null;
      const cur = itemKey;
      if (cur !== prev && state === 'race') {
        if (cur) this._showToast(i, cur, '획득');
        else if (prev) this._showToast(i, prev, '사용');
      }
      this._prevItems[i] = cur;

      // 코너 차지 게이지: 폭은 연속값(chargeRatio), 색은 티어(charge 0..3).
      const ratio = Math.max(0, Math.min(1, Number(p.chargeRatio) || 0));
      const tier = Math.max(0, Math.min(3, Math.round(Number(p.charge) || 0)));
      panel.chargeFill.style.width = `${ratio * 100}%`;
      panel.chargeFill.style.background = tier > 0 ? CHARGE_COLORS[tier - 1] : 'rgba(255,255,255,0.35)';

      // Positioning based on splitLayout
      panel.el.style.top = '';
      panel.el.style.left = '';
      panel.el.style.right = '';
      panel.el.style.bottom = '';
      if (isSplit) {
        // each player's HUD stays in their own half's near corner
        panel.el.style.top = '14px';
        if (i === 0) panel.el.style.left = '14px';
        else panel.el.style.right = '14px';
      } else {
        // single: opposite ends of the screen
        panel.el.style.top = '14px';
        if (i === 0) panel.el.style.left = '14px';
        else panel.el.style.right = '14px';
      }
    });

    this._updateToasts(isSplit, state === 'race');
  }

  showResults(results = []) {
    this.resultsEl.style.display = 'flex';
    this.resultsList.innerHTML = '';
    const sorted = [...results].sort((a, b) => a.rank - b.rank);
    sorted.forEach((r) => {
      const row = el('div', 'row', this.resultsList);
      const badge = el('div', 'rank-badge', row);
      badge.textContent = r.rank === 1 ? '1st' : r.rank === 2 ? '2nd' : `${r.rank}th`;
      const isDNF = r.finishTime == null;
      if (!isDNF && (r.rank === 1 || r.rank === 2)) {
        const medal = el('img', 'medal', row);
        medal.src = r.rank === 1 ? 'assets/ui/medal-1st.png' : 'assets/ui/medal-2nd.png';
        medal.alt = r.rank === 1 ? '1st place medal' : '2nd place medal';
        // Load failure must not break the row layout — just hide the broken image.
        medal.onerror = () => {
          medal.onerror = null;
          medal.style.display = 'none';
        };
      }
      const colorHex = typeof r.color === 'number' ? `#${r.color.toString(16).padStart(6, '0')}` : (r.color || '#fff');
      const dot = el('div', 'dot', row);
      dot.style.background = colorHex;
      const name = el('div', 'name', row);
      name.textContent = r.name;
      const time = el('div', 'time', row);
      // valueText: 1분 30초 주행은 시간 대신 거리를 보여준다.
      time.textContent = r.valueText || (r.finishTime != null ? fmtTime(r.finishTime) : 'DNF');
    });
  }

  hideResults() {
    this.resultsEl.style.display = 'none';
  }

  // 결과 화면 자동 복귀까지 남은 시간(초). null/NaN이면 자리만 남기고 감춘다.
  // display:none이 아니라 visibility를 쓰는 이유: 패널 높이가 튀어 결과 행이 위아래로 흔들린다.
  setResultsTimeout(sec) {
    const e = this.resultsTimeoutEl;
    if (!e) return;
    if (sec == null || !isFinite(sec)) { e.style.visibility = 'hidden'; return; }
    const n = Math.max(0, Math.ceil(sec));
    e.textContent = `${n}초 후 타이틀로 돌아갑니다`;
    e.classList.toggle('urgent', n <= 5);
    e.style.visibility = '';
  }

  // 토스트 표시(2.0초). kind: '획득' | '사용'
  _showToast(i, itemKey, kind) {
    const t = this.toasts && this.toasts[i];
    const info = ITEM_INFO[itemKey];
    if (!t || !info) return;
    t.icon.style.color = info.color;
    t.icon.innerHTML = itemIconSVG(itemKey, 21);
    t.text.textContent = `${info.name} ${kind}`;
    t.sub.textContent = kind === '사용' ? info.short : '';
    t.el.style.borderLeftColor = info.color;
    t.text.style.color = info.color;
    t.el.classList.add('show');
    t.until = (typeof performance !== 'undefined' ? performance.now() : Date.now()) + 2000;
  }

  // 토스트 위치(분할 여부에 따라 좌/우 절반 안쪽)와 만료를 갱신한다.
  _updateToasts(isSplit, visible) {
    if (!this.toasts) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.toasts.forEach((t, i) => {
      if (!visible || now > t.until) t.el.classList.remove('show');
      t.el.style.top = '86px';
      if (isSplit) {
        // 각 반쪽의 가운데 위. 25% / 75% 지점에서 자기 폭의 절반만큼 당긴다.
        t.el.style.left = i === 0 ? '25%' : '75%';
        t.el.style.right = 'auto';
        t.el.style.transform = t.el.classList.contains('show')
          ? 'translateX(-50%)' : 'translateX(-50%) translateY(-6px) scale(0.96)';
      } else {
        // 한 화면일 때는 각자 자기 쪽 가장자리에 붙인다(HUD 패널과 같은 편).
        t.el.style.left = i === 0 ? '18px' : 'auto';
        t.el.style.right = i === 0 ? 'auto' : '18px';
        t.el.style.transform = t.el.classList.contains('show')
          ? 'none' : 'translateY(-6px) scale(0.96)';
      }
    });
  }

  showTitle(visible) {
    this.titleEl.style.display = visible ? 'flex' : 'none';
  }

  setPadCount(n) {
    this.padCountEl.textContent = `연결된 게임패드: ${n}`;
  }

  // label: 타이틀 모드 항목 문구. items: 아이템전이면 아이템 안내 카드를 보여준다.
  setModeInfo({ label, items } = {}) {
    this.titleModeName.textContent = label || '';
    this.titleModeName.classList.toggle('long', this.titleModeName.textContent.length > 18);
    this.gestureEl.lastElementChild.hidden = !items;
  }

  // 맵 고정 중이면 좌우 화살표 대신 자물쇠를 보여준다.
  setMapLocked(locked) {
    this.mapSelectEl.classList.toggle('locked', locked);
  }

  // 카메라 2대로 2인전에 잠기면 모드 좌우 화살표 대신 자물쇠를 보여준다.
  setModeLocked(locked) {
    this.modeSelectEl.classList.toggle('locked', locked);
  }

  setMapInfo({ name, difficulty } = {}) {
    this._mapName = name || '';
    this.titleMapName.textContent = this._mapName;
    const d = Math.max(1, Math.min(3, Math.round(difficulty) || 1));
    if (this.mapDifficultyEl) this.mapDifficultyEl.textContent = '★'.repeat(d) + '☆'.repeat(3 - d);
    this.mapBadgeEl.textContent = this._mapName;   // 레이스 중 상단 배지
  }
}
