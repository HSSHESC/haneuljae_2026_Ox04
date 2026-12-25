// src/main.js — 통합: 에셋 부팅 / 씬·렌더러 / 맵 선택 / 상태머신 / 루프.
// 모듈 간 조립은 전부 여기서. 각 모듈은 서로를 import하지 않는다(three와 데이터 모듈 tracks.js 제외).
import * as THREE from 'three';
import { TRACKS } from './tracks.js';
import { loadAssets } from './assets.js';
import { Track } from './track.js';
import { Kart, collideKarts } from './kart.js';
import { BoostTrail } from './boostTrail.js';
import { InputManager } from './input.js';
import { SplitView } from './view.js';
import { ItemSystem } from './items.js';
import { HUD } from './hud.js';
import { AudioEngine } from './audio.js';
import { SettingsMenu } from './settings.js';
import { askNameAndSubmit } from './leaderboard.js';

const SKY_COLOR = 0x8fc4ee;
const KART_COLORS = [0xe03a3a, 0x3a72e0];
const KART_NAMES = ['P1 RED', 'P2 BLUE'];
const KART_MODEL_KEYS = ['red', 'blue'];   // assets.karts 의 슬롯 (P0=빨강, P1=파랑)
const COUNTDOWN_LENGTH = 4; // 3 → 2 → 1 → GO! (각 1초)
const FINISH_FORCE_TIMEOUT = 15; // 첫 완주자 이후 나머지를 강제 DNF 처리하기까지 대기 시간(초)
const RESULT_TIMEOUT = 30; // 결과 화면 자동 복귀(초). 손 제스처만으로 조작할 때 결과 화면에 갇히는 것을 막는다.

// 게임 모드. 타임어택/1분 30초 주행은 1인 전용이고 아이템·견인 없이 달린다. record 모드는 맵이 고정되고
// 끝나면 이름을 받아 리더보드에 올린다. 나머지는 맵을 자유롭게 고르고 결과 화면에 표시만 한다.
const MODES = [
  { key: 'item',  type: 'item', players: 2, label: '아이템전 · 2인' },
  { key: 'time',  type: 'time', players: 1, label: '타임어택 · 1인 (자유맵, 기록X)' },
  { key: 'dist',  type: 'dist', players: 1, label: '1분 30초 주행 · 1인 (자유맵, 기록X)' },
  { key: 'time1', type: 'time', players: 1, label: '타임어택 · 1인 (기록)', record: true },
  { key: 'dist1', type: 'dist', players: 1, label: '1분 30초 주행 · 1인 (기록)', record: true },
];
const MODE_STORAGE_KEY = 'kart-play-mode';
const RECORD_LAPS = 3;      // 타임어택 랩 수 (설정의 랩 수와 무관)
const DIST_LIMIT = 90;      // 1분 30초 주행 제한 시간(초)
// record 모드 맵을 고정하려면 tracks.js 의 id 를 넣는다. null 이면 타이틀에서 고른 맵으로 달린다.
const RECORD_TRACK_ID = 'harbor-viaduct';
const DUO_TRACK_ID = 'green-circuit';   // 2인전 기본 맵. 다른 모드에서 2인전으로 오면 이 맵으로 바뀐다

const MAP_STORAGE_KEY = 'kart-map';
const MAP_HOLD_ON = 0.5;        // 이 값을 넘으면 "기울인 상태"로 본다
const MAP_HOLD_OFF = 0.3;       // 여기까지 돌아와야 놓은 것으로 본다(히스테리시스)
// 유지하는 동안 한 칸 넘어가는 간격(초). 첫 입력은 즉시 1회, 그 뒤로 칸마다 짧아져 최소 간격에 멈춘다.
const MAP_HOLD_START = 0.6;     // 0.60 → 0.45 → 0.34 → 0.25 → 0.20 → 0.20 …
const MAP_HOLD_DECAY = 0.75;
const MAP_HOLD_MIN = 0.2;
// 아날로그 조향이 이 시간 안에 되돌아오면 "놓았다 다시 기울였다"가 아니라 "계속 유지 중"으로 본다.
// handsteer는 스무딩 없이 매 프레임 steer를 새로 만들기 때문에(양손 검출이 한 번만 실패해도 0)
// 이 유예가 없으면 검출 흔들림만큼 즉시 전환이 되살아나 초당 여러 칸이 넘어간다.
// 상한은 "일부러 놓았다 다시 누르는" 최단 간격(≈0.3s)보다 확실히 작아야 한다.
const MAP_RESUME_GRACE = 0.15;
// 십자키는 유지 상태를 직접 볼 수 없어 getMenuInput() 엣지 간격으로 역산한다.
// 아래 두 값은 input.js의 메뉴 리피트 상수와 반드시 같아야 한다(§B-5: 최초 1회 + 0.35s 후 0.13s 간격).
// input.js는 dt를 누적해 임계를 넘는 첫 프레임에 엣지를 내므로, 실제 엣지 간격은
// 임계값 이상 "임계값 + 그 프레임의 dt" 미만이다. 판정 창을 고정 상수로 두면 특정 프레임레이트
// (예: 31fps → 0.13+0.032 = 0.162s)에서 리피트가 창 밖으로 나가 연타로 오인된다.
const MENU_REPEAT_DELAY = 0.35; // input.js MENU_REPEAT_DELAY
const MENU_REPEAT_RATE = 0.13;  // input.js MENU_REPEAT_RATE
const DT_CAP = 0.05;            // 루프가 dt에 거는 상한 — 리피트 엣지가 늦어질 수 있는 최대폭
const MENU_EDGE_IDLE = 9;       // "직전 엣지 없음"을 뜻하는 충분히 큰 경과 시간(초)

// ───────────────────────────────── 렌더러 / 씬 ─────────────────────────────────

const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
// 화면 배율(예: 125%)만큼 크게 그리지 않는다. 내장 GPU(UHD 620)에서 2인 분할 화면을 그리다 Chrome GPU
// 프로세스가 멈춰 화면이 하얘지는 일이 있어, 그리는 픽셀 수와 그림자 비용을 줄였다.
const MAX_PIXEL_RATIO = 1;
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;   // PCFSoft 보다 샘플이 적다
renderer.setClearColor(SKY_COLOR, 1);

const scene = new THREE.Scene();
scene.background = new THREE.Color(SKY_COLOR);
scene.fog = new THREE.Fog(SKY_COLOR, 190, 620);

// 햇빛(그림자) + 하늘/땅 앰비언트. 세기/색은 맵 테마에 맞춰 applyTheme()가 조정한다.
const sun = new THREE.DirectionalLight(0xfff4e0, 2.1);
sun.position.set(120, 180, 60);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 20;
sun.shadow.camera.far = 520;
sun.shadow.camera.left = -160;
sun.shadow.camera.right = 160;
sun.shadow.camera.top = 160;
sun.shadow.camera.bottom = -160;
sun.shadow.bias = -0.0008;
sun.shadow.normalBias = 0.05;
scene.add(sun);
scene.add(sun.target);

const hemi = new THREE.HemisphereLight(0xbfe0ff, 0x3f6b33, 1.15);
const ambient = new THREE.AmbientLight(0xffffff, 0.25);
scene.add(hemi);
scene.add(ambient);

const SUN_BASE = 2.1;
const HEMI_BASE = 1.15;
const AMBIENT_BASE = 0.25;

// ───────────────────────────────── 오디오 (에셋보다 먼저 필요) ─────────────────────────────────
// assets.js가 OGG를 디코드하려면 AudioContext가 필요하므로 AudioEngine을 가장 먼저 만든다.
const audio = new AudioEngine();

function unlockAudio() {
  audio.unlock();
  window.removeEventListener('pointerdown', unlockAudio);
  window.removeEventListener('keydown', unlockAudio);
}
window.addEventListener('pointerdown', unlockAudio);
window.addEventListener('keydown', unlockAudio);

// ───────────────────────────────── 상태 ─────────────────────────────────

/** @type {any} */ let assets = null;
/** @type {Track|null} */ let track = null;
/** @type {ItemSystem|null} */ let itemSystem = null;
/** @type {Kart[]} */ let karts = [];
/** @type {InputManager} */ let inputManager = null;
/** @type {SplitView} */ let splitView = null;
/** @type {HUD} */ let hud = null;
/** @type {SettingsMenu} */ let settingsMenu = null;

let laps = 3;
let sensitivity = 1.0;
let splitMode = 'auto';      // 설정의 화면 분할 값. 1인 모드에서는 무시하고 한 화면.

let modeIndex = 0;
let titleFocus = 0;          // 0 = 모드, 1 = 맵. 타이틀 진입 시 모드
let camLock = false;         // 카메라 2대가 연결돼 2인전으로 잠긴 상태
let distFinal = null;        // 1분 30초 주행 종료 순간의 카트별 coursePos (종료 전 null)

let state = 'title';       // 'title' | 'countdown' | 'race' | 'entry'(기록 이름 입력) | 'finished'
let countdownTimer = 0;
let lastCountdownNum = null;
let raceTime = 0;
let padCount = -1;
let finishForceTimer = null; // 첫 완주자 발생 후 카운트다운(초); null이면 미시작
let resultTimer = null;      // 결과 화면 자동 복귀 카운트다운(초); null이면 비무장
let prev = [];               // 효과음 edge 검출용 직전 프레임 스냅샷

let mapIndex = 0;
let mapSteerLatch = 0;       // 0 | -1 | 1 — 아날로그 조향 유지 래치(히스테리시스)
let mapHoldDir = 0;          // 케이던스가 붙어 있는 방향(신호가 끊겨도 남는다)
let mapHoldTimer = 0;        // 마지막 반영 이후 경과(초)
let mapHoldWait = MAP_HOLD_START;   // 다음 칸까지의 간격(초). 유지하는 동안 점점 짧아진다
let mapIdleTimer = MENU_EDGE_IDLE;  // 그 방향 신호가 끊긴 뒤 경과(초)
let mapEdgeSince = MENU_EDGE_IDLE;  // 마지막 메뉴 엣지 이후 경과(초)
let mapPendingDir = 0;       // 리피트 첫 타인지 연타인지 판정을 미뤄 둔 엣지 방향(0 = 없음)
let mapPendingTimer = 0;     // 그 판정 유예 잔여(초)
const RESULT_ITEMS = 2;      // 재시작 / 타이틀로
let resultFocus = 0;         // 0 = 재시작, 1 = 타이틀로

let mapPreviewTimer = null;         // 타이틀 배경 프리뷰 재구축 디바운스 타이머
const MAP_PREVIEW_DEBOUNCE = 300;   // ms — 빠르게 넘기는 중(0.25초 이하)에 씬을 재구축해 끊기지 않도록

const BOOST_PAD_COOLDOWN = 1.5;     // 초 — 카트×패드 조합별 재발동 대기시간
let boostPadCooldowns = new Map();  // key: `${kartIndex}_${padIndex}` -> 남은 쿨다운(초). 맵 재구축 시 초기화(buildTrack).

let lastSwitchSoundTime = -Infinity; // 설정 슬라이더 onChange 스로틀용
const SWITCH_SOUND_THROTTLE = 150;   // ms

const _tmpV = new THREE.Vector3();   // respawnKartsAtSpawns()의 heading 계산용 스크래치

// ───────────────────────────────── 로딩 오버레이 ─────────────────────────────────

const loaderEl = document.getElementById('boot-loader');
const loaderFill = document.getElementById('boot-bar-fill');
const loaderText = document.getElementById('boot-status');

function setLoaderProgress(done, total) {
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  if (loaderFill) loaderFill.style.width = `${pct}%`;
  if (loaderText) loaderText.textContent = `에셋 로딩 중… ${pct}% (${done}/${total})`;
}

function hideLoader() {
  if (!loaderEl) return;
  loaderEl.style.opacity = '0';
  setTimeout(() => { if (loaderEl.parentNode) loaderEl.parentNode.removeChild(loaderEl); }, 400);
}

// ───────────────────────────────── 맵 선택 ─────────────────────────────────

function loadMapIndex() {
  try {
    const raw = localStorage.getItem(MAP_STORAGE_KEY);
    if (raw === null) return 0;
    const byId = TRACKS.findIndex((t) => t.id === raw);
    if (byId >= 0) return byId;
    const n = Number(raw); // 과거 저장 형식(인덱스)도 받아준다
    if (Number.isInteger(n) && n >= 0 && n < TRACKS.length) return n;
  } catch (e) { /* 프라이빗 모드 등 — 기본값 */ }
  return 0;
}

function saveMapIndex() {
  try { localStorage.setItem(MAP_STORAGE_KEY, TRACKS[mapIndex].id); } catch (e) { /* 무시 */ }
}

function setMapIndex(i, announce) {
  mapIndex = ((i % TRACKS.length) + TRACKS.length) % TRACKS.length;
  saveMapIndex();
  if (hud) hud.setMapInfo({ name: TRACKS[mapIndex].name, difficulty: TRACKS[mapIndex].difficulty ?? 1 });
  if (announce) {
    audio.play('menu');
    scheduleMapPreview();
  }
}

// 타이틀 배경 프리뷰: 맵을 연타하며 넘기는 동안 매번 트랙(씬)을 재구축하면 무겁다.
// 300ms 동안 추가 변경이 없을 때만 실제로 배경을 선택된 맵으로 재구축한다.
function scheduleMapPreview() {
  if (mapPreviewTimer !== null) clearTimeout(mapPreviewTimer);
  mapPreviewTimer = setTimeout(() => {
    mapPreviewTimer = null;
    if (state !== 'title') return; // 타이머 도착 전 Start 등으로 상태가 바뀌었으면 무시
    buildTrack(TRACKS[mapIndex]);
    respawnKartsAtSpawns(); // 카트는 재생성하지 않고 새 트랙 기준 스폰 위치만 갱신
  }, MAP_PREVIEW_DEBOUNCE);
}

function cancelMapPreview() {
  if (mapPreviewTimer !== null) { clearTimeout(mapPreviewTimer); mapPreviewTimer = null; }
}

// 포커스가 있는 항목(모드 / 맵)을 한 칸 바꾼다.
function stepTitleItem(dir) {
  if (titleFocus === 0) { if (lockedModeIndex() < 0) setModeIndex(modeIndex + dir, true); }
  else setMapIndex(mapIndex + dir, true);
}

// 한 칸 반영. continuation=false면 "새 입력"이라 즉시 1칸 + 케이던스 재시작,
// true면 "누르고 있는 중"이라 점점 빨라지는 케이던스에만 맡긴다.
// 프레임 시간은 mapIdleTimer 아니면 mapHoldTimer 어느 한쪽에 정확히 한 번만 쌓이므로,
// 신호가 잠깐 끊겼다 돌아와도 케이던스는 실제 경과 시간을 그대로 따라간다.
function applyMapStep(dir, continuation, dt) {
  if (!continuation) {
    mapHoldDir = dir;
    mapHoldTimer = 0;
    mapHoldWait = MAP_HOLD_START;
    mapIdleTimer = 0;
    stepTitleItem(dir);
    return;
  }
  mapHoldDir = dir;
  mapHoldTimer += dt + mapIdleTimer;
  mapIdleTimer = 0;
  if (mapHoldTimer >= mapHoldWait) {
    mapHoldTimer -= mapHoldWait;   // = 0 이 아니라 감산 — 케이던스가 프레임마다 밀리지 않는다
    mapHoldWait = Math.max(MAP_HOLD_MIN, mapHoldWait * MAP_HOLD_DECAY);
    stepTitleItem(dir);
  }
}

// 판정을 보류해 둔 엣지가 있으면 "개별 입력이었다"로 확정하고 반영한다.
// 보류분을 그냥 버리면(다른 방향 엣지나 아날로그가 끼어들 때) 누른 입력 한 칸이 통째로 사라진다.
function flushPendingMapStep(dt) {
  if (mapPendingDir === 0) return;
  const dir = mapPendingDir;
  mapPendingDir = 0;
  applyMapStep(dir, false, dt);
}

// 타이틀 모드·맵 선택. 새 입력은 즉시 1칸, 누르고 있는 동안은 점점 빨라지며 넘어간다(MAP_HOLD_*).
// input.js의 메뉴 리피트(0.35s 후 0.13s)를 그대로 쓰면 손으로 핸들을 기울인 채 두었을 때
// 맵이 초당 7칸씩 넘어간다. 그래서 유지 상태를 여기서 직접 잰다.
//  - steerRaw: P0/P1 raw steer 중 절댓값이 큰 쪽(감도 배율을 타지 않은 값 — 설정 감도와 무관하게 동일 동작)
//  - edgeDir : getMenuInput()의 left/right 엣지(패드 십자키처럼 유지 상태를 알 수 없는 소스용)
//
// 두 소스는 "유지 중인가"를 아는 방법이 달라 판정도 따로 한다.
//  · 아날로그(손 조향·좌스틱·키보드): 래치가 0으로 풀린 시간이 MAP_RESUME_GRACE 미만이면 유지로 본다.
//    한 프레임짜리 검출 끊김을 '새로 기울였다'로 받으면 즉시 전환 분기가 게이트를 통째로 우회한다.
//  · 엣지(십자키): 엣지 간격으로 리피트를 역산한다. `0.13 + dt` 이하 = 리피트 확정(유지),
//    `[0.35, 0.35 + dt]` = 리피트 첫 타와 연타가 겹치는 구간이라 둘째 리피트가 올 때까지 판정 보류,
//    그 밖 = 연타 확정이라 즉시 반영. 이 구분이 없으면 눌렀다 뗀 개별 입력까지 초당 1칸으로 묶인다.
//    두 상한이 dt에 비례하는 이유는 위 상수 주석 참조.
function updateMapSelect(dt, steerRaw, edgeDir) {
  const s = steerRaw || 0;
  if (Math.abs(s) > MAP_HOLD_ON) mapSteerLatch = s > 0 ? 1 : -1;   // 방향 전환은 중립을 거치지 않아도 인정(A↔D)
  else if (Math.abs(s) < MAP_HOLD_OFF) mapSteerLatch = 0;

  mapEdgeSince += dt;

  if (mapSteerLatch !== 0) {
    // 같은 스틱/키가 만드는 메뉴 엣지는 여기서 무시한다(한 입력에 두 칸 방지).
    // 엣지 시계를 비워 두므로, 스틱을 놓은 직후의 십자키 입력은 '새 입력'으로 즉시 반영된다
    // (아날로그 유지가 십자키를 1초 먹통으로 만들지 않는다).
    mapEdgeSince = MENU_EDGE_IDLE;
    flushPendingMapStep(dt);   // 십자키에서 보류 중이던 칸은 별개 입력이다 — 삼키지 않는다
    // 방향 반전(-1↔+1)은 언제나 즉시. 같은 방향은 끊김이 짧았을 때만 유지로 본다.
    const held = mapSteerLatch === mapHoldDir && mapIdleTimer <= MAP_RESUME_GRACE;
    applyMapStep(mapSteerLatch, held, dt);
    return;
  }

  if (edgeDir !== 0) {
    const gap = mapEdgeSince;
    mapEdgeSince = 0;
    if (gap <= MENU_REPEAT_RATE + dt) {          // 사람이 낼 수 없는 간격 → 리피트 = 누르고 있는 중
      if (mapPendingDir === edgeDir) mapPendingDir = 0;  // 보류분은 이 리피트의 첫 타였다 → 취소
      else flushPendingMapStep(dt);              // 다른 입력이었으므로 삼키지 않고 반영
      applyMapStep(edgeDir, edgeDir === mapHoldDir, dt);
      return;
    }
    if (edgeDir === mapHoldDir && gap >= MENU_REPEAT_DELAY - 1e-6 && gap <= MENU_REPEAT_DELAY + dt) {
      mapPendingDir = edgeDir;                   // 리피트 첫 타인지 연타인지 아직 모른다
      mapPendingTimer = MENU_REPEAT_RATE + DT_CAP;  // 둘째 리피트는 늦어도 이 안에 온다
      mapIdleTimer += dt;
      return;
    }
    flushPendingMapStep(dt);
    applyMapStep(edgeDir, false, dt);            // 연타 확정 → 즉시 1칸
    return;
  }

  if (mapPendingDir !== 0) {
    mapPendingTimer -= dt;
    if (mapPendingTimer <= 0) {                  // 둘째 리피트가 오지 않았다 → 개별 입력이었다
      flushPendingMapStep(dt);
      return;
    }
  }
  mapIdleTimer += dt;
}

// ───────────────────────────────── 게임 모드 ─────────────────────────────────

const mode = () => MODES[modeIndex];

// 이번 레이스의 랩 수. 1분 30초 주행은 랩으로 끝나지 않는다(Kart 완주 판정 lap > totalLaps 가 성립하지 않음).
function raceLaps() {
  const t = mode().type;
  return t === 'time' ? RECORD_LAPS : t === 'dist' ? Infinity : laps;
}

// 기록 모드 맵 고정이 걸려 있으면 그 맵 인덱스, 아니면 -1.
function lockedTrackIndex() {
  if (!mode().record || !RECORD_TRACK_ID) return -1;
  return TRACKS.findIndex((t) => t.id === RECORD_TRACK_ID);
}

// 카메라 2대가 연결돼 있으면 2인전만 고를 수 있다. 잠겨 있으면 그 모드 인덱스, 아니면 -1.
function lockedModeIndex() {
  return camLock ? MODES.findIndex((m) => m.players === 2) : -1;
}

function duoTrackIndex() {
  return TRACKS.findIndex((t) => t.id === DUO_TRACK_ID);
}

function loadModeIndex() {
  try {
    const i = MODES.findIndex((m) => m.key === localStorage.getItem(MODE_STORAGE_KEY));
    if (i >= 0) return i;
  } catch (e) { /* 기본값 */ }
  return 0;
}

function applySplitMode() {
  if (splitView) splitView.setMode(mode().players === 1 ? 'single' : splitMode);
}

// 모드를 바꾸면 아이템 on/off, 화면 분할, 카트 수(타이틀 프리뷰)를 같이 맞춘다.
function setModeIndex(i, announce) {
  if (lockedModeIndex() >= 0) i = lockedModeIndex();
  const wasDuo = mode().players === 2;
  modeIndex = ((i % MODES.length) + MODES.length) % MODES.length;
  try { localStorage.setItem(MODE_STORAGE_KEY, mode().key); } catch (e) { /* 무시 */ }
  hud.setModeInfo({ label: mode().label, items: mode().type === 'item' });
  applySplitMode();
  if (track) track.totalLaps = raceLaps();
  if (itemSystem) itemSystem.setEnabled(mode().type === 'item');
  const li = lockedTrackIndex();
  hud.setMapLocked(li >= 0);
  // 맵을 옮길 곳: 기록 모드면 고정 맵, 다른 모드에서 2인전으로 들어왔으면 2인전 기본 맵.
  const target = li >= 0 ? li : mode().players === 2 && !wasDuo ? duoTrackIndex() : -1;
  const moved = target >= 0 && target !== mapIndex;
  if (moved) { cancelMapPreview(); setMapIndex(target, false); buildTrack(TRACKS[mapIndex]); }
  if (track && (moved || karts.length !== mode().players)) buildKarts();
  if (announce) audio.play('menu');
}

// 출발선 기준 중심선 거리(m). 1분 30초 주행이 끝났으면 종료 순간 값으로 고정된다.
function distanceOf(i) {
  const pos = distFinal ? distFinal[i] : karts[i].coursePos;
  return Math.max(0, pos * track.length);
}

const fmtDist = (m) => `${m.toFixed(1)} m`;

// ───────────────────────────────── 씬 구성 (맵 전환) ─────────────────────────────────

// 하늘색 밝기로 조명을 맞춘다 — 나이트 맵이 대낮처럼 보이지 않게.
function applyTheme(theme) {
  const skyHex = theme && theme.sky !== undefined ? theme.sky : SKY_COLOR;
  const sky = new THREE.Color(skyHex);
  renderer.setClearColor(sky, 1);

  const lum = 0.2126 * sky.r + 0.7152 * sky.g + 0.0722 * sky.b;
  const f = THREE.MathUtils.clamp(0.35 + lum * 0.9, 0.35, 1.2);
  sun.intensity = SUN_BASE * f;
  hemi.intensity = HEMI_BASE * f;
  ambient.intensity = AMBIENT_BASE * Math.max(f, 0.7);
  hemi.color.set(theme && theme.fog ? theme.fog.color : skyHex);
  hemi.groundColor.set(theme && theme.groundColor !== undefined ? theme.groundColor : 0x3f6b33);
}

// 맵마다 크기가 달라 그림자 프러스텀을 트랙 범위에 맞춘다(고정 ±160이면 큰 맵에서 잘림).
function fitSunToTrack(def) {
  const cps = def.controlPoints;
  // controlPoints는 [x, z](평면) 또는 [x, y, z](고저차) 두 형식이다 — track.js와 같은
  // 판별(원소 배열 길이)을 쓴다. 이 구분을 안 하면 [x,y,z] 맵에서 y를 z로 오독해
  // 그림자 프러스텀이 통째로 어긋난다(에러 없이 조용히 실패 — alpine-pass 실측 z 17.1m 이탈).
  const dim3 = cps[0].length >= 3;
  const px = (p) => p[0];
  const py = (p) => (dim3 ? p[1] : 0);
  const pz = (p) => (dim3 ? p[2] : p[1]);

  let cx = 0, cz = 0, cy = 0, ymin = Infinity, ymax = -Infinity;
  for (const p of cps) {
    cx += px(p); cz += pz(p); cy += py(p);
    ymin = Math.min(ymin, py(p)); ymax = Math.max(ymax, py(p));
  }
  cx /= cps.length; cz /= cps.length; cy /= cps.length;
  let r = 0;
  for (const p of cps) r = Math.max(r, Math.hypot(px(p) - cx, pz(p) - cz));
  r = THREE.MathUtils.clamp(r + 45, 120, 320);

  // 평면 맵에서는 cy = 0, ymax - ymin = 0 이라 아래 네 줄이 기존과 완전히 동일하다.
  sun.position.set(cx + 120, 180 + cy, cz + 60);
  sun.target.position.set(cx, cy, cz);
  sun.target.updateMatrixWorld();
  const cam = sun.shadow.camera;
  cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r;
  cam.far = 520 + r + (ymax - ymin);
  cam.updateProjectionMatrix();
}

// 기존 트랙/아이템을 정리하고 def로 다시 만든다. 아이템 박스 위치가 트랙에 종속이라
// ItemSystem도 반드시 함께 재생성한다.
function buildTrack(def) {
  if (itemSystem) { itemSystem.dispose(); itemSystem = null; }
  if (track) { track.dispose(scene); track = null; }

  track = new Track(scene, def, assets);   // scene.background/fog는 Track이 테마대로 설정
  track.totalLaps = raceLaps();
  applyTheme(def.theme || {});
  fitSunToTrack(def);
  itemSystem = new ItemSystem(scene, track, assets && assets.items);
  itemSystem.setEnabled(mode().type === 'item');   // 타임어택/1분 30초 주행은 아이템 없음
  boostPadCooldowns.clear(); // 맵 재구축 시 부스트 패드 쿨다운 초기화(패드 배치가 트랙마다 다르므로)
  if (hud) hud.setMapInfo({ name: def.name, difficulty: def.difficulty ?? 1 });
  if (splitView) splitView.setTrackLength(track.length);   // 화면 분할 거리를 중심선으로 잰다
}

function disposeKarts() {
  for (const k of karts) {
    // GLB 사본은 지오메트리/머티리얼을 원본 템플릿과 공유한다 → dispose하면 에셋이 죽는다.
    // 절차 생성 카트만 GPU 리소스를 해제한다(재시작마다 누적되는 것을 막기 위함).
    if (!k.usesSharedModel) {
      k.object3d.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) m.dispose();
        }
      });
    }
    k.trail.dispose();
    scene.remove(k.object3d);
  }
  karts = [];
}

function snapshotKarts() {
  prev = karts.map((k) => ({
    lap: k.lap,
    item: k.item || null,
    boost: k.boostTimer,
    charge: k.cornerCharge,
    spin: k.spinTimer,
    finished: k.finished,
    // kart.js에 아직 없을 수 있는 필드 — 있으면만 추적(존재 가드)
    slip: typeof k.slipTimer === 'number' ? k.slipTimer : 0,
    wallHitImpulse: typeof k.wallHitImpulse === 'number' ? k.wallHitImpulse : 0,
  }));
}

// 출발 그리드 좌우 배정.
// track.getSpawnTransforms 는 col 0 을 +lateral(= 진행방향 기준 화면 오른쪽)에 놓는다.
// 그런데 P0(빨강)은 WASD, P1(파랑)은 방향키 — 키보드에서 WASD가 왼쪽이고 분할화면도
// P0가 왼쪽 반쪽이다. 그리드만 반대라 혼란스러우므로 배정을 뒤집어 P0를 왼쪽에 세운다.
// (track.js 의 그리드 정의는 건드리지 않는다 — 맵 지오메트리 계약이라 그대로 두는 게 맞다.)
const GRID_SLOT = [1, 0];   // 플레이어 i → spawns 인덱스

function buildKarts() {
  disposeKarts();
  const spawns = track.getSpawnTransforms(2);   // 1인이어도 2칸 그리드에서 P1 자리를 쓴다
  karts = Array.from({ length: mode().players }, (_, i) => {
    const model = assets && assets.karts ? assets.karts[KART_MODEL_KEYS[i]] : null;
    const kart = new Kart({
      color: KART_COLORS[i],
      spawn: spawns[GRID_SLOT[i]],
      name: KART_NAMES[i],
      model: model || undefined,   // 없으면 Kart가 절차 생성 메시로 폴백
    });
    kart.usesSharedModel = !!model;
    kart.item = null; // ItemSystem이 관리하는 동적 필드 초기화
    kart.trail = new BoostTrail(i);
    scene.add(kart.object3d, kart.trail.mesh);
    return kart;
  });
  snapshotKarts();
}

// 타이틀 맵 프리뷰 재구축 후용: 카트를 재생성하지 않고(disposeKarts/buildKarts 아님)
// 새 트랙의 스폰 좌표만 기존 카트 오브젝트에 반영한다.
function respawnKartsAtSpawns() {
  if (!track || karts.length === 0) return;
  const spawns = track.getSpawnTransforms(2);   // GRID_SLOT 이 2칸 그리드 기준이다(1인이어도)
  for (let i = 0; i < karts.length; i++) {
    const sp = spawns[GRID_SLOT[i] ?? i];   // 타이틀 프리뷰 재배치도 같은 규칙
    const k = karts[i];
    if (!sp || !k) continue;
    k.object3d.position.copy(sp.position);
    k.object3d.quaternion.copy(sp.quaternion);
    _tmpV.set(0, 0, -1).applyQuaternion(sp.quaternion);
    k.heading = Math.atan2(-_tmpV.x, -_tmpV.z);
    k.speed = 0;
    k.boostTimer = 0;
    k.spinTimer = 0;
  }
  snapshotKarts();
}

function resetItems() {
  if (!itemSystem) return;
  // setEnabled 계약 유지(현재는 항상 true): enabled=false면 박스를 숨긴 채로 되돌린다.
  // 무조건 visible=true로 되돌리면 ItemSystem.update()가 !enabled로 즉시 빠지는 탓에
  // 회전도 부유도 하지 않는 큐브 12개가 노면 위에 얼어붙는다(CONTRACTS.md setEnabled 계약 위반).
  const boxesVisible = itemSystem.enabled !== false;
  for (const box of itemSystem.boxes) {
    box.active = true;
    box.respawnTimer = 0;
    box.mesh.visible = boxesVisible;
    box.mesh.scale.copy(box.baseScale);
  }
  for (const s of itemSystem.shells) scene.remove(s.mesh);
  itemSystem.shells.length = 0;
  for (const b of itemSystem.bananas) scene.remove(b.mesh);
  itemSystem.bananas.length = 0;
  // 물풍선/웅덩이(§F) — items.js가 아직 배열을 노출하지 않는 빌드와도 호환되도록 존재 가드.
  if (Array.isArray(itemSystem.balloons)) {
    for (const b of itemSystem.balloons) scene.remove(b.mesh);
    itemSystem.balloons.length = 0;
  }
  if (Array.isArray(itemSystem.puddles)) {
    for (const p of itemSystem.puddles) {
      scene.remove(p.mesh);
      if (p.mesh.geometry) p.mesh.geometry.dispose();
      if (p.mesh.material) p.mesh.material.dispose();
    }
    itemSystem.puddles.length = 0;
  }
}

// ───────────────────────────────── 설정 반영 ─────────────────────────────────

let appliedQuality = null;

function applyQuality(quality) {
  // 슬라이더(볼륨/감도/랩)는 드래그 중 input마다 onChange를 쏘므로 applySettings가
  // 초당 수십 번 불린다. 아래 scene.traverse + needsUpdate는 전 머티리얼 셰이더
  // 재컴파일을 유발하니, 품질이 실제로 바뀐 경우에만 수행한다.
  if (quality === appliedQuality) return;
  appliedQuality = quality;

  const high = quality !== 'low';
  renderer.shadowMap.enabled = high;
  sun.castShadow = high;
  renderer.setPixelRatio(high ? Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO) : 1);
  // shadowMap.enabled 토글은 이미 컴파일된 머티리얼 재컴파일이 필요하다.
  scene.traverse((o) => {
    if (o.material) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) m.needsUpdate = true;
    }
  });
  // SplitView가 resize 리스너에서 setSize를 담당하므로 픽셀비 변경을 그쪽으로 흘려보낸다.
  window.dispatchEvent(new Event('resize'));
}

function applySettings(s) {
  splitMode = s.splitMode;
  applySplitMode();
  audio.setVolume(s.volume);
  audio.setMix(s);
  sensitivity = s.sensitivity;
  laps = s.laps;
  // Kart의 완주 판정은 track.totalLaps를 읽으므로 설정 랩 수를 여기에 반영한다(아이템전만 해당).
  if (track) track.totalLaps = raceLaps();
  applyQuality(s.quality);
}

// ───────────────────────────────── 상태 전이 ─────────────────────────────────

function startCountdown() {
  buildKarts();
  resetItems();
  boostPadCooldowns.clear(); // 결과 화면에서 같은 맵으로 재시작(buildTrack 미경유) 시 이전 레이스 쿨다운이 남지 않도록
  hud.hideResults();
  resultTimer = null;
  raceTime = 0;
  distFinal = null;
  countdownTimer = COUNTDOWN_LENGTH;
  lastCountdownNum = null;
  finishForceTimer = null;
  state = 'countdown';
  audio.stopEffects();
  audio.setMusic(null);
  audio.play('rev');
}

// 타이틀에서 Start → 선택된 맵을 확정하고(트랙 재생성) 카운트다운 시작.
function startSelectedMap() {
  cancelMapPreview(); // 프리뷰 디바운스가 남아 있다가 뒤늦게 트랙을 다시 갈아치우지 않도록
  const li = lockedTrackIndex();
  if (li >= 0) setMapIndex(li, false);
  buildTrack(TRACKS[mapIndex]);
  startCountdown();
}

function goToTitle() {
  buildKarts();
  resetItems();
  hud.hideResults();
  resultTimer = null;
  hud.setMapInfo({ name: TRACKS[mapIndex].name, difficulty: TRACKS[mapIndex].difficulty ?? 1 });
  // 스틱/키를 꺾은 채로 타이틀에 들어오면 곧바로 맵이 넘어가지 않도록 현재 값으로 래치를 채운다.
  // updateMapSelect가 P0/P1 중 절댓값이 큰 쪽을 보므로 시딩도 같은 규칙을 쓴다.
  const heldA = inputManager ? (inputManager.getPlayerInput(0).steer || 0) : 0;
  const heldB = inputManager ? (inputManager.getPlayerInput(1).steer || 0) : 0;
  const held = Math.abs(heldA) >= Math.abs(heldB) ? heldA : heldB;
  mapSteerLatch = Math.abs(held) > MAP_HOLD_ON ? (held > 0 ? 1 : -1) : 0;
  mapHoldDir = mapSteerLatch;   // 유지 중인 것으로 잡아 둔다 → 첫 전환은 진입 0.6초 뒤(즉시 1칸이 아니다)
  mapHoldTimer = 0;
  mapHoldWait = MAP_HOLD_START;
  mapIdleTimer = 0;
  mapEdgeSince = MENU_EDGE_IDLE;   // 진입 직후의 십자키 입력은 새 입력이다
  mapPendingDir = 0;
  raceTime = 0;
  distFinal = null;
  // 포커스는 모드에 두되, 아이템전을 하고 돌아왔으면 맵에 둔다(부팅 때는 state 가 이미 'title').
  // 손 조작은 W/S 를 낼 수 없어 다른 항목으로는 키보드·패드로만 간다.
  // 카메라 2대로 2인전에 잠겨 있으면 모드를 못 바꾸므로 맵에 둔다.
  titleFocus = camLock || (state !== 'title' && mode().type === 'item') ? 1 : 0;
  state = 'title';
  hud.setTitleFocus(titleFocus);
  audio.stopEffects();
  audio.setMusic('lobby');
}

// ───────────────────────────────── 견인(러버밴딩) ─────────────────────────────────
// 선두와의 실제 거리(m)로 뒤처진 카트의 최고속·가속 배율을 정한다.
// progress = lap + t 이므로 (선두 progress - 내 progress) * track.length 가 곧 뒤처진 거리다.
const CATCHUP_NEAR = 30;    // m — 이 안쪽이면 견인 없음(접전에서는 개입하지 않는다)
const CATCHUP_FAR = 130;    // m — 이 밖이면 최대 배율
const CATCHUP_MAX = 1.25;   // 최고속 배율 상한(38 → 47.5 m/s)

function updateCatchup() {
  if (!track || karts.length < 2 || mode().type !== 'item') return;   // 기록 모드는 견인 없음
  const len = track.length || 1;
  let lead = karts[0];
  for (const k of karts) if (k.progress > lead.progress) lead = k;

  for (const k of karts) {
    if (typeof k.setCatchup !== 'function') continue;   // 절차 폴백 카트 등 미지원 대비
    let factor = 1;
    if (k !== lead && !k.finished) {
      const gap = (lead.progress - k.progress) * len;   // 뒤처진 거리(m)
      const t = THREE.MathUtils.clamp((gap - CATCHUP_NEAR) / (CATCHUP_FAR - CATCHUP_NEAR), 0, 1);
      factor = 1 + (CATCHUP_MAX - 1) * (t * t * (3 - 2 * t));   // smoothstep
    }
    k.setCatchup(factor);
  }
}

// ───────────────────────────────── 순위 / 결과 ─────────────────────────────────

function computeRanks() {
  const order = karts.slice().sort((a, b) => {
    if (a.finished && b.finished) return (a.finishTime ?? 0) - (b.finishTime ?? 0);
    if (a.finished) return -1;
    if (b.finished) return 1;
    // coursePos = 출발선 기준 중심선 진행(바퀴). 1분 30초 주행이 끝났으면 종료 순간 값으로 비교한다.
    const pa = distFinal ? distFinal[karts.indexOf(a)] : a.coursePos;
    const pb = distFinal ? distFinal[karts.indexOf(b)] : b.coursePos;
    return pb - pa;
  });
  order.forEach((k, i) => { k.rank = i + 1; });
}

function finishRace() {
  state = 'finished';
  if (mode().type === 'dist') audio.play('finish');
  audio.play('cheer');
  audio.setMusic('podium');
  const m = mode();
  computeRanks();   // 1분 30초 주행은 distFinal 기준 순위로 다시 매긴다
  hud.showResults(karts.map((k, i) => ({
    name: k.name,
    color: k.color,
    finishTime: k.finished ? k.finishTime : null,
    rank: k.rank,
    valueText: m.type === 'dist' ? fmtDist(distanceOf(i)) : undefined,
  })));

  // 1인 기록 모드: 이름 입력창을 먼저 띄우고, 닫히면 결과 화면 조작으로 넘어간다.
  if (m.record) {
    const value = m.type === 'time' ? karts[0].finishTime : Math.round(distanceOf(0) * 10) / 10;
    if (value != null) {
      state = 'entry';
      resultTimer = null;
      hud.setResultsTimeout(null);
      askNameAndSubmit({
        title: `${m.type === 'time' ? `타임어택 ${RECORD_LAPS}바퀴` : '1분 30초 주행'} · ${track.name}`,
        valueText: m.type === 'time' ? fmtRaceTime(value) : fmtDist(value),
        rec: { mode: m.type, track: track.id, trackName: track.name, value },
      }).then(() => { if (state === 'entry') armResultTimeout(); });
      return;
    }
  }
  armResultTimeout();
}

// 결과 화면 자동 복귀 무장. 첫 프레임에 30이 바로 찍히도록 여기서 한 번 그린다.
function armResultTimeout() {
  state = 'finished';
  resultTimer = RESULT_TIMEOUT;
  hud.setResultsTimeout(RESULT_TIMEOUT);
}

// hud.js 의 결과 시간 표기와 같은 형식 (m:ss.ss)
function fmtRaceTime(sec) {
  const mm = Math.floor(sec / 60);
  return `${mm}:${(sec - mm * 60).toFixed(2).padStart(5, '0')}`;
}

// ───────────────────────────────── 입력 어댑터 ─────────────────────────────────

// 조향 감도만 곱해서 넘긴다. (나머지 필드는 InputManager 반환 그대로)
function playerInput(i) {
  const raw = inputManager.getPlayerInput(i);
  return {
    throttle: raw.throttle,
    brake: raw.brake,
    steer: THREE.MathUtils.clamp(raw.steer * sensitivity, -1, 1),
    drift: raw.drift,
    useItem: raw.useItem,
  };
}

const EMPTY_INPUT = { throttle: 0, brake: 0, steer: 0, drift: false, useItem: false };

// ───────────────────────────────── 이벤트 사운드 ─────────────────────────────────

function playEventSounds() {
  for (let i = 0; i < karts.length; i++) {
    const k = karts[i];
    const p = prev[i];
    if (!p) continue;
    if ((k.item || null) && !p.item) audio.play('pickup');
    if (k.boostTimer > 0 && p.boost <= 0 && !p.usedMushroom) audio.play('boost');
    if (k.cornerCharge > p.charge) audio.play('charge' + k.cornerCharge);
    if (k.spinTimer > 0 && p.spin <= 0) {
      audio.play('hit');
      inputManager.rumble(i, 0.75, 0.5, 250);
    }
    // 물풍선 직격/웅덩이 통과(applySlip) — 스핀과 달리 조작은 살아 있지만 조향 권한이 55% 줄어든다.
    if (typeof k.slipTimer === 'number' && k.slipTimer > 0 && !(p.slip > 0)) {
      audio.play('slip');
      inputManager.rumble(i, 0.35, 0.6, 400);
    }
    if (k.lap > p.lap && k.lap <= raceLaps()) audio.play(k.lap === raceLaps() ? 'last' : 'lap');
    if (k.finished && !p.finished) audio.play('finish');
    // kart.wallHitImpulse(존재 시) — 벽 충돌 순간에 짧은 러블을 연동한다(존재 가드).
    if (typeof k.wallHitImpulse === 'number' && k.wallHitImpulse > 0 && !(p.wallHitImpulse > 0)) {
      audio.play('wall');
      inputManager.rumble(i, 0.4, 0.25, 120);
    }
  }
  snapshotKarts();
}

// ───────────────────────────────── 부스트 패드 ─────────────────────────────────
// 확정 계약: track.boostPads = [{ position: THREE.Vector3, radius: number }] (CONTRACTS.md track 절).
// def.boostPads가 없는 맵은 빈 배열이고, dispose() 후에도 빈 배열로 리셋되므로
// 아래 존재 가드는 "패드 없는 맵 / 해제된 트랙"을 흡수하기 위한 것이다.

function updateBoostPads(dt) {
  if (!track || !Array.isArray(track.boostPads)) return; // 존재 가드: 배열일 때만 동작

  // 쿨다운 감쇠 — 만료된 항목은 정리해서 Map이 계속 자라지 않게 한다.
  for (const [key, remaining] of boostPadCooldowns) {
    const next = remaining - dt;
    if (next <= 0) boostPadCooldowns.delete(key);
    else boostPadCooldowns.set(key, next);
  }

  for (let i = 0; i < karts.length; i++) {
    const k = karts[i];
    for (let j = 0; j < track.boostPads.length; j++) {
      const pad = track.boostPads[j];
      if (!pad || !pad.position) continue;
      const key = `${i}_${j}`;
      if (boostPadCooldowns.has(key)) continue; // 이 카트×패드 조합은 아직 쿨다운 중

      const dx = k.object3d.position.x - pad.position.x;
      const dz = k.object3d.position.z - pad.position.z;
      const radius = typeof pad.radius === 'number' ? pad.radius : 0;
      if (Math.hypot(dx, dz) < radius) {
        if (typeof k.applyBoost === 'function') k.applyBoost(1, 1.2);
        // 'boost' 효과음은 여기서 재생하지 않는다 — playEventSounds()가 boostTimer 상승 에지에서
        // 이미 재생하므로(main.js playEventSounds), 여기서도 재생하면 한 프레임에 중복 재생된다.
        inputManager.rumble(i, 0.7, 0.4, 250);
        boostPadCooldowns.set(key, BOOST_PAD_COOLDOWN);
      }
    }
  }
}

// ───────────────────────────────── 메인 루프 ─────────────────────────────────

let lastTime = performance.now();

function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - lastTime) / 1000;
  lastTime = now;
  if (!isFinite(dt) || dt < 0) dt = 0;
  dt = Math.min(dt, DT_CAP); // 탭 복귀 등 큰 점프 방지 (맵 선택의 리피트 판정 창이 이 상한에 의존한다)

  inputManager.poll(dt);   // 메뉴 입력 리피트 타이밍에 dt가 필요하다

  const inA = playerInput(0);
  const inB = playerInput(1);
  const rawA = inputManager.getPlayerInput(0);
  const rawB = inputManager.getPlayerInput(1);

  // 키보드 Esc는 두 플레이어 슬롯 모두에 pause edge를 찍으므로 OR로 한 번만 처리한다.
  // 패드 Start(버튼9)는 pause 매핑이자 anyStartPressed 소스이기도 하다 — title/finished에서는
  // pause 입력을 무시해 startEdge(시작/재시작)가 항상 우선하도록 한다. 설정은 레이스 중 Esc/마우스로만 연다.
  if ((rawA.pause || rawB.pause) && state !== 'title' && state !== 'finished' && state !== 'entry') {
    settingsMenu.toggle();
    audio.play('menu');
  }
  const paused = settingsMenu.isOpen;

  const n = inputManager.connectedCount();
  if (n !== padCount) { padCount = n; hud.setPadCount(n); }

  const startEdge = inputManager.anyStartPressed() && !paused;
  const backEdge = inputManager.backPressed() && !paused;

  if (!paused) {
    switch (state) {
      case 'title': {
        // 항목 0 = 모드, 1 = 맵. W/S로 항목 이동, A/D(좌스틱·십자키·방향키)로 값 변경, Start/Enter로 시작.
        // 카메라 2대가 연결되면 2인전으로 잠그고 맵을 고르게 한다. 1대로 줄면 잠금을 푼다.
        const lock = inputManager.handCount() >= 2;
        if (lock !== camLock) {
          camLock = lock;
          hud.setModeLocked(lock);
          if (lock) {
            setModeIndex(lockedModeIndex(), false);
            titleFocus = 1;
            hud.setTitleFocus(titleFocus);
            mapPendingDir = 0;
          }
        }
        const menu = typeof inputManager.getMenuInput === 'function' ? inputManager.getMenuInput() : null;
        const edgeDir = menu ? (menu.right ? 1 : menu.left ? -1 : 0) : 0;
        if (menu && (menu.up || menu.down)) {
          titleFocus = (titleFocus + (menu.down ? 1 : -1) + hud.TITLE_ITEMS) % hud.TITLE_ITEMS;
          hud.setTitleFocus(titleFocus);
          mapPendingDir = 0;   // 보류 중이던 칸이 옮겨 간 항목에 반영되지 않게
          audio.play('menu');
        }
        if (titleFocus === 0 || lockedTrackIndex() < 0) {   // 기록 모드 맵 고정 중에는 맵을 바꾸지 않는다
          // P0/P1 어느 쪽 스틱/키로도 고를 수 있게 절댓값이 큰 쪽을 쓴다.
          const sA = rawA.stale ? 0 : rawA.steer || 0, sB = rawB.stale ? 0 : rawB.steer || 0;
          updateMapSelect(dt, Math.abs(sA) >= Math.abs(sB) ? sA : sB, edgeDir);
        }
        if (startEdge) startSelectedMap();
        break;
      }

      case 'countdown': {
        countdownTimer -= dt;
        const num = Math.max(0, Math.ceil(countdownTimer) - 1);
        if (num !== lastCountdownNum) {
          lastCountdownNum = num;
          audio.play(num > 0 ? 'count' : 'go');
        }
        if (countdownTimer <= 0) {
          state = 'race';
          raceTime = 0;
          snapshotKarts();
        }
        break;
      }

      case 'race': {
        raceTime += dt;
        if (mode().type === 'dist' && raceTime >= DIST_LIMIT - 10 && raceTime < DIST_LIMIT &&
            Math.floor(raceTime) !== Math.floor(raceTime - dt)) audio.play('tick');
        const inputs = [inA, inB];
        const before = karts.map((k) => k.coursePos);
        updateCatchup();   // 카트 갱신 전에 이번 프레임 견인 배율을 정한다
        for (let i = 0; i < karts.length; i++) karts[i].update(dt, inputs[i], track, raceTime);
        if (karts.length === 2 && collideKarts(karts[0], karts[1])) audio.play('bump');
        const balloons = itemSystem.balloons.length;
        itemSystem.update(dt, karts);
        if (itemSystem.balloons.length < balloons) audio.play('splash');
        updateBoostPads(dt);
        // 아이템 사용은 main이 중계 (useItem은 edge).
        for (let i = 0; i < karts.length; i++) {
          if (inputs[i].useItem && karts[i].item && !karts[i].finished) {
            // 버섯 전용 터보음에 일반 점화음이 겹치지 않게 한다.
            if (karts[i].item === 'mushroom') prev[i].usedMushroom = true;
            audio.play(karts[i].item);
            itemSystem.use(karts[i], karts);
          }
        }
        computeRanks();
        playEventSounds();
        if (mode().type === 'dist') {
          if (raceTime >= DIST_LIMIT) {
            // 3:00 을 넘긴 프레임에서 끝낸다. 한 프레임(최대 0.05초 ≈ 2m)만큼 더 간 거리는
            // 3:00 시점으로 선형 보간해 덜어낸다 — 기록 해상도가 0.1m 이기 때문.
            const f = dt > 0 ? THREE.MathUtils.clamp((DIST_LIMIT - (raceTime - dt)) / dt, 0, 1) : 1;
            distFinal = karts.map((k, i) => before[i] + (k.coursePos - before[i]) * f);
            raceTime = DIST_LIMIT;
            finishRace();
          }
          break;
        }
        // 상대(들)가 완주하지 않으면(예: 1인 플레이) every(finished)만으로는 결과 화면이 영원히 안 뜬다.
        // 첫 완주자가 나오면 유예시간을 두고, 그 안에 나머지가 완주하지 않으면 강제 종료(DNF)한다.
        if (finishForceTimer === null && karts.some((k) => k.finished)) {
          finishForceTimer = FINISH_FORCE_TIMEOUT;
        }
        if (karts.every((k) => k.finished)) {
          finishRace();
        } else if (finishForceTimer !== null) {
          finishForceTimer -= dt;
          if (finishForceTimer <= 0) finishRace();
        }
        break;
      }

      case 'entry': {
        // 이름 입력 중: 관성 주행만. 키 입력은 입력창이 가로채고, 패드 입력은 여기서 무시한다.
        for (const k of karts) k.update(dt, EMPTY_INPUT, track, raceTime);
        itemSystem.update(dt, karts);
        break;
      }

      case 'finished': {
        // 완주 후에는 조작 불가 상태로 관성 주행만 (raceTime은 정지)
        for (const k of karts) k.update(dt, EMPTY_INPUT, track, raceTime);
        if (karts.length === 2 && collideKarts(karts[0], karts[1])) audio.play('bump');
        const balloons = itemSystem.balloons.length;
        itemSystem.update(dt, karts);
        if (itemSystem.balloons.length < balloons) audio.play('splash');
        // W/S로 항목을 고르고 Start/Enter로 결정. Backspace/B는 항상 타이틀로 가는 지름길.
        {
          const menu = typeof inputManager.getMenuInput === 'function' ? inputManager.getMenuInput() : null;
          if (menu && (menu.up || menu.down)) {
            resultFocus = (resultFocus + (menu.down ? 1 : -1) + RESULT_ITEMS) % RESULT_ITEMS;
            audio.play('menu');
          }
          if (typeof hud.setResultsFocus === 'function') hud.setResultsFocus(resultFocus);
        }
        // Start/Back이 타임아웃보다 먼저 평가된다 — 만료 프레임에 Start가 겹치면 Start가 이긴다.
        if (startEdge) {
          audio.play('menu');
          if (resultFocus === 0) startCountdown(); else goToTitle();
        } else if (backEdge) {
          audio.play('menu'); goToTitle();
        } else if (resultTimer !== null) {
          // 손 제스처로 조작하다 멈춰도 결과 화면에 갇히지 않도록 30초 후 자동으로 타이틀로.
          resultTimer -= dt;
          if (resultTimer <= 0) {
            resultTimer = null;   // 만료 즉시 비무장 — 같은 프레임에 두 번 타지 않는다
            goToTitle();          // state를 'title'로 바꾸므로 다음 프레임은 이 case에 들어오지 않는다
            break;
          }
          if (typeof hud.setResultsTimeout === 'function') hud.setResultsTimeout(resultTimer);
        }
        break;
      }
    }
  }

  computeRanks(); // title/countdown/pause 중에도 HUD 순위 표기를 채워둔다
  audio.setRaceActive(state === 'race' && !paused);
  if (state === 'race') {
    const total = raceLaps();
    const final = mode().type === 'dist' ? raceTime >= DIST_LIMIT - 30
      : total > 1 && karts.some(k => k.lap >= total);
    audio.setMusic(final ? 'final' : 'race');
  }
  audio.update(karts, itemSystem.shells.length > 0);

  const layout = splitView.layout || 'single';
  const isDist = mode().type === 'dist';
  hud.update({
    players: karts.map((k, i) => ({
      lap: k.lap,
      totalLaps: raceLaps(),
      lapText: isDist ? fmtDist(distanceOf(i)) : undefined,
      finished: !!k.finished,   // 화면 위 랩 표시가 '완주!'로 바뀐다
      rank: k.rank || 1,
      item: k.item || null,
      speed: k.speed,
      name: k.name,
      color: k.color,
    })),
    state: state === 'title' ? 'menu' : state === 'entry' ? 'finished' : state,
    countdown: state === 'countdown' ? lastCountdownNum : null,
    raceTime: isDist ? Math.max(0, DIST_LIMIT - raceTime) : raceTime,   // 1분 30초 주행은 남은 시간
    splitLayout: layout,
    distText: isDist ? `${Math.floor(distanceOf(0))} m` : undefined,   // 화면 상단 거리
  });

  if (!paused) {
    for (const k of karts) k.trail.update(dt, k, state === 'race' && k.boostTimer > 0);
  }
  splitView.render(paused ? 0 : dt, karts);
}

// ───────────────────────────────── 부팅 ─────────────────────────────────
// 로딩 오버레이 → loadAssets(onProgress, audio.context) → 모듈 초기화 → 루프.
// 개별 항목 로드 실패는 assets.js가 null로 흡수하므로, 소비 측 폴백에 맡기고 그대로 진행한다.

async function boot() {
  setLoaderProgress(0, 1);
  try {
    assets = await loadAssets(setLoaderProgress, audio.context);
  } catch (err) {
    console.warn('[main] 에셋 로드 전체 실패 — 절차 생성/합성음으로 진행합니다:', err);
    assets = null;
  }

  // 에셋 로드 이후 모듈 초기화 전체를 감싼다 — 여기서 어떤 예외가 나든(모델/설정
  // 초기화 실패 등) 로딩 오버레이를 그대로 두고 오류 메시지를 보여준다. 조용히
  // 죽어서 빈 화면만 남는 상황을 피하기 위함(원칙 3: 조용한 실패를 의심하기).
  try {
    if (assets) {
      audio.provideBuffers({ sfx: assets.sfx, engine: assets.engine, thruster: assets.thruster });
    }

    inputManager = new InputManager();
    splitView = new SplitView(renderer, scene);
    hud = new HUD();
    settingsMenu = new SettingsMenu({
      onChange: (s) => {
        applySettings(s);
        // 슬라이더 드래그 중에는 input마다 onChange가 연사되므로 효과음은 150ms 스로틀.
        const now = performance.now();
        if (now - lastSwitchSoundTime >= SWITCH_SOUND_THROTTLE) {
          lastSwitchSoundTime = now;
          audio.play('menu');
        }
      },
      // SettingsMenu는 "누가 눌렸는지"만 알려달라고 요청한다 → InputManager로 중계.
      onRemapRequest: (onDone) => {
        inputManager.listenForButton((buttonIndex) => {
          // InputManager는 취소 개념이 없어 리스너가 계속 살아 있다. 설정 쪽에서
          // 취소/타임아웃된 리매핑은 onDone이 false를 돌려주므로 매핑을 적용하지 않는다.
          if (onDone(buttonIndex) === false) return;
          // 드리프트가 제거돼 매핑 키에 'drift' 가 없다 — 아이템 버튼을 리매핑한다.
          inputManager.setMapping({ useItem: buttonIndex });
          audio.play('menu');
        });
      },
    });

    applySettings(settingsMenu.settings);   // 초기 반영은 'switch' 음 없이

    modeIndex = loadModeIndex();
    hud.setModeInfo({ label: mode().label, items: mode().type === 'item' });
    applySplitMode();
    mapIndex = loadMapIndex();
    if (lockedTrackIndex() >= 0) mapIndex = lockedTrackIndex();
    else if (mode().players === 2 && duoTrackIndex() >= 0) mapIndex = duoTrackIndex();   // 2인전은 기본 맵으로 켠다
    hud.setMapLocked(lockedTrackIndex() >= 0);
    buildTrack(TRACKS[mapIndex]);
    goToTitle();

    hideLoader();
    lastTime = performance.now();
    requestAnimationFrame(frame);
  } catch (err) {
    console.error('[main] 초기화 실패 — 게임을 시작할 수 없습니다:', err);
    if (loaderText) {
      loaderText.textContent = `초기화 오류: ${err && err.message ? err.message : err}`;
    }
    if (loaderFill) loaderFill.style.background = '#e03a3a';
    // hideLoader()를 호출하지 않는다 — 오버레이가 오류 메시지를 보여준 채로 남는다.
  }
}

boot();
