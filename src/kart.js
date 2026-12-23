// src/kart.js — 아케이드 카트: 물리 + 코너 탈출 부스트 + 랩/진행도 + 저폴리 메시
import * as THREE from 'three';

// ---- 튜닝 상수 ----
const MAX_SPEED = 38;          // m/s 일반 최고속
const BOOST_SPEED = 55;        // m/s 부스트 시 최고속
const ACCEL = 26;              // 기본 가속(저속에서 큼, 커브로 감쇠)
const BRAKE_DECEL = 42;
const COAST_DECEL = 7;         // 스로틀 놓았을 때 자연 감속
const REVERSE_MAX = -10;
const STEER_RATE = 2.6;        // rad/s 기본 조향 속도
const OFFROAD_FACTOR = 0.4;    // 잔디에서 최고속 40%
const WALL_MARGIN = 1.5;       // halfWidth + 1.5 넘으면 벽
const WALL_ALIGN_RATE = 3.0;   // rad/s 접촉 중 heading을 벽 접선으로 정렬하는 최대 각속도
const WALL_SCRAPE_KEEP = 0.88; // 스치는 동안 초당 잔존 속도 비율(≈ -12%/s)
const WALL_IMPACT_MAX = 0.15;  // 접촉 순간 1회 충격 감속 상한(법선 성분 비례)
const WALL_RUMBLE_DUR = 0.25;  // wallHitImpulse가 0으로 감쇠하는 시간(초)

// ---- 코너 탈출 부스트(코너 차지) ----
// 드리프트 미니터보를 대체한다. 전용 버튼이 없고, ‘깨끗하게 꾸준히 꺾고 있는 시간’을
// 누적해 코너를 빠져나오는 순간 자동으로 보상한다. 차지 단위는 시간이 아니라
// ‘steer·초’ — 매 프레임 dt × min(1,|steer|) 을 더하므로, 살짝 꺾는 긴 완만한 코너보다
// 깊게 꺾는 타이트한 코너가 빨리 차오른다.
// 차지는 세 곳에서 보상 없이 무효화된다: spin() / 벽 접촉 / 잔디(offRoad) 이탈.
const CORNER_STEER_ON   = 0.35;                 // 차지 시작 |steerIn| 임계
const CORNER_STEER_OFF  = 0.20;                 // 차지 유지 히스테리시스(미세 흔들림에 끊기지 않게)
const CORNER_MIN_SPEED  = 18;                   // m/s 미만에서는 차지하지 않는다
const CORNER_CHARGE_T   = [0.40, 0.75, 1.20];   // 티어 1/2/3 임계(단위: steer·초)
const CORNER_BOOST_DUR  = [0.35, 0.60, 0.90];   // 티어별 부스트 지속(초), power = 1
const KART_RADIUS = 1.2;
const COLLIDE_LEVEL_DY = 5.0;     // m — 두 카트의 y 차가 이보다 크면 다른 층으로 보고 충돌을 건너뛴다
                                  // (items.js PUDDLE_LEVEL_DY와 동일 임계값)

// ---- 견인(러버밴딩) 공개 계약 ----
// CONTRACTS.md의 Kart 공개 API 목록에는 아직 이 기능의 시그니처·수치가 없다. 계약 본문이
// 이름만 언급하므로(‘부스트/견인 → 경사 배율 → …’), 소비자가 알아야 할 스펙을 여기 명시한다.
//
//   setCatchup(factor)  factor: number, 1 = 견인 없음. 1 미만/NaN/undefined는 1로 클램프된다.
//                       즉시 반영이 아니라 update()에서 CATCHUP_LERP(초당 2.0)로 수렴한다.
//   kart.catchup        현재 적용 중인 배율(읽기 전용). 초기값 1.
//
// 적용 지점 2곳:
//   · topSpeed  — 비부스트 시 ×catchup, 부스트 시 ×(1 + (catchup-1)×CATCHUP_BOOST_SHARE)
//   · ACCEL     — throttle 가속에 ×catchup
// 호출자(main.js updateCatchup)는 선두와의 progress 격차 CATCHUP_NEAR=30m~CATCHUP_FAR=130m를
// smoothstep으로 보간해 최대 CATCHUP_MAX=1.25를 넘긴다.
// ★ 그 결과 CONTRACTS.md ‘게임 상수’의 “최고 속도: 일반 주행 약 38 m/s”는 조건부다 —
//   뒤처진 카트는 부스트 없이 MAX_SPEED×1.25 = 47.5 m/s, 부스트 중에는
//   BOOST_SPEED×(1+0.25×0.4) = 55×1.1 = 60.5 m/s 까지 낼 수 있다(단 SPEED_ABS_MAX=66로 상한).
const CATCHUP_LERP = 2.0;         // 견인 배율이 목표로 수렴하는 속도(초당) — 급변 방지
const CATCHUP_BOOST_SHARE = 0.4;  // 부스트 중에는 견인 효과를 40%만 적용(과속 방지)

// ---- 물풍선(슬립) ----
// slipTimer > 0 인 동안: 조향 권한이 줄고(스핀과 달리 조작은 가능), 요레이트가 슬립각으로
// 크게 변환되어 차체가 게걸음치듯 밀려나가며, 속도가 서서히 빠진다. slipTimer=0이면 아래
// 네 상수 전부가 기존 식과 값 수준으로 동일해지도록 설계되어 있다(steerAuth=1, slipLerp=6, drag 미적용).
const SLIP_STEER_MUL = 0.45;   // 슬립 중 조향 권한
const SLIP_SLIDE     = 0.42;   // 요레이트 -> 슬립각 변환 계수 (s)
const SLIP_LERP      = 2.0;    // 슬립각 수렴 속도 (평상시 6)
const SLIP_DRAG      = 0.90;   // 슬립 중 초당 잔존 속도 비율

// ---- 경사 주행(3D 트랙) ----
// 평면 맵(모든 노면 y=0)에서는 roadGrade가 항상 0이라 아래 상수들이 모두 항등으로 접힌다.
const SLOPE_GRAVITY = 14;      // m/s² 경사 성분 가속(아케이드 과장 ≈1.43g). 15% 경사에서 ±2.07
const SLOPE_TOP_K = 1.2;       // 최고속 보정: 1 - K·grade
const SLOPE_TOP_MIN = 0.75;    // 오르막 최고속 하한(15% 오르막 ×0.82)
const SLOPE_TOP_MAX = 1.15;    // 내리막 최고속 상한
const PITCH_LERP = 8;          // 초당 피치 수렴 속도(노면 y 미세 변동을 흡수)
const SPEED_ABS_MAX = BOOST_SPEED * 1.2;  // 긴 내리막에서 속도 발산 방지 상한

const PROC_WHEEL_RADIUS = 0.32;   // 절차 생성 바퀴 반지름
const MODEL_WHEEL_RADIUS = 0.44;  // Frost 바퀴 반지름(m)

const _v1 = new THREE.Vector3();
const _spinQ = new THREE.Quaternion();
const _AXIS_X = new THREE.Vector3(1, 0, 0);

function buildKartMesh(color) {
  const g = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ color });
  const dark = new THREE.MeshLambertMaterial({ color: 0x222222 });
  const grey = new THREE.MeshLambertMaterial({ color: 0x888888 });

  // 바디: 메인 박스 + 노즈(테이퍼)
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.45, 2.2), mat);
  body.position.y = 0.45;
  body.castShadow = true;
  g.add(body);
  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.3, 0.7), mat);
  nose.position.set(0, 0.42, -1.35);
  nose.castShadow = true;
  g.add(nose);
  // 리어 스포일러
  const wing = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.08, 0.35), mat);
  wing.position.set(0, 0.95, 1.15);
  g.add(wing);
  const wingPostL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.3, 0.08), grey);
  wingPostL.position.set(-0.45, 0.78, 1.15);
  g.add(wingPostL);
  const wingPostR = wingPostL.clone();
  wingPostR.position.x = 0.45;
  g.add(wingPostR);

  // 드라이버: 몸통 + 머리 + 헬멧띠
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.5, 0.45), dark);
  torso.position.set(0, 0.9, 0.25);
  torso.castShadow = true;
  g.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), mat);
  head.position.set(0, 1.32, 0.25);
  head.castShadow = true;
  g.add(head);

  // 바퀴 4개 (앞 2개는 조향 피벗용 그룹)
  const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.28, 10);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheels = [];       // 회전(굴림)용 메시
  const frontPivots = [];  // 조향용 그룹
  const pos = [
    [-0.72, 0.32, -0.85], [0.72, 0.32, -0.85],  // 앞
    [-0.72, 0.32, 0.85], [0.72, 0.32, 0.85],    // 뒤
  ];
  for (let i = 0; i < 4; i++) {
    const w = new THREE.Mesh(wheelGeo, dark);
    w.castShadow = true;
    if (i < 2) {
      const pivot = new THREE.Group();
      pivot.position.set(...pos[i]);
      pivot.add(w);
      g.add(pivot);
      frontPivots.push(pivot);
    } else {
      w.position.set(...pos[i]);
      g.add(w);
    }
    wheels.push(w);
  }
  return { group: g, wheels, wheelBases: wheels.map(() => null), frontPivots };
}

// GLB 카트 모델을 시각 메시로 준비한다.
// - 원본 template은 건드리지 않는다: clone(true)한 사본에서만 노드를 재배치.
// - 바퀴 노드는 로컬 X 스핀, 앞바퀴는 조향 피벗 Group으로 감싸 스핀·조향을 동시 적용.
function prepareKartModel(model) {
  const g = model.clone(true);

  // 바퀴 노드 수집 (이름 기준). 이미 수집된 노드의 자손은 중복 처리하지 않는다.
  const found = [];
  g.traverse((o) => {
    if (!o.name || !/wheel/i.test(o.name)) return;
    for (const f of found) {
      let p = o.parent;
      while (p) { if (p === f) return; p = p.parent; }
    }
    found.push(o);
  });

  const wheels = [];
  const wheelBases = [];
  const frontPivots = [];
  for (const w of found) {
    if (!w.parent) continue;
    if (/front/i.test(w.name)) {
      // 피벗은 위치만 넘겨받고 회전/스케일은 항등 → steer=0일 때 원래 변환과 동일.
      const pivot = new THREE.Group();
      pivot.name = w.name + '-steer';
      pivot.position.copy(w.position);
      w.parent.add(pivot);
      pivot.add(w);                 // 이전 부모에서 자동 제거
      w.position.set(0, 0, 0);
      frontPivots.push(pivot);
    }
    wheels.push(w);
    wheelBases.push(w.quaternion.clone());  // 스핀은 원래 자세 위에 누적
  }

  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });

  return { group: g, wheels, wheelBases, frontPivots };
}

export class Kart {
  constructor({ color, spawn, name, model }) {
    this.name = name;
    this.color = color;

    // model이 있으면 GLB 사본을 시각 메시로 쓰고 절차 생성은 생략.
    const built = model ? prepareKartModel(model) : buildKartMesh(color);
    this._wheels = built.wheels;
    this._wheelBases = built.wheelBases;
    this._frontPivots = built.frontPivots;
    this._wheelRadius = model ? MODEL_WHEEL_RADIUS : PROC_WHEEL_RADIUS;
    this._wheelSpin = 0;

    // 틸트(조향 기울임)용 내부 그룹으로 재구성.
    // 모델 경로에서는 clone 루트를 통째로 틸트 그룹에 넣는다.
    this._tiltGroup = new THREE.Group();
    if (model) {
      this.object3d = new THREE.Group();
      this._tiltGroup.add(built.group);
    } else {
      this.object3d = built.group;
      while (built.group.children.length) this._tiltGroup.add(built.group.children[0]);
    }
    this.object3d.add(this._tiltGroup);

    // 노면 피치를 얹기 위해 오일러 순서를 'YXZ'로 고정한다: R = Ry(yaw)·Rx(pitch)·Rz.
    // quaternion.copy() 보다 반드시 앞에 와야 spawn 자세가 같은 순서로 역해석된다.
    // pitch=0(평면 맵)이면 순수 yaw라 기존 'XYZ'와 완전히 동일한 회전이다.
    this.object3d.rotation.order = 'YXZ';
    this.object3d.position.copy(spawn.position);
    this.object3d.quaternion.copy(spawn.quaternion);
    this.position = this.object3d.position;

    // heading: spawn quaternion에서 추출 (-Z 전방)
    _v1.set(0, 0, -1).applyQuaternion(spawn.quaternion);
    this.heading = Math.atan2(-_v1.x, -_v1.z);

    this.speed = 0;
    // 코너 차지(읽기 전용 공개 필드). driftLevel을 대체한다.
    this.cornerCharge = 0;   // 0|1|2|3 — 현재 차지 티어
    this.chargeRatio = 0;    // 0..1  — _cornerAccum / CORNER_CHARGE_T[2] (HUD 게이지용 연속값)
    this.boostTimer = 0;
    this.spinTimer = 0;
    this.starTimer = 0;
    this.slipTimer = 0;   // 물풍선/웅덩이로 인한 접지력 상실(스핀이 아니라 조향이 둔해지는 것). 읽기 전용 공개 필드.

    // 노면 경사(읽기 전용 공개 필드). 평면 맵에서는 둘 다 항상 0.
    this.roadGrade = 0;   // 카트 heading 기준 노면 기울기 dy/d(수평). + = 오르막
    this.roadY = 0;       // 현재 노면 높이(m)

    // 견인(러버밴딩): 선두와 벌어질수록 최고속/가속이 올라간다.
    // 격차 판정은 두 카트를 다 아는 main이 하고, 여기는 배율만 받아 부드럽게 수렴시킨다.
    this.catchup = 1;        // 현재 적용 중인 배율(읽기 전용, 1 = 견인 없음)
    this._catchupTarget = 1;

    // 벽 슬라이드 상태(외부에서 읽기 전용으로 사용: 럼블/사운드/이펙트)
    this.wallContact = false;   // 이번 프레임에 벽을 긁고 있는가
    this.wallHitImpulse = 0;    // 접촉 순간의 법선 성분 크기(0..1), WALL_RUMBLE_DUR 동안 감쇠

    this.lap = 1;
    this.progress = 1;
    // 출발선 = 0 기준, 중심선을 따라 몇 바퀴 왔는가(소수). 역주행하면 줄어든다. × track.length = m
    this.coursePos = 0;
    this.finished = false;
    this.finishTime = null;

    // 내부 상태
    this._cornerDir = 0;       // -1 | 1 | 0(비차지) — 차지 중인 조향 부호
    this._cornerAccum = 0;     // 누적 steer·초
    this._slip = 0;            // 횡 슬립 각(시각/미끄러짐) — 이제 물풍선 슬립 전용
    this._boostPower = 1;
    this._prevT = null;
    this._crossedStartOnce = false;  // 스폰(출발선 뒤) → 첫 출발선 통과는 랩 증가 없음
    this._spinAngle = 0;
    this._sampleHint = undefined;
    this._pitch = 0;                 // 시각 피치(rad). roadGrade를 PITCH_LERP로 추종
  }

  // 견인 목표 배율 설정(1 = 없음). 즉시 반영이 아니라 update()에서 CATCHUP_LERP로 수렴한다.
  // 전체 계약(적용 지점·실효 최고속)은 파일 상단 '견인 공개 계약' 블록 참조.
  setCatchup(factor) {
    const f = Number(factor);
    this._catchupTarget = Number.isFinite(f) ? Math.max(1, f) : 1;
  }

  applyBoost(power, duration) {
    this._boostPower = Math.max(power, this.boostTimer > 0 ? this._boostPower : 0) || power;
    this.boostTimer = Math.max(this.boostTimer, duration);
  }

  spin() {
    if (this.starTimer > 0) return;
    this.spinTimer = 1;
    this._spinAngle = 0;
    this.speed *= 0.3;
    this._releaseCorner(false);
  }

  setStar(duration) {
    this.starTimer = Math.max(this.starTimer, duration);
  }

  // 물풍선 직격/웅덩이 통과: 접지력 상실. 스타 무적 중에는 spin()과 동일하게 무시한다.
  applySlip(duration) {
    if (this.starTimer > 0) return;
    this.slipTimer = Math.max(this.slipTimer, duration);
  }

  // 코너 차지 해제. reward=true(깨끗한 코너 탈출)일 때만 티어별 부스트를 준다.
  // reward=false는 무효화 경로(스핀/벽/잔디).
  _releaseCorner(reward) {
    if (reward && this.cornerCharge > 0) {
      this.applyBoost(1, CORNER_BOOST_DUR[this.cornerCharge - 1]);
    }
    this._cornerDir = 0;
    this._cornerAccum = 0;
    this.cornerCharge = 0;
    this.chargeRatio = 0;
  }

  update(dt, input, track, raceTime) {
    dt = Math.min(dt, 0.05);

    // 타이머
    if (this.boostTimer > 0) this.boostTimer = Math.max(0, this.boostTimer - dt);
    if (this.starTimer > 0) this.starTimer = Math.max(0, this.starTimer - dt);
    if (this.slipTimer > 0) this.slipTimer = Math.max(0, this.slipTimer - dt);
    if (this.wallHitImpulse > 0) this.wallHitImpulse = Math.max(0, this.wallHitImpulse - dt / WALL_RUMBLE_DUR);
    const slipping = this.slipTimer > 0;

    const controllable = this.spinTimer <= 0 && !this.finished;
    const throttle = controllable ? input.throttle : 0;
    const brake = controllable ? input.brake : 0;
    const steerIn = controllable ? input.steer : 0;

    // ---- 코너 차지 상태기계(드리프트 대체) ----
    // 입력 버튼이 없다. 한 방향으로 임계 이상 꺾고 있는 동안 차오르고, 그 조건이
    // 깨지는 순간(= 코너 탈출)에 보상한다. 조향 부호가 바뀌어도 한 번 탈출로 친다
    // (S자 구간에서 각 코너가 개별로 보상된다).
    const turning = Math.abs(steerIn) > (this._cornerDir ? CORNER_STEER_OFF : CORNER_STEER_ON)
      && this.speed > CORNER_MIN_SPEED
      && (this._cornerDir === 0 || Math.sign(steerIn) === this._cornerDir);
    if (turning) {
      if (this._cornerDir === 0) this._cornerDir = Math.sign(steerIn);
      this._cornerAccum += dt * Math.min(1, Math.abs(steerIn));
      this.cornerCharge =
        this._cornerAccum >= CORNER_CHARGE_T[2] ? 3 :
        this._cornerAccum >= CORNER_CHARGE_T[1] ? 2 :
        this._cornerAccum >= CORNER_CHARGE_T[0] ? 1 : 0;
      this.chargeRatio = Math.min(1, this._cornerAccum / CORNER_CHARGE_T[2]);
    } else if (this._cornerDir !== 0) {
      this._releaseCorner(true);   // 코너 탈출 → 보상
    }

    // ---- 종방향: 부드러운 가속 커브 (최고속 근접 시 가속 감소) ----
    // 견인 배율은 목표로 서서히 수렴시킨다(순위가 바뀔 때 속도가 튀지 않게).
    this.catchup += (this._catchupTarget - this.catchup) * Math.min(1, CATCHUP_LERP * dt);

    const boosting = this.boostTimer > 0;
    let topSpeed = boosting ? BOOST_SPEED * Math.min(1, this._boostPower) : MAX_SPEED;
    // 견인: 뒤처진 카트의 최고속을 올린다. 부스트 중에는 효과를 줄여 상한이 과하게 커지지 않게 한다.
    topSpeed *= boosting ? 1 + (this.catchup - 1) * CATCHUP_BOOST_SHARE : this.catchup;

    // 트랙 샘플
    const s = track.sample(this.position, this._sampleHint);

    // ---- 노면 경사 ----
    // roadDir은 3D 단위 접선(경사 성분 포함)이므로 XZ 길이로 나눠 dy/d(수평)을 얻는다.
    // 스플라인 진행 방향 기준 기울기를 카트 heading 기준으로 부호 정렬(역주행 대응).
    // 평면 맵에서는 roadDir.y === 0 → roadGrade 0 → 아래 보정이 전부 항등이다.
    const rXZ = Math.hypot(s.roadDir.x, s.roadDir.z) || 1;
    const gradeF = s.roadDir.y / rXZ;
    const hfx = -Math.sin(this.heading), hfz = -Math.cos(this.heading); // 전방 f = (-sin h, 0, -cos h)
    const alongSign = (hfx * s.roadDir.x + hfz * s.roadDir.z) < 0 ? -1 : 1;
    this.roadGrade = gradeF * alongSign;
    // 최고속 배율: 오르막에서 낮추고 내리막에서 조금 올린다.
    // 반드시 offRoad 40% 캡 '앞'에 곱한다(계약: offRoad 캡이 마지막에 남아야 한다).
    topSpeed *= THREE.MathUtils.clamp(1 - SLOPE_TOP_K * this.roadGrade, SLOPE_TOP_MIN, SLOPE_TOP_MAX);

    // 노면 종류 배율(지름길 컷 존 = 거친 노면). 일반 노면은 정확히 1이라 기존 맵은 비트 단위 항등.
    // offRoad 40% 캡 '앞'에 곱한다(계약: offRoad 캡이 마지막에 남아야 한다).
    topSpeed *= (s.surfaceFactor !== undefined ? s.surfaceFactor : 1);

    if (s.offRoad) {
      topSpeed *= OFFROAD_FACTOR; // 계약: offRoad면 부스트 중이라도 최고속 40% 제한
      this._releaseCorner(false); // 잔디로 나가면 차지를 날린다(깨끗한 라인만 보상)
    }

    if (boosting) {
      // 부스트: 강제 가속
      this.speed += (topSpeed - this.speed) * Math.min(1, 6 * dt);
    } else if (throttle > 0) {
      const curve = Math.max(0, 1 - Math.max(this.speed, 0) / topSpeed); // 속도 비례 감쇠
      this.speed += ACCEL * this.catchup * throttle * (0.35 + 0.65 * curve) * dt;
      if (this.speed > topSpeed) this.speed += (topSpeed - this.speed) * Math.min(1, 4 * dt);
    }
    if (brake > 0) {
      this.speed -= BRAKE_DECEL * brake * dt;
      if (this.speed < REVERSE_MAX) this.speed = REVERSE_MAX;
    }
    if (throttle <= 0 && brake <= 0) {
      // 자연 감속 (0으로 수렴)
      const d = COAST_DECEL * dt;
      if (this.speed > 0) this.speed = Math.max(0, this.speed - d);
      else this.speed = Math.min(0, this.speed + d);
    }
    if (!boosting && this.speed > topSpeed) {
      this.speed += (topSpeed - this.speed) * Math.min(1, 2.5 * dt); // 잔디 진입 등 초과속 감쇠
    }

    // ---- 경사 중력: 오르막 감속 / 내리막 가속 ----
    // speed 부호와 무관하게 언덕 아래쪽으로 작용한다(후진 중에도 물리적으로 옳다).
    // grade가 0(평면 맵)이면 통째로 건너뛰어 기존 속도 시계열을 비트 단위로 보존한다.
    const slopeAccel = SLOPE_GRAVITY * (this.roadGrade / Math.hypot(1, this.roadGrade));
    if (slopeAccel !== 0) {
      this.speed -= slopeAccel * dt;
      this.speed = THREE.MathUtils.clamp(this.speed, REVERSE_MAX, SPEED_ABS_MAX); // 긴 내리막 발산 방지
    }

    // ---- 조향: 속도 비례 (저속에서 약하고, 고속에서 포화) ----
    const speedFactor = THREE.MathUtils.clamp(Math.abs(this.speed) / 14, 0, 1) *
                        (1 - 0.35 * THREE.MathUtils.clamp((Math.abs(this.speed) - 25) / 30, 0, 1));
    const steer = steerIn;
    // steer > 0 = 오른쪽 입력. Three.js에서 heading(rotation.y) 증가는 (위에서 볼 때)
    // 반시계 = 왼쪽 회전이므로, 오른쪽으로 돌려면 heading을 감소시켜야 한다.
    // 슬립 중에는 조향 권한이 줄어든다(steerAuth<1) — 조작은 살아있지만 둔해진다. slipTimer=0이면 steerAuth=1로
    // 정확히 항등이다.
    const steerAuth = slipping ? SLIP_STEER_MUL : 1;
    const yawRate = -steer * steerAuth * STEER_RATE * speedFactor * Math.sign(this.speed || 1);
    this.heading += yawRate * dt;

    // 슬립(물풍선/웅덩이로 인한 접지력 상실): 진행 방향이 차체 방향보다 덜 꺾인다.
    // 요레이트 크기를 슬립각으로 변환해 차체가 게걸음친다. 드리프트가 사라졌으므로
    // slipTimer = 0 이면 targetSlip은 항상 0 — 사이드슬립은 오직 물풍선으로만 발생한다.
    const targetSlip = slipping ? THREE.MathUtils.clamp(-yawRate * SLIP_SLIDE, -0.5, 0.5) : 0;
    const slipLerp = slipping ? SLIP_LERP : 6;
    this._slip += (targetSlip - this._slip) * Math.min(1, slipLerp * dt);

    // ---- 스핀 ----
    if (this.spinTimer > 0) {
      this.spinTimer = Math.max(0, this.spinTimer - dt);
      this._spinAngle = (1 - this.spinTimer) * Math.PI * 2;
      this.speed *= Math.pow(0.2, dt); // 급감
    }

    // 슬립 중 항력(속도가 서서히 빠진다). slipTimer=0이면 미적용.
    if (slipping) this.speed *= Math.pow(SLIP_DRAG, dt);

    // ---- 이동 ----
    const moveAngle = this.heading + this._slip;
    this.position.x += -Math.sin(moveAngle) * this.speed * dt;
    this.position.z += -Math.cos(moveAngle) * this.speed * dt;

    // ---- 벽 클램프 + 슬라이드 충돌 ----
    // 벽에 부딪히면 멈추는 대신, 속도의 '벽 법선 성분'만 제거하고 '접선 성분'은 남긴다.
    const s2 = track.sample(this.position, this._sampleHint);
    this._sampleHint = s2.index; // track.sample()의 hint는 t(0..1)가 아니라 샘플 인덱스(0..399)
    const limit = s2.halfWidth + WALL_MARGIN;
    if (Math.abs(s2.lateral) > limit) {
      // lateral을 limit로 클램프해 위치 보정. left = (-roadDir.z, 0, roadDir.x) — track.js와 동일 정의이고,
      // 이 벡터가 가리키는 쪽이 +lateral(= 진행방향 기준 오른쪽)이다. 구 주석의 "왼쪽 +"는 오답이었다.
      _v1.set(-s2.roadDir.z, 0, s2.roadDir.x).normalize(); // left 벡터
      const clamped = THREE.MathUtils.clamp(s2.lateral, -limit, limit);
      // ★ 위치를 '재구성'하지 말고 '횡방향 초과분만' 밀어낸다.
      //   roadPoint.x/z 는 400개 중심선 샘플 중 최근접점 그대로다. 과거처럼
      //   position = roadPoint + left*clamped 로 다시 만들면 접선 성분(샘플과 카트 사이의
      //   진행 방향 잔차 u)이 매 프레임 0으로 리셋되어, 벽을 긁는 동안 한 프레임 전진량이
      //   0 아니면 샘플 간격(L/400) 둘 중 하나가 된다 → 전진하려면 v·dt > (L/400)/2 이어야
      //   하는데 harbor-viaduct(1.668m→50.0 m/s)·ravine-crossover(2.083m→62.5 m/s)는
      //   BOOST_SPEED=55 로도 이 임계를 못 넘어 '벽에 붙으면 영구 정지'가 됐다.
      //   left·(clamped - lateral)만 더하면 접선 성분 u가 그대로 보존되어 계약대로 슬라이드한다.
      //   (left.y === 0 이라 y는 손대지 않는다 — 아래에서 s2.roadPoint.y로 덮어쓴다.)
      this.position.addScaledVector(_v1, clamped - s2.lateral);

      // 도로 진행 방향(XZ 정규화)
      const rLen = Math.hypot(s2.roadDir.x, s2.roadDir.z) || 1;
      const rx = s2.roadDir.x / rLen, rz = s2.roadDir.z / rLen;
      // 벽 바깥 법선 n̂ = left × sign(lateral)  (닿은 쪽 벽에서 코스 바깥을 향한다)
      const lSign = s2.lateral < 0 ? -1 : 1;
      const nx = _v1.x * lSign, nz = _v1.z * lSign;
      // 전방벡터 f = (-sin h, 0, -cos h)
      const fx = -Math.sin(this.heading), fz = -Math.cos(this.heading);
      // 주행 부호: 전/후진(speed 부호)과 진행 쪽(f·roadDir 부호)을 함께 반영해
      // 벽 접선 t̂가 항상 '카트가 실제로 나아가는 쪽'을 가리키게 한다(투영이 진행 방향을 뒤집지 않음).
      const travelSign = this.speed < 0 ? -1 : 1;
      const along = fx * rx + fz * rz;
      const tanSign = (along < 0 ? -1 : 1) * travelSign;
      const tx = rx * tanSign, tz = rz * tanSign;

      // 실제 이동 방향(슬립 포함)이 벽을 파고드는 정도 = 법선 성분 크기(0..1)
      const mx = -Math.sin(moveAngle), mz = -Math.cos(moveAngle);
      const into = THREE.MathUtils.clamp((mx * nx + mz * nz) * travelSign, 0, 1);

      if (into > 0) {
        // 접선 투영: 새 속도 = speed × clamp(f·t̂, 0, 1). 정면 충돌이면 f·t̂≈0 → 거의 정지.
        const proj = THREE.MathUtils.clamp((fx * tx + fz * tz) * travelSign, 0, 1);
        this.speed *= proj;

        // 접촉 '순간' 1회만: 법선 성분 크기에 비례한 충격 감속(최대 15%) + 럼블 플래그
        if (!this.wallContact) {
          this.speed *= 1 - WALL_IMPACT_MAX * into;
          this.wallHitImpulse = into;
        }

        // 접촉 지속 중: heading을 벽 접선으로 부드럽게 정렬(최대 WALL_ALIGN_RATE rad/s)
        let dh = Math.atan2(-tx, -tz) - this.heading; // f(h)=t̂ 가 되는 heading
        dh = Math.atan2(Math.sin(dh), Math.cos(dh));  // [-π, π]로 정규화
        const maxTurn = WALL_ALIGN_RATE * dt;
        this.heading += THREE.MathUtils.clamp(dh, -maxTurn, maxTurn);

        // 스치는 동안의 약한 마찰(초당 약 12%)
        this.speed *= Math.pow(WALL_SCRAPE_KEEP, dt);
        this.wallContact = true;
      } else {
        this.wallContact = false; // 벽에서 떨어져 나가는 중 — 속도에 손대지 않는다
      }
      this._releaseCorner(false);  // 벽을 긁으면 차지 무효
    } else {
      this.wallContact = false;
    }
    this.position.y = s2.roadPoint.y;
    this.roadY = s2.roadPoint.y;

    // ---- 랩/진행도 ----
    const t = s2.t;
    if (this._prevT !== null && !this.finished) {
      let lapJustCompleted = false; // 이번 프레임에 결승선을 '정주행으로' 막 통과했는가
      if (this._prevT > 0.9 && t < 0.1) {
        // 정주행 라인 통과. 스폰이 출발선 뒤(t≈0.99)이므로 최초 1회는 랩을 올리지 않는다.
        if (this._crossedStartOnce) { this.lap += 1; lapJustCompleted = true; }
        else this._crossedStartOnce = true;
      } else if (this._prevT < 0.1 && t > 0.9) {
        // 역주행 보정. 최초 통과를 되돌린 경우엔 랩 대신 플래그를 되돌린다.
        if (!this._crossedStartOnce) { /* 출발선을 아직 안 넘음 → 보정할 랩 없음 */ }
        else if (this.lap <= 1) this._crossedStartOnce = false;
        else this.lap -= 1;
      }
      // 완주 판정은 반드시 '결승선 통과 이벤트'에만 묶는다. 매 프레임 lap > totalLaps 를
      // 보면, 레이스 중 설정에서 랩 수를 현재 랩보다 낮추는 순간 결승선과 무관한 트랙
      // 한복판에서 완주로 확정되고 finishTime에 통과와 무관한 raceTime이 박힌다.
      // 랩 수가 라이브로 낮아진 경우엔 다음 결승선 통과 시점에 정상적으로 완주 처리된다.
      // (lap은 크로싱에서만 변하므로 랩 수가 고정된 기존 동작과는 값 수준에서 동일하다.)
      if (lapJustCompleted && this.lap > track.totalLaps) {
        this.finished = true;
        this.finishTime = raceTime !== undefined ? raceTime : null;
      }
    }
    this._prevT = t;
    this.progress = this.lap + t;
    // 출발선을 아직 안 넘었으면 lap=1 인 채로 t≈0.99 라 한 바퀴를 빼야 출발선 직전이 음수(-0.01)가 된다.
    this.coursePos = (this._crossedStartOnce ? this.lap - 1 : this.lap - 2) + s2.tFine;

    // ---- 시각화 ----
    // 노면 피치를 감쇠 추종(노면 y의 미세 변동이 차체를 떨게 하지 않도록).
    // 전방이 로컬 -Z이고 R_x(θ)·(0,0,-1) = (0, sinθ, -cosθ) 이므로 오르막(전방 y>0)은 θ>0.
    const targetPitch = Math.atan(this.roadGrade);
    this._pitch += (targetPitch - this._pitch) * Math.min(1, PITCH_LERP * dt);
    // order = 'YXZ' → yaw 먼저, 그 다음 로컬 X 피치. 평면 맵에서는 _pitch=0 → 기존과 동일.
    // 롤(뱅킹)은 넣지 않는다 — 도로 리본은 단면이 수평인 능선면이라 물리적 뱅크가 없고,
    // _tiltGroup.rotation.z는 조향 기울임 전용으로 남긴다.
    this.object3d.rotation.set(this._pitch, this.heading + this._spinAngle, 0);
    // 조향 기울임
    // rotation.z > 0 은 오른쪽이 들리는 = 왼쪽으로 기우는 롤. 회전 방향으로 기울이므로 부호 반전.
    const targetTilt = -steer * 0.06;
    this._tiltGroup.rotation.z += (targetTilt - this._tiltGroup.rotation.z) * Math.min(1, 8 * dt);
    this._tiltGroup.rotation.y = this._slip * 0.8;
    // 바퀴 굴림 + 앞바퀴 조향
    const roll = this.speed * dt / this._wheelRadius;
    this._wheelSpin += roll;
    for (let i = 0; i < this._wheels.length; i++) {
      const base = this._wheelBases[i];
      // GLB 바퀴는 원래 자세(base) 위에 로컬 X 스핀을 얹는다. 절차 메시는 기존대로 누적.
      if (base) this._wheels[i].quaternion.copy(base).multiply(_spinQ.setFromAxisAngle(_AXIS_X, this._wheelSpin));
      else this._wheels[i].rotation.x += roll;
    }
    // 앞바퀴 조향: rotation.y 증가 = 왼쪽을 가리킴이므로 입력 부호를 반전.
    const visSteer = -steerIn * 0.45;
    for (const p of this._frontPivots) {
      p.rotation.y += (visSteer - p.rotation.y) * Math.min(1, 10 * dt);
    }
    // 스타: 깜빡임 연출(스케일 펄스)
    const pulse = this.starTimer > 0 ? 1 + 0.06 * Math.sin(this.starTimer * 25) : 1;
    this._tiltGroup.scale.setScalar(pulse);
  }
}

// 카트-카트 충돌: 반경 KART_RADIUS(1.2m)의 원기둥 2개가 겹치면 밀어내고 speed를 25% 교환한다.
// 판정은 XZ 평면에서만 하되, 그 '앞에' 층(레벨) 게이트를 둔다 — 2층 오버패스 맵에서는 같은
// XZ에 노면이 두 번(상단 데크/하단 도로) 지나가므로 XZ 거리만 보면 수직으로 13~15m 떨어진
// 서로 다른 층의 두 카트가 서로를 밀고 속도를 교환하며, 상단이 스타면 매 프레임 spin()이
// 재호출되어 하단 카트 속도가 0으로 무너진다.
export function collideKarts(a, b) {
  // 층 게이트: items.js의 PUDDLE_LEVEL_DY와 같은 5m(오버패스 최소 수직여유 11m의 절반).
  // 단일 레벨 맵에서는 두 카트가 같은 노면에 얹히므로 |Δy| ≤ 노면경사×2.4m ≪ 5 → 완전한 항등.
  if (Math.abs(a.position.y - b.position.y) > COLLIDE_LEVEL_DY) return;

  const dx = b.position.x - a.position.x;
  const dz = b.position.z - a.position.z;
  const distSq = dx * dx + dz * dz;
  const minDist = KART_RADIUS * 2;
  if (distSq >= minDist * minDist || distSq < 1e-8) return;

  const dist = Math.sqrt(distSq);
  const nx = dx / dist, nz = dz / dist;
  const overlap = minDist - dist;

  // 밀어내기 (절반씩)
  a.position.x -= nx * overlap * 0.5;
  a.position.z -= nz * overlap * 0.5;
  b.position.x += nx * overlap * 0.5;
  b.position.z += nz * overlap * 0.5;

  // 속도 일부 교환 (스칼라 speed 기반 간이 교환)
  const exchanged = (a.speed - b.speed) * 0.25;
  a.speed -= exchanged;
  b.speed += exchanged;

  // 스타 카트가 상대를 스핀시킴
  if (a.starTimer > 0 && b.starTimer <= 0) b.spin();
  if (b.starTimer > 0 && a.starTimer <= 0) a.spin();
  return true; // 충돌음 트리거
}
