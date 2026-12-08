import * as THREE from 'three';
import {
  GRAVITY,
  MAX_DRAW_METERS,
  MIN_DRAW_METERS,
  drawToSpeed,
  type Vec3,
} from '@bombers/shared';
import type { SoundFX } from '../audio/SoundFX.js';
import type { PlayerRig } from '../xr/PlayerRig.js';
import { createBombArrowMesh, type ProjectileManager } from './ProjectileManager.js';

const ARC_DOTS = 18;
const ARC_STEP_DT = 0.085;

export class BowSystem {
  readonly group = new THREE.Group();
  private readonly bowRoot = new THREE.Group();
  private readonly stringGeo: THREE.BufferGeometry;
  private readonly stringPos: Float32Array;
  private readonly nockedArrow: THREE.Group;
  private readonly arcMesh: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();

  private readonly playerRig: PlayerRig;
  private readonly projectiles: ProjectileManager;
  private readonly soundFX: SoundFX;
  private readonly isMenuPointed: () => boolean;

  private drawing = false;
  private enabled = true;
  private drawMeters = MIN_DRAW_METERS;
  private lastCreakNotch = 0;
  private desktopMouseDown = false;
  private desktopKeyDown = false;
  private practiceArc = false;
  private readonly onFire?: (origin: Vec3, velocity: Vec3) => void;

  private readonly tmpBowPos = new THREE.Vector3();
  private readonly tmpHandPos = new THREE.Vector3();
  private readonly tmpAimDir = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpNockPos = new THREE.Vector3();

  constructor(opts: {
    playerRig: PlayerRig;
    projectiles: ProjectileManager;
    soundFX: SoundFX;
    isMenuPointed: () => boolean;
    onFire?: (origin: Vec3, velocity: Vec3) => void;
  }) {
    this.playerRig = opts.playerRig;
    this.projectiles = opts.projectiles;
    this.soundFX = opts.soundFX;
    this.isMenuPointed = opts.isMenuPointed;
    this.onFire = opts.onFire;
    this.group.name = 'BowSystem';

    // Build recurve bow along Y axis, pointing -Z
    const woodMat = new THREE.MeshBasicMaterial({ color: 0x7c4d25 });
    const gripMat = new THREE.MeshBasicMaterial({ color: 0x3b2818 });
    const tipMat = new THREE.MeshBasicMaterial({ color: 0xd6c696 });

    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.22, 0.055), gripMat);
    this.bowRoot.add(handle);

    const upperLimb = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.36, 0.03), woodMat);
    upperLimb.position.set(0, 0.26, 0.04);
    upperLimb.rotation.x = 0.24;
    this.bowRoot.add(upperLimb);

    const lowerLimb = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.36, 0.03), woodMat);
    lowerLimb.position.set(0, -0.26, 0.04);
    lowerLimb.rotation.x = -0.24;
    this.bowRoot.add(lowerLimb);

    const upperTip = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.14, 0.025), tipMat);
    upperTip.position.set(0, 0.45, 0.12);
    upperTip.rotation.x = 0.48;
    this.bowRoot.add(upperTip);

    const lowerTip = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.14, 0.025), tipMat);
    lowerTip.position.set(0, -0.45, 0.12);
    lowerTip.rotation.x = -0.48;
    this.bowRoot.add(lowerTip);

    // 2-segment dynamic bowstring
    this.stringPos = new Float32Array([
      0, 0.49, 0.16,
      0, 0.0, 0.16,
      0, -0.49, 0.16,
    ]);
    this.stringGeo = new THREE.BufferGeometry();
    this.stringGeo.setAttribute('position', new THREE.BufferAttribute(this.stringPos, 3));
    const stringLine = new THREE.Line(
      this.stringGeo,
      new THREE.LineBasicMaterial({ color: 0xf1ede4 }),
    );
    this.bowRoot.add(stringLine);

    // Nocked bomb-arrow preview
    this.nockedArrow = createBombArrowMesh();
    this.nockedArrow.visible = false;
    this.bowRoot.add(this.nockedArrow);

    this.group.add(this.bowRoot);

    // Practice arc dots (optional toggle, off by default)
    const dotGeo = new THREE.SphereGeometry(0.09, 6, 6);
    const dotMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.85,
    });
    this.arcMesh = new THREE.InstancedMesh(dotGeo, dotMat, ARC_DOTS);
    this.arcMesh.frustumCulled = false;
    this.arcMesh.visible = false;
    this.group.add(this.arcMesh);

    // Desktop input listeners
    window.addEventListener('mousedown', (ev) => {
      if (ev.button === 0 && this.playerRig.isPointerLocked && !this.playerRig.isInVr) {
        this.soundFX.unlock();
        this.desktopMouseDown = true;
      }
    });
    window.addEventListener('mouseup', (ev) => {
      if (ev.button === 0) {
        this.desktopMouseDown = false;
      }
    });
    window.addEventListener('keydown', (ev) => {
      if (ev.code === 'KeyF' && !this.playerRig.isInVr) {
        this.soundFX.unlock();
        this.desktopKeyDown = true;
      }
    });
    window.addEventListener('keyup', (ev) => {
      if (ev.code === 'KeyF') {
        this.desktopKeyDown = false;
      }
    });
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.drawing = false;
      this.updateVisualPull(0);
      this.arcMesh.visible = false;
    }
  }

  get practiceArcEnabled(): boolean {
    return this.practiceArc;
  }

  setPracticeArc(enabled: boolean): void {
    this.practiceArc = enabled;
    if (!enabled) {
      this.arcMesh.visible = false;
    }
  }

  togglePracticeArc(): boolean {
    this.setPracticeArc(!this.practiceArc);
    return this.practiceArc;
  }

  get drawProgress(): number {
    if (!this.drawing) return 0;
    return (this.drawMeters - MIN_DRAW_METERS) / (MAX_DRAW_METERS - MIN_DRAW_METERS);
  }

  update(dt: number): void {
    if (!this.enabled) {
      this.bowRoot.visible = false;
      this.arcMesh.visible = false;
      return;
    }
    if (this.playerRig.isInVr) {
      this.updateVr(dt);
    } else {
      this.updateDesktop(dt);
    }
  }

  private updateVr(dt: number): void {
    void dt;
    const leftCtrl = this.playerRig.getLeftController();
    const rightCtrl = this.playerRig.getRightController();

    if (!leftCtrl) {
      this.bowRoot.visible = false;
      this.arcMesh.visible = false;
      return;
    }

    this.bowRoot.visible = true;
    this.bowRoot.scale.setScalar(1);
    leftCtrl.getWorldPosition(this.tmpBowPos);

    const rightPressed = this.playerRig.isTriggerPressed('right');
    const hasRightPos = rightCtrl !== null;

    if (!this.drawing) {
      // Rest pose attached to left controller
      leftCtrl.getWorldQuaternion(this.tmpQuat);
      this.bowRoot.position.copy(this.tmpBowPos);
      this.bowRoot.quaternion.copy(this.tmpQuat);
      this.bowRoot.rotateX(0.25);

      if (rightPressed && hasRightPos && !this.isMenuPointed()) {
        rightCtrl.getWorldPosition(this.tmpHandPos);
        // Check distance to bow nock rest area
        this.tmpNockPos.set(0, 0, 0.16).applyMatrix4(this.bowRoot.matrixWorld);
        if (this.tmpHandPos.distanceTo(this.tmpNockPos) <= 0.45) {
          this.drawing = true;
          this.drawMeters = MIN_DRAW_METERS;
          this.lastCreakNotch = 0;
          this.soundFX.unlock();
        }
      }

      this.updateVisualPull(0);
      this.arcMesh.visible = false;
      return;
    }

    // Currently drawing in VR
    if (hasRightPos) {
      rightCtrl.getWorldPosition(this.tmpHandPos);
      this.tmpAimDir.subVectors(this.tmpBowPos, this.tmpHandPos);
      const dist = this.tmpAimDir.length();
      if (dist > 0.02) {
        this.tmpAimDir.divideScalar(dist);
      } else {
        this.tmpAimDir.set(0, 0, -1);
      }
      this.drawMeters = Math.max(MIN_DRAW_METERS, Math.min(MAX_DRAW_METERS, dist));
    }

    // Orient bow along aimDir with world up
    this.bowRoot.position.copy(this.tmpBowPos);
    const lookTarget = this.tmpNockPos.copy(this.tmpBowPos).add(this.tmpAimDir);
    this.tmpMat.lookAt(this.tmpBowPos, lookTarget, this.tmpUp);
    this.bowRoot.quaternion.setFromRotationMatrix(this.tmpMat);

    const notch = Math.floor((this.drawMeters - MIN_DRAW_METERS) / 0.08);
    if (notch > this.lastCreakNotch) {
      this.lastCreakNotch = notch;
      this.soundFX.playCreak(this.drawProgress);
      this.playerRig.pulseHaptics('right', 0.25, 25);
      this.playerRig.pulseHaptics('left', 0.15, 20);
    }

    const pullVisual = Math.min(0.5, this.drawMeters);
    this.updateVisualPull(pullVisual);

    const launchOrigin = this.tmpBowPos.clone().addScaledVector(this.tmpAimDir, 0.3);
    const speed = drawToSpeed(this.drawMeters);
    const launchVel: Vec3 = {
      x: this.tmpAimDir.x * speed,
      y: this.tmpAimDir.y * speed,
      z: this.tmpAimDir.z * speed,
    };

    if (!rightPressed) {
      this.fireShot(launchOrigin, launchVel);
      this.playerRig.pulseHaptics('right', 0.65, 65);
      this.playerRig.pulseHaptics('left', 0.55, 55);
      this.drawing = false;
      this.updateVisualPull(0);
      this.arcMesh.visible = false;
      return;
    }

    this.updatePracticeArc(launchOrigin, launchVel);
  }

  private updateDesktop(dt: number): void {
    const cam = this.playerRig.camera;
    cam.updateMatrixWorld(true);

    // Position compact bow in bottom-right of camera view
    this.bowRoot.visible = true;
    this.bowRoot.scale.setScalar(0.55);
    const localOffset = new THREE.Vector3(0.36, -0.25, -0.55);
    this.bowRoot.position.copy(localOffset.applyMatrix4(cam.matrixWorld));
    this.bowRoot.quaternion.copy(cam.getWorldQuaternion(this.tmpQuat));
    this.bowRoot.rotateZ(0.22);

    const wantDraw = this.desktopMouseDown || this.desktopKeyDown;
    if (wantDraw) {
      if (!this.drawing) {
        this.drawing = true;
        this.drawMeters = MIN_DRAW_METERS;
        this.lastCreakNotch = 0;
      } else {
        this.drawMeters = Math.min(MAX_DRAW_METERS, this.drawMeters + dt * 0.5);
      }

      const notch = Math.floor((this.drawMeters - MIN_DRAW_METERS) / 0.08);
      if (notch > this.lastCreakNotch) {
        this.lastCreakNotch = notch;
        this.soundFX.playCreak(this.drawProgress);
      }

      this.updateVisualPull(Math.min(0.45, this.drawMeters * 0.75));
      cam.getWorldDirection(this.tmpAimDir);
      cam.getWorldPosition(this.tmpBowPos);
      const launchOrigin = this.tmpBowPos.clone().addScaledVector(this.tmpAimDir, 0.8);
      const speed = drawToSpeed(this.drawMeters);
      this.updatePracticeArc(launchOrigin, {
        x: this.tmpAimDir.x * speed,
        y: this.tmpAimDir.y * speed,
        z: this.tmpAimDir.z * speed,
      });
    } else if (this.drawing) {
      cam.getWorldDirection(this.tmpAimDir);
      cam.getWorldPosition(this.tmpBowPos);
      const launchOrigin = this.tmpBowPos.clone().addScaledVector(this.tmpAimDir, 0.8);
      const speed = drawToSpeed(this.drawMeters);
      this.fireShot(launchOrigin, {
        x: this.tmpAimDir.x * speed,
        y: this.tmpAimDir.y * speed,
        z: this.tmpAimDir.z * speed,
      });
      this.drawing = false;
      this.updateVisualPull(0);
      this.arcMesh.visible = false;
    } else {
      this.updateVisualPull(0);
      this.arcMesh.visible = false;
    }
  }

  private updateVisualPull(pullZ: number): void {
    this.stringPos[5] = 0.16 + pullZ;
    (this.stringGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;

    if (this.drawing) {
      this.nockedArrow.visible = true;
      this.nockedArrow.position.set(0, 0, pullZ - 0.18);
    } else {
      this.nockedArrow.visible = false;
    }
  }

  private fireShot(origin: THREE.Vector3, velocity: Vec3): void {
    this.soundFX.playTwang(this.drawProgress);
    const org: Vec3 = { x: origin.x, y: origin.y, z: origin.z };
    if (this.onFire) {
      this.onFire(org, velocity);
    } else {
      this.projectiles.fire(org, velocity, 0);
    }
  }

  private updatePracticeArc(origin: THREE.Vector3, vel: Vec3): void {
    if (!this.practiceArc) {
      this.arcMesh.visible = false;
      return;
    }
    this.arcMesh.visible = true;
    const wind = this.projectiles.getWind();
    for (let i = 0; i < ARC_DOTS; i++) {
      const t = (i + 1) * ARC_STEP_DT;
      const px = origin.x + vel.x * t + 0.5 * wind.x * t * t;
      const py = origin.y + vel.y * t - 0.5 * GRAVITY * t * t;
      const pz = origin.z + vel.z * t + 0.5 * wind.z * t * t;
      this.dummy.position.set(px, py, pz);
      this.dummy.scale.setScalar(1 - i * 0.025);
      this.dummy.updateMatrix();
      this.arcMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.arcMesh.instanceMatrix.needsUpdate = true;
  }
}
