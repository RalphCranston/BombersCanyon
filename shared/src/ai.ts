import {
  BASE_KINDS,
  createPlacedBase,
  validateBasePlacement,
  type PlacedBase,
} from './bases.js';
import { GRAVITY, MAX_LAUNCH_SPEED, type Vec3 } from './ballistics.js';
import { WORLD_X, WORLD_Z } from './constants.js';
import type { Side } from './platforms.js';
import { createSeededNoise } from './rng.js';
import type { GeneratedWorld } from './terrain.js';
import type { VoxelWorld } from './world.js';

export interface AiShotPlan {
  platformIndex: number;
  origin: Vec3;
  velocity: Vec3;
  target: Vec3;
}

export function placeSideBases(
  world: VoxelWorld,
  generated: GeneratedWorld,
  side: Side,
  seed: number,
  stampIntoWorld = false,
  stampFn?: (w: VoxelWorld, b: PlacedBase, trackDirty: boolean) => void,
): PlacedBase[] {
  const { rng } = createSeededNoise(`${seed}:place:${side}`);
  const placed: PlacedBase[] = [];
  const enemyCenter = generated.platforms.find((p) => p.side !== side && p.index === 1);

  for (let i = 0; i < BASE_KINDS.length; i++) {
    const kind = BASE_KINDS[i];
    let best: { x: number; y: number; z: number; score: number } | null = null;

    // Sample candidate positions, preferring concealed spots
    for (let attempt = 0; attempt < 110; attempt++) {
      const x = 10 + Math.floor(rng() * (WORLD_X - 20));
      const zMin = side === 0 ? 8 : Math.floor(WORLD_Z * 0.55);
      const zMax = side === 0 ? Math.floor(WORLD_Z * 0.45) : WORLD_Z - 9;
      const z = zMin + Math.floor(rng() * Math.max(1, zMax - zMin));
      const rot = Math.floor(rng() * 4) as 0 | 1 | 2 | 3;

      const check = validateBasePlacement(world, generated, side, x, z, placed, kind, rot);
      if (!check.valid) continue;

      let concealment = 0;
      if (enemyCenter) {
        const steps = 10;
        for (let s = 1; s < steps; s++) {
          const sx = Math.round(x + ((enemyCenter.x - x) * s) / steps);
          const sz = Math.round(z + ((enemyCenter.z - z) * s) / steps);
          const h = world.heightAt(sx, sz);
          if (h > check.y + 1) concealment += 1;
        }
      }
      const score = concealment + rng() * 0.5;
      if (!best || score > best.score) {
        best = { x, y: check.y, z, score };
      }
    }

    // Deterministic grid fallback if random sampling missed
    if (!best) {
      for (let z = side === 0 ? 10 : WORLD_Z - 12; side === 0 ? z < 80 : z > 110; z += side === 0 ? 4 : -4) {
        for (let x = 12; x < WORLD_X - 12; x += 6) {
          const check = validateBasePlacement(world, generated, side, x, z, placed, kind, 0);
          if (check.valid) {
            best = { x, y: check.y, z, score: 0 };
            break;
          }
        }
        if (best) break;
      }
    }

    if (best) {
      const rot = Math.floor(rng() * 4) as 0 | 1 | 2 | 3;
      const base = createPlacedBase(
        `s${side}-${i}-${kind}`,
        side,
        kind,
        best.x,
        best.y,
        best.z,
        rot,
      );
      placed.push(base);
      if (stampIntoWorld && stampFn) {
        stampFn(world, base, true);
      }
    }
  }

  return placed;
}

export function chooseAiShot(
  world: VoxelWorld,
  generated: GeneratedWorld,
  playerBases: readonly PlacedBase[],
  pastAiShots: readonly Vec3[],
  wind: Vec3,
  seed: number,
  turnNumber: number,
): AiShotPlan {
  const { rng } = createSeededNoise(`${seed}:aishot:${turnNumber}`);
  const southPlatforms = generated.platforms
    .filter((p) => p.side === 1)
    .sort((a, b) => a.index - b.index);
  const platIdx = Math.floor(rng() * southPlatforms.length);
  const plat = southPlatforms[platIdx] ?? generated.platforms[0];

  const revealedTargets = playerBases.filter((b) => b.revealed && !b.destroyed);
  let targetX: number;
  let targetZ: number;
  let spread: number;

  if (revealedTargets.length > 0) {
    const tgt = revealedTargets[Math.floor(rng() * revealedTargets.length)];
    targetX = tgt.x + 0.5;
    targetZ = tgt.z + 0.5;
    spread = 4.5;
  } else {
    // Explore North plateau away from previous AI shots
    let chosenX = 128;
    let chosenZ = 24;
    for (let attempt = 0; attempt < 30; attempt++) {
      const cx = 18 + rng() * (WORLD_X - 36);
      const czMax = Math.max(16, generated.canyonCenterZ(cx) - generated.canyonHalfWidth(cx) - 4);
      const cz = 10 + rng() * Math.max(8, czMax - 10);
      const tooClose = pastAiShots.some((s) => Math.hypot(s.x - cx, s.z - cz) < 12);
      chosenX = cx;
      chosenZ = cz;
      if (!tooClose) break;
    }
    targetX = chosenX;
    targetZ = chosenZ;
    spread = 7.0;
  }

  // Gaussian-ish offset
  const g1 = (rng() + rng() + rng() - 1.5) * 0.85 * spread;
  const g2 = (rng() + rng() + rng() - 1.5) * 0.85 * spread;
  const tx = Math.max(6, Math.min(WORLD_X - 6, targetX + g1));
  const tz = Math.max(6, Math.min(WORLD_Z - 6, targetZ + g2));
  const ty = world.heightAt(Math.floor(tx), Math.floor(tz)) + 1;

  const origin: Vec3 = {
    x: plat.x + 0.5,
    y: plat.eyeY,
    z: plat.z - 1.5,
  };

  const dx = tx - origin.x;
  const dy = ty - origin.y;
  const dz = tz - origin.z;
  const horiz = Math.hypot(dx, dz);
  const flightTime = Math.max(2.2, Math.min(4.8, horiz / 34));

  let vx = (dx - 0.5 * wind.x * flightTime * flightTime) / flightTime;
  let vz = (dz - 0.5 * wind.z * flightTime * flightTime) / flightTime;
  let vy = (dy + 0.5 * GRAVITY * flightTime * flightTime) / flightTime;

  const speed = Math.hypot(vx, vy, vz);
  if (speed > MAX_LAUNCH_SPEED) {
    const scale = (MAX_LAUNCH_SPEED - 1) / speed;
    vx *= scale;
    vy *= scale;
    vz *= scale;
  }

  return {
    platformIndex: plat.index,
    origin,
    velocity: { x: vx, y: vy, z: vz },
    target: { x: tx, y: ty, z: tz },
  };
}
