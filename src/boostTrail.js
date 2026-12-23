import * as THREE from 'three';

const ROWS = 20;
const LIFE = 0.13; // 초
const WIDTH = 0.115;

// 두 배기구의 띠를 한 메시로 그린다. 행마다 좌우 띠에 각각 가장자리·중앙·가장자리.
export class BoostTrail {
  constructor(player) {
    this.age = new Float32Array(ROWS);
    this.count = 0;
    this.point = new THREE.Vector3();
    const geo = new THREE.BufferGeometry();
    const pos = new THREE.BufferAttribute(new Float32Array(ROWS * 6 * 3), 3);
    const rgba = new THREE.BufferAttribute(new Float32Array(ROWS * 6 * 4), 4);
    geo.setAttribute('position', pos.setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', rgba.setUsage(THREE.DynamicDrawUsage));
    const edge = new THREE.Color(player === 0 ? 0xff133e : 0x005aff);
    const core = new THREE.Color(player === 0 ? 0xffb485 : 0x89eaff);
    const indices = [];
    for (let i = 0; i < pos.count; i++) {
      const c = i % 3 === 1 ? core : edge;
      rgba.setXYZW(i, c.r, c.g, c.b, 0);
      if (i % 3 !== 2 && i < pos.count - 6) {
        indices.push(i, i+1, i+6, i+1, i+7, i+6);
      }
    }
    geo.setIndex(indices);
    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    mat.forceSinglePass = true;
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false; // 월드 좌표가 매 프레임 달라진다.
    this.mesh.visible = false;
  }

  update(dt, kart, active) {
    if (!active && !this.count) return;
    const geo = this.mesh.geometry;
    const { position, color } = geo.attributes;
    for (let i = 0; i < this.count; i++) this.age[i] += dt;
    while (this.count && this.age[this.count - 1] >= LIFE) this.count--;
    if (active) {
      // 부스트가 끊겼다 다시 켜지면 이전 꼬리와 새 출발점을 잇지 않는다.
      if (!this.emitting) this.count = 0;
      this.count = Math.min(ROWS, this.count + 1);
      this.age.copyWithin(1, 0, this.count - 1);
      this.age[0] = 0;
      position.array.copyWithin(18, 0, (this.count - 1) * 18);
      const body = kart._tiltGroup;
      body.updateWorldMatrix(true, false);
      for (let i = 0; i < 6; i++) {
        const x = (i < 3 ? -0.252 : 0.252) + (i % 3 - 1) * WIDTH;
        const p = this.point.set(x, 0.42, 1.4).applyMatrix4(body.matrixWorld);
        position.setXYZ(i, p.x, p.y, p.z);
      }
      position.needsUpdate = true;
    }
    this.emitting = active;
    this.mesh.visible = this.count > 1;
    if (!this.mesh.visible) return;
    for (let row = 0; row < this.count; row++) {
      const fade = (1 - this.age[row] / LIFE) ** 1.6;
      for (let i = 0; i < 6; i++) color.setW(row * 6 + i, fade);
    }
    color.needsUpdate = true;
    geo.setDrawRange(0, (this.count - 1) * 24);
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
