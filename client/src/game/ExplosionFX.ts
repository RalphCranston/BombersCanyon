import * as THREE from 'three';
import { BlockId, GRAVITY, type RemovedVoxel, type Vec3 } from '@bombers/shared';

const MAX_DEBRIS = 160;
const MAX_SMOKE = 120;

interface DebrisItem {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  rotVel: THREE.Vector3;
  age: number;
  maxAge: number;
  floorY: number;
}

interface SmokeItem {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  scale: number;
  maxScale: number;
  age: number;
  maxAge: number;
}

interface FlashItem {
  mesh: THREE.Mesh;
  age: number;
  maxAge: number;
}

interface RippleItem {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  age: number;
  maxAge: number;
}

const BLOCK_TINTS: Partial<Record<BlockId, number>> = {
  [BlockId.GRASS]: 0x62a03c,
  [BlockId.DIRT]: 0x7c5436,
  [BlockId.STONE]: 0x7d7a76,
  [BlockId.ROCK_ORANGE]: 0xc07648,
  [BlockId.ROCK_TAN]: 0xb2926e,
  [BlockId.ROCK_RED]: 0xa4563e,
  [BlockId.SAND]: 0xd6c696,
  [BlockId.GRAVEL]: 0x827e78,
  [BlockId.LOG_OAK]: 0x6a4a2c,
  [BlockId.LEAVES_OAK]: 0x3b762a,
  [BlockId.LOG_SPRUCE]: 0x4a3220,
  [BlockId.LEAVES_SPRUCE]: 0x2c5c3a,
  [BlockId.COBBLE]: 0x7e7c78,
  [BlockId.PLANK]: 0xa87e4c,
  [BlockId.CHARRED]: 0x282222,
};

export class ExplosionFX {
  readonly group = new THREE.Group();
  private readonly debrisMesh: THREE.InstancedMesh;
  private readonly smokeMesh: THREE.InstancedMesh;
  private readonly debrisPool: DebrisItem[] = [];
  private readonly smokePool: SmokeItem[] = [];
  private readonly flashes: FlashItem[] = [];
  private readonly ripples: RippleItem[] = [];
  private readonly flashGeo = new THREE.SphereGeometry(1, 12, 10);
  private readonly rippleGeo = new THREE.PlaneGeometry(24, 24);
  private readonly dummy = new THREE.Object3D();
  private readonly tmpColor = new THREE.Color();
  private debrisCursor = 0;
  private smokeCursor = 0;

  constructor() {
    this.group.name = 'ExplosionFX';

    const debrisGeo = new THREE.BoxGeometry(0.35, 0.35, 0.35);
    const debrisMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.debrisMesh = new THREE.InstancedMesh(debrisGeo, debrisMat, MAX_DEBRIS);
    this.debrisMesh.frustumCulled = false;
    this.debrisMesh.visible = false;
    this.debrisMesh.count = MAX_DEBRIS;

    const smokeGeo = new THREE.IcosahedronGeometry(0.6, 1);
    const smokeMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
    });
    this.smokeMesh = new THREE.InstancedMesh(smokeGeo, smokeMat, MAX_SMOKE);
    this.smokeMesh.frustumCulled = false;
    this.smokeMesh.visible = false;
    this.smokeMesh.count = MAX_SMOKE;

    for (let i = 0; i < MAX_DEBRIS; i++) {
      this.debrisPool.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        rotVel: new THREE.Vector3(),
        age: 0,
        maxAge: 2.2,
        floorY: 0,
      });
      this.dummy.scale.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.debrisMesh.setMatrixAt(i, this.dummy.matrix);
      this.debrisMesh.setColorAt(i, this.tmpColor.setHex(0xffffff));
    }

    for (let i = 0; i < MAX_SMOKE; i++) {
      this.smokePool.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        scale: 0,
        maxScale: 1,
        age: 0,
        maxAge: 3.5,
      });
      this.dummy.scale.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.smokeMesh.setMatrixAt(i, this.dummy.matrix);
      this.smokeMesh.setColorAt(i, this.tmpColor.setHex(0x606060));
    }

    this.group.add(this.debrisMesh, this.smokeMesh);
  }

  spawnExplosion(impact: Vec3, removed: readonly RemovedVoxel[]): void {
    // Flash sphere
    const flashMat = new THREE.MeshBasicMaterial({
      color: 0xffb833,
      transparent: true,
      opacity: 0.9,
    });
    const flash = new THREE.Mesh(this.flashGeo, flashMat);
    flash.position.set(impact.x, impact.y, impact.z);
    flash.scale.setScalar(1.2);
    this.group.add(flash);
    this.flashes.push({ mesh: flash, age: 0, maxAge: 0.35 });

    // Sample up to 60 removed voxels as flying debris cubes
    const step = Math.max(1, Math.floor(removed.length / 60));
    let spawned = 0;
    for (let i = 0; i < removed.length && spawned < 60; i += step) {
      const rv = removed[i];
      const slotIdx = this.debrisCursor;
      this.debrisCursor = (this.debrisCursor + 1) % MAX_DEBRIS;
      const item = this.debrisPool[slotIdx];
      item.active = true;
      item.pos.set(rv.x + 0.5, rv.y + 0.5, rv.z + 0.5);
      const outX = rv.x + 0.5 - impact.x;
      const outZ = rv.z + 0.5 - impact.z;
      const outLen = Math.hypot(outX, outZ) || 1;
      const speed = 4 + Math.random() * 10;
      item.vel.set(
        (outX / outLen) * speed + (Math.random() - 0.5) * 4,
        6 + Math.random() * 11,
        (outZ / outLen) * speed + (Math.random() - 0.5) * 4,
      );
      item.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      item.rotVel.set(
        (Math.random() - 0.5) * 9,
        (Math.random() - 0.5) * 9,
        (Math.random() - 0.5) * 9,
      );
      item.age = 0;
      item.maxAge = 1.6 + Math.random() * 0.9;
      item.floorY = Math.max(2, impact.y - 5);

      const tint = BLOCK_TINTS[rv.block] ?? 0x908070;
      this.debrisMesh.setColorAt(slotIdx, this.tmpColor.setHex(tint));
      spawned++;
    }
    if (this.debrisMesh.instanceColor) {
      this.debrisMesh.instanceColor.needsUpdate = true;
    }

    // Spawn rising smoke column puffs
    for (let i = 0; i < 32; i++) {
      const slotIdx = this.smokeCursor;
      this.smokeCursor = (this.smokeCursor + 1) % MAX_SMOKE;
      const item = this.smokePool[slotIdx];
      item.active = true;
      item.pos.set(
        impact.x + (Math.random() - 0.5) * 5.2,
        impact.y + Math.random() * 2.0,
        impact.z + (Math.random() - 0.5) * 5.2,
      );
      item.vel.set(
        (Math.random() - 0.5) * 1.8,
        3.6 + Math.random() * 4.4,
        (Math.random() - 0.5) * 1.8,
      );
      item.scale = 1.1 + Math.random() * 0.9;
      item.maxScale = 3.4 + Math.random() * 2.6;
      item.age = 0;
      item.maxAge = 3.0 + Math.random() * 1.4;

      const shade = i < 6 ? 0x553b2c : 0x3b3d42;
      this.smokeMesh.setColorAt(slotIdx, this.tmpColor.setHex(shade));
    }
    if (this.smokeMesh.instanceColor) {
      this.smokeMesh.instanceColor.needsUpdate = true;
    }
  }

  spawnSplash(impact: Vec3): void {
    for (let i = 0; i < 16; i++) {
      const slotIdx = this.smokeCursor;
      this.smokeCursor = (this.smokeCursor + 1) % MAX_SMOKE;
      const item = this.smokePool[slotIdx];
      item.active = true;
      item.pos.set(
        impact.x + (Math.random() - 0.5) * 1.6,
        impact.y + 0.2,
        impact.z + (Math.random() - 0.5) * 1.6,
      );
      item.vel.set(
        (Math.random() - 0.5) * 3.5,
        3.5 + Math.random() * 4.5,
        (Math.random() - 0.5) * 3.5,
      );
      item.scale = 0.5;
      item.maxScale = 1.6 + Math.random() * 0.9;
      item.age = 0;
      item.maxAge = 0.9 + Math.random() * 0.5;
      this.smokeMesh.setColorAt(slotIdx, this.tmpColor.setHex(0xcbe8f8));
    }
    if (this.smokeMesh.instanceColor) {
      this.smokeMesh.instanceColor.needsUpdate = true;
    }
  }

  spawnTrailPuff(pos: Vec3): void {
    const slotIdx = this.smokeCursor;
    this.smokeCursor = (this.smokeCursor + 1) % MAX_SMOKE;
    const item = this.smokePool[slotIdx];
    item.active = true;
    item.pos.set(pos.x, pos.y, pos.z);
    item.vel.set((Math.random() - 0.5) * 0.4, 0.7, (Math.random() - 0.5) * 0.4);
    item.scale = 0.35;
    item.maxScale = 1.05;
    item.age = 0;
    item.maxAge = 0.7;
    this.smokeMesh.setColorAt(slotIdx, this.tmpColor.setHex(0xd8d2c8));
    if (this.smokeMesh.instanceColor) {
      this.smokeMesh.instanceColor.needsUpdate = true;
    }
  }

  spawnBoundaryRipple(impact: Vec3, normal: Vec3): void {
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uProgress: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv * 2.0 - 1.0;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uProgress;
        varying vec2 vUv;
        void main() {
          float r = length(vUv);
          if (r > 1.0) discard;

          float wave1 = exp(-pow((r - uProgress * 0.95) * 16.0, 2.0));
          float wave2 = exp(-pow((r - max(0.0, uProgress - 0.16) * 0.95) * 18.0, 2.0));
          float wave3 = exp(-pow((r - max(0.0, uProgress - 0.32) * 0.95) * 20.0, 2.0));
          float rings = wave1 + 0.7 * wave2 + 0.45 * wave3;

          vec2 grid = abs(fract(vUv * 8.0) - 0.5);
          float gridLine = 1.0 - smoothstep(0.02, 0.08, min(grid.x, grid.y));
          float edgeFade = smoothstep(1.0, 0.25, r);
          float timeFade = 1.0 - smoothstep(0.55, 1.0, uProgress);

          vec3 cyan = vec3(0.22, 0.74, 0.97);
          vec3 amber = vec3(0.96, 0.62, 0.04);
          vec3 col = mix(cyan, amber, clamp(wave1 * 0.65, 0.0, 1.0));
          float alpha = clamp((rings * 0.85 + gridLine * 0.25 * (rings + 0.15)) * edgeFade * timeFade, 0.0, 1.0);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    const mesh = new THREE.Mesh(this.rippleGeo, mat);
    mesh.position.set(
      impact.x + normal.x * 0.25,
      impact.y + normal.y * 0.25,
      impact.z + normal.z * 0.25,
    );
    mesh.lookAt(
      impact.x + normal.x * 2,
      impact.y + normal.y * 2,
      impact.z + normal.z * 2,
    );
    mesh.renderOrder = 10;
    this.group.add(mesh);
    this.ripples.push({ mesh, mat, age: 0, maxAge: 1.4 });

    // Flash + brief smoke at boundary hit
    const flashMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.85,
    });
    const flash = new THREE.Mesh(this.flashGeo, flashMat);
    flash.position.set(impact.x, impact.y, impact.z);
    flash.scale.setScalar(1.0);
    this.group.add(flash);
    this.flashes.push({ mesh: flash, age: 0, maxAge: 0.35 });

    for (let i = 0; i < 8; i++) {
      const slotIdx = this.smokeCursor;
      this.smokeCursor = (this.smokeCursor + 1) % MAX_SMOKE;
      const item = this.smokePool[slotIdx];
      item.active = true;
      item.pos.set(impact.x, impact.y, impact.z);
      item.vel.set(
        normal.x * 3 + (Math.random() - 0.5) * 2.5,
        1.5 + Math.random() * 2.5,
        normal.z * 3 + (Math.random() - 0.5) * 2.5,
      );
      item.scale = 0.6;
      item.maxScale = 2.0;
      item.age = 0;
      item.maxAge = 1.2;
      this.smokeMesh.setColorAt(slotIdx, this.tmpColor.setHex(0x7dd3fc));
    }
    if (this.smokeMesh.instanceColor) {
      this.smokeMesh.instanceColor.needsUpdate = true;
    }
  }

  update(dt: number): void {
    // Flashes
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.age += dt;
      const t = f.age / f.maxAge;
      if (t >= 1) {
        this.group.remove(f.mesh);
        (f.mesh.material as THREE.Material).dispose();
        this.flashes.splice(i, 1);
      } else {
        const s = 1.5 + t * 8.2;
        f.mesh.scale.setScalar(s);
        (f.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.9;
      }
    }

    // Boundary ripples
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.age += dt;
      const t = r.age / r.maxAge;
      if (t >= 1) {
        this.group.remove(r.mesh);
        r.mat.dispose();
        this.ripples.splice(i, 1);
      } else {
        r.mat.uniforms.uProgress.value = t;
      }
    }

    // Debris
    let debrisDirty = false;
    let debrisActiveCount = 0;
    for (let i = 0; i < MAX_DEBRIS; i++) {
      const d = this.debrisPool[i];
      if (!d.active) continue;
      debrisDirty = true;
      d.age += dt;
      if (d.age >= d.maxAge) {
        d.active = false;
        this.dummy.scale.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.debrisMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      debrisActiveCount++;
      d.vel.y -= GRAVITY * dt;
      d.pos.addScaledVector(d.vel, dt);
      if (d.pos.y < d.floorY) {
        d.pos.y = d.floorY;
        d.vel.y = Math.abs(d.vel.y) * 0.35;
        d.vel.x *= 0.7;
        d.vel.z *= 0.7;
      }
      d.rot.x += d.rotVel.x * dt;
      d.rot.y += d.rotVel.y * dt;
      d.rot.z += d.rotVel.z * dt;
      const shrink = Math.max(0.01, 1 - Math.pow(d.age / d.maxAge, 2));
      this.dummy.position.copy(d.pos);
      this.dummy.rotation.copy(d.rot);
      this.dummy.scale.setScalar(shrink);
      this.dummy.updateMatrix();
      this.debrisMesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (debrisDirty) {
      this.debrisMesh.instanceMatrix.needsUpdate = true;
    }
    this.debrisMesh.visible = debrisActiveCount > 0;

    // Smoke
    let smokeDirty = false;
    let smokeActiveCount = 0;
    for (let i = 0; i < MAX_SMOKE; i++) {
      const s = this.smokePool[i];
      if (!s.active) continue;
      smokeDirty = true;
      s.age += dt;
      const t = s.age / s.maxAge;
      if (t >= 1) {
        s.active = false;
        this.dummy.scale.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.smokeMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      smokeActiveCount++;
      s.pos.addScaledVector(s.vel, dt);
      s.vel.y *= 0.985;
      const curScale =
        t < 0.75
          ? THREE.MathUtils.lerp(s.scale, s.maxScale, t / 0.75)
          : THREE.MathUtils.lerp(s.maxScale, 0.01, (t - 0.75) / 0.25);
      this.dummy.position.copy(s.pos);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.setScalar(curScale);
      this.dummy.updateMatrix();
      this.smokeMesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (smokeDirty) {
      this.smokeMesh.instanceMatrix.needsUpdate = true;
    }
    this.smokeMesh.visible = smokeActiveCount > 0;
  }
}
