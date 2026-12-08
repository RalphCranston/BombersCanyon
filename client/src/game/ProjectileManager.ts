import * as THREE from 'three';
import {
  BALLISTICS_DT,
  BLAST_RADIUS,
  MAX_FLIGHT_SECONDS,
  carveCrater,
  stepArrow,
  type ArrowHitType,
  type Side,
  type Vec3,
  type VoxelWorld,
} from '@bombers/shared';
import type { SoundFX } from '../audio/SoundFX.js';
import type { ChunkManager } from '../voxel/ChunkManager.js';
import type { ExplosionFX } from './ExplosionFX.js';

export interface ShotResolvedEvent {
  hit: Exclude<ArrowHitType, 'none'>;
  impact: Vec3;
  shooterSide: Side;
  distanceMeters: number;
}

interface ActiveArrow {
  mesh: THREE.Group;
  pos: Vec3;
  vel: Vec3;
  flightTime: number;
  trailTimer: number;
  seed: number;
  shooterSide: Side;
}

export function createBombArrowMesh(): THREE.Group {
  const arrow = new THREE.Group();

  const shaftGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.85, 6);
  shaftGeo.rotateX(Math.PI * 0.5);
  const shaftMat = new THREE.MeshBasicMaterial({ color: 0x8b5a2b });
  const shaft = new THREE.Mesh(shaftGeo, shaftMat);
  arrow.add(shaft);

  const bombGeo = new THREE.SphereGeometry(0.095, 10, 8);
  const bombMat = new THREE.MeshBasicMaterial({ color: 0x262626 });
  const bomb = new THREE.Mesh(bombGeo, bombMat);
  bomb.position.z = -0.46;
  arrow.add(bomb);

  const fuseGeo = new THREE.SphereGeometry(0.045, 8, 6);
  const fuseMat = new THREE.MeshBasicMaterial({ color: 0xff8800 });
  const fuse = new THREE.Mesh(fuseGeo, fuseMat);
  fuse.position.set(0, 0.075, -0.5);
  arrow.add(fuse);

  const fletchGeo = new THREE.BoxGeometry(0.11, 0.008, 0.16);
  const fletchMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  const f1 = new THREE.Mesh(fletchGeo, fletchMat);
  f1.position.z = 0.36;
  const f2 = f1.clone();
  f2.rotation.z = Math.PI * 0.5;
  arrow.add(f1, f2);

  return arrow;
}

export class ProjectileManager {
  readonly group = new THREE.Group();
  private readonly arrows: ActiveArrow[] = [];
  private world: VoxelWorld;
  private chunkManager: ChunkManager;
  private readonly explosionFX: ExplosionFX;
  private readonly soundFX: SoundFX;
  private readonly getPlayerPos: () => THREE.Vector3;
  private readonly onExplosion?: (impact: Vec3, distanceMeters: number) => void;
  private readonly onShotResolved?: (ev: ShotResolvedEvent) => void;
  private wind: Vec3 = { x: 0, y: 0, z: 0 };
  private accumulator = 0;
  private shotCounter = 0;

  constructor(opts: {
    world: VoxelWorld;
    chunkManager: ChunkManager;
    explosionFX: ExplosionFX;
    soundFX: SoundFX;
    getPlayerPos: () => THREE.Vector3;
    onExplosion?: (impact: Vec3, distanceMeters: number) => void;
    onShotResolved?: (ev: ShotResolvedEvent) => void;
  }) {
    this.world = opts.world;
    this.chunkManager = opts.chunkManager;
    this.explosionFX = opts.explosionFX;
    this.soundFX = opts.soundFX;
    this.getPlayerPos = opts.getPlayerPos;
    this.onExplosion = opts.onExplosion;
    this.onShotResolved = opts.onShotResolved;
    this.group.name = 'Projectiles';
  }

  get activeCount(): number {
    return this.arrows.length;
  }

  setWind(wind: Vec3): void {
    this.wind = { ...wind };
  }

  getWind(): Vec3 {
    return { ...this.wind };
  }

  reset(world: VoxelWorld, chunkManager: ChunkManager): void {
    for (const arrow of this.arrows) {
      this.group.remove(arrow.mesh);
    }
    this.arrows.length = 0;
    this.accumulator = 0;
    this.world = world;
    this.chunkManager = chunkManager;
  }

  fire(origin: Vec3, velocity: Vec3, shooterSide: Side = 0): void {
    const mesh = createBombArrowMesh();
    mesh.position.set(origin.x, origin.y, origin.z);
    const lookTarget = new THREE.Vector3(
      origin.x + velocity.x,
      origin.y + velocity.y,
      origin.z + velocity.z,
    );
    mesh.lookAt(lookTarget);
    this.group.add(mesh);

    this.shotCounter++;
    this.arrows.push({
      mesh,
      pos: { ...origin },
      vel: { ...velocity },
      flightTime: 0,
      trailTimer: 0,
      seed: this.shotCounter * 97 + 13,
      shooterSide,
    });
  }

  update(dt: number): void {
    if (this.arrows.length === 0) {
      this.accumulator = 0;
      return;
    }

    this.accumulator = Math.min(0.1, this.accumulator + dt);
    while (this.accumulator >= BALLISTICS_DT) {
      this.accumulator -= BALLISTICS_DT;
      this.stepAll(BALLISTICS_DT);
    }

    for (const arrow of this.arrows) {
      arrow.mesh.position.set(arrow.pos.x, arrow.pos.y, arrow.pos.z);
      const target = new THREE.Vector3(
        arrow.pos.x + arrow.vel.x,
        arrow.pos.y + arrow.vel.y,
        arrow.pos.z + arrow.vel.z,
      );
      arrow.mesh.lookAt(target);
    }
  }

  private stepAll(dt: number): void {
    for (let i = this.arrows.length - 1; i >= 0; i--) {
      const arrow = this.arrows[i];
      arrow.flightTime += dt;
      arrow.trailTimer += dt;
      if (arrow.trailTimer >= 0.045) {
        arrow.trailTimer = 0;
        this.explosionFX.spawnTrailPuff(arrow.pos);
      }

      const res = stepArrow(this.world, arrow.pos, arrow.vel, this.wind, dt);
      arrow.pos = res.nextPos;
      arrow.vel = res.nextVel;

      if (res.hit !== 'none' || arrow.flightTime >= MAX_FLIGHT_SECONDS) {
        const hitType: Exclude<ArrowHitType, 'none'> =
          res.hit === 'none' ? 'timeout' : res.hit;
        const impact = res.impact ?? arrow.pos;
        this.group.remove(arrow.mesh);
        this.arrows.splice(i, 1);

        const pPos = this.getPlayerPos();
        const dist = Math.hypot(impact.x - pPos.x, impact.y - pPos.y, impact.z - pPos.z);

        if (hitType === 'terrain') {
          const crater = carveCrater(this.world, impact, BLAST_RADIUS, arrow.seed);
          this.chunkManager.patchWorkers(crater.patches);
          this.chunkManager.enqueueChunks(crater.dirtyChunks);
          this.chunkManager.enqueueDirty();
          this.explosionFX.spawnExplosion(impact, crater.removed);
          this.soundFX.playExplosion(dist);
          this.onExplosion?.(impact, dist);
        } else if (hitType === 'water') {
          this.explosionFX.spawnSplash(impact);
          this.soundFX.playSplash(dist);
        } else if (hitType === 'oob') {
          this.explosionFX.spawnBoundaryRipple(
            impact,
            res.oobNormal ?? { x: 0, y: 0, z: -1 },
          );
          this.soundFX.playExplosion(dist * 1.2);
          this.onExplosion?.(impact, dist);
        }

        this.onShotResolved?.({
          hit: hitType,
          impact,
          shooterSide: arrow.shooterSide,
          distanceMeters: dist,
        });
      }
    }
  }
}
