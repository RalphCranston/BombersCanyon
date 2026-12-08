import { BLOCK_LIST, BlockId } from './blocks.js';
import { WORLD_X, WORLD_Y, WORLD_Z } from './constants.js';
import { VoxelWorld } from './world.js';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export const GRAVITY = 9.81;
export const BALLISTICS_DT = 1 / 120;
export const MAX_FLIGHT_SECONDS = 15;
export const MIN_DRAW_METERS = 0.05;
export const MAX_DRAW_METERS = 0.6;
export const MIN_LAUNCH_SPEED = 14;
export const MAX_LAUNCH_SPEED = 60;

export type ArrowHitType = 'none' | 'terrain' | 'water' | 'oob' | 'timeout';

export interface StepArrowResult {
  nextPos: Vec3;
  nextVel: Vec3;
  hit: ArrowHitType;
  impact?: Vec3;
  oobNormal?: Vec3;
}

export interface SimulateArrowResult {
  hit: Exclude<ArrowHitType, 'none'>;
  impact: Vec3;
  flightTime: number;
  points: Vec3[];
}

export function drawToSpeed(drawMeters: number): number {
  const clamped = Math.max(MIN_DRAW_METERS, Math.min(MAX_DRAW_METERS, drawMeters));
  const t = (clamped - MIN_DRAW_METERS) / (MAX_DRAW_METERS - MIN_DRAW_METERS);
  return MIN_LAUNCH_SPEED + t * (MAX_LAUNCH_SPEED - MIN_LAUNCH_SPEED);
}

export function stepArrow(
  world: VoxelWorld,
  pos: Vec3,
  vel: Vec3,
  wind: Vec3,
  dt: number,
): StepArrowResult {
  const nextVel: Vec3 = {
    x: vel.x + wind.x * dt,
    y: vel.y - GRAVITY * dt,
    z: vel.z + wind.z * dt,
  };
  const nextPos: Vec3 = {
    x: pos.x + nextVel.x * dt,
    y: pos.y + nextVel.y * dt,
    z: pos.z + nextVel.z * dt,
  };

  const dx = nextPos.x - pos.x;
  const dy = nextPos.y - pos.y;
  const dz = nextPos.z - pos.z;
  const stepDist = Math.hypot(dx, dy, dz);
  const samples = Math.max(1, Math.ceil(stepDist / 0.25));

  for (let i = 1; i <= samples; i++) {
    const t = i / samples;
    const sx = pos.x + dx * t;
    const sy = pos.y + dy * t;
    const sz = pos.z + dz * t;

    if (sx < 0 || sx >= WORLD_X || sz < 0 || sz >= WORLD_Z || sy < 0) {
      let ix = sx;
      let iy = sy;
      let iz = sz;
      let oobNormal: Vec3 = { x: 0, y: 0, z: -1 };
      if (sx < 0) {
        ix = 0.05;
        oobNormal = { x: 1, y: 0, z: 0 };
      } else if (sx >= WORLD_X) {
        ix = WORLD_X - 0.05;
        oobNormal = { x: -1, y: 0, z: 0 };
      } else if (sz < 0) {
        iz = 0.05;
        oobNormal = { x: 0, y: 0, z: 1 };
      } else if (sz >= WORLD_Z) {
        iz = WORLD_Z - 0.05;
        oobNormal = { x: 0, y: 0, z: -1 };
      } else if (sy < 0) {
        iy = 0.5;
        oobNormal = { x: 0, y: 1, z: 0 };
      }
      return {
        nextPos,
        nextVel,
        hit: 'oob',
        impact: { x: ix, y: iy, z: iz },
        oobNormal,
      };
    }

    if (sy >= WORLD_Y) {
      continue;
    }

    const bx = Math.floor(sx);
    const by = Math.floor(sy);
    const bz = Math.floor(sz);
    const block = world.get(bx, by, bz);

    if (block === BlockId.WATER) {
      return {
        nextPos,
        nextVel,
        hit: 'water',
        impact: { x: sx, y: sy, z: sz },
      };
    }
    if (BLOCK_LIST[block].solid) {
      return {
        nextPos,
        nextVel,
        hit: 'terrain',
        impact: { x: sx, y: sy, z: sz },
      };
    }
  }

  return { nextPos, nextVel, hit: 'none' };
}

export function simulateArrow(
  world: VoxelWorld,
  origin: Vec3,
  velocity: Vec3,
  wind: Vec3,
  maxSeconds = MAX_FLIGHT_SECONDS,
): SimulateArrowResult {
  let pos: Vec3 = { ...origin };
  let vel: Vec3 = { ...velocity };
  const points: Vec3[] = [{ ...origin }];
  const maxSteps = Math.ceil(maxSeconds / BALLISTICS_DT);

  for (let step = 1; step <= maxSteps; step++) {
    const res = stepArrow(world, pos, vel, wind, BALLISTICS_DT);
    pos = res.nextPos;
    vel = res.nextVel;
    if (step % 4 === 0 || res.hit !== 'none') {
      points.push(res.impact ? { ...res.impact } : { ...pos });
    }
    if (res.hit !== 'none') {
      return {
        hit: res.hit,
        impact: res.impact ?? pos,
        flightTime: step * BALLISTICS_DT,
        points,
      };
    }
  }

  return {
    hit: 'timeout',
    impact: pos,
    flightTime: maxSeconds,
    points,
  };
}
