import { BlockId } from './blocks.js';
import { PLATFORM_X, WATER_LEVEL, WORLD_X, WORLD_Y, WORLD_Z } from './constants.js';
import { createPlatformSite, type PlatformSite, type Side } from './platforms.js';
import { createSeededNoise, fbm2D, hash2i, ridged2D } from './rng.js';
import { VoxelWorld } from './world.js';

export interface GeneratedWorld {
  seed: number;
  world: VoxelWorld;
  platforms: PlatformSite[];
  canyonCenterZ: (x: number) => number;
  canyonHalfWidth: (x: number) => number;
}

const STRATA_CYCLE: readonly BlockId[] = [
  BlockId.ROCK_ORANGE,
  BlockId.ROCK_TAN,
  BlockId.STONE,
  BlockId.ROCK_ORANGE,
  BlockId.ROCK_RED,
];

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function generateWorld(seed: number): GeneratedWorld {
  const world = new VoxelWorld();

  const canyonSeed = createSeededNoise(`${seed}:canyon`);
  const northSeed = createSeededNoise(seed * 31 + 0);
  const southSeed = createSeededNoise(seed * 31 + 1);
  const strataSeed = createSeededNoise(`${seed}:strata`);
  const treeSeed = createSeededNoise(`${seed}:trees`);

  const phaseA = canyonSeed.rng() * Math.PI * 2;
  const canyonCenterZ = (x: number): number =>
    96 + 10 * Math.sin(x * 0.018 + phaseA) + 6 * canyonSeed.noise2D(x * 0.01, 3.7);

  const canyonHalfWidth = (x: number): number =>
    52 + 8 * canyonSeed.noise2D(x * 0.015, 19.3);

  const heights = new Int32Array(WORLD_X * WORLD_Z);
  const slopes = new Int32Array(WORLD_X * WORLD_Z);
  const centerArr = new Float32Array(WORLD_X);
  const hwArr = new Float32Array(WORLD_X);

  for (let x = 0; x < WORLD_X; x++) {
    centerArr[x] = canyonCenterZ(x);
    hwArr[x] = canyonHalfWidth(x);
  }

  const riverHalfWidth = 6;

  // Compute terrain heights independently per side
  for (let z = 0; z < WORLD_Z; z++) {
    for (let x = 0; x < WORLD_X; x++) {
      const cz = centerArr[x];
      const hw = hwArr[x];
      const dz = z - cz;
      const dist = Math.abs(dz);
      const side: Side = dz < 0 ? 0 : 1;
      const sNoise = side === 0 ? northSeed.noise2D : southSeed.noise2D;

      // Plateau / hill height away from rim
      const rimBase = 42 + 7 * fbm2D(sNoise, x * 0.012, z * 0.012, 4);
      const awayDist = Math.max(0, dist - hw);
      const awayNorm = clamp(awayDist / 45, 0, 1);

      const ridge = ridged2D(sNoise, x * 0.02 + 11.4, z * 0.02 - 7.2, 3);
      const hillRise = awayNorm * (8 + 8 * ridge);
      const hollow = fbm2D(sNoise, x * 0.035 - 5.1, z * 0.035 + 9.3, 3) * 4.5;
      const plateauH = clamp(rimBase + hillRise + hollow, 32, 57);

      const floorH = 8 + Math.round(fbm2D(canyonSeed.noise2D, x * 0.04, z * 0.04, 2) * 1.2);

      let h: number;
      const floorEdge =
        riverHalfWidth + 10 + 4 * fbm2D(canyonSeed.noise2D, x * 0.025, side * 7.1, 2);
      if (dist <= riverHalfWidth) {
        const bedDip = 1.5 * (1 - dist / riverHalfWidth);
        h = Math.max(5, Math.round(floorH - bedDip));
      } else if (dist <= floorEdge) {
        const bankT = (dist - riverHalfWidth) / Math.max(1, floorEdge - riverHalfWidth);
        h = Math.round(floorH + 3 * smoothstep(0, 1, bankT));
      } else if (dist < hw) {
        const t = (dist - floorEdge) / Math.max(1, hw - floorEdge);
        // 2-3 dramatic cliff tiers with steep rock risers and occasional ledges
        const numSteps = 2 + Math.floor((0.5 + 0.5 * sNoise(x * 0.016, side * 13.7)) * 1.9);
        const warpedT = clamp(
          t + 0.05 * fbm2D(sNoise, x * 0.03, z * 0.03, 2),
          0,
          1,
        );
        const scaled = warpedT * numSteps;
        const stepIdx = Math.floor(scaled);
        const frac = scaled - stepIdx;
        const steepFrac = smoothstep(0.06, 0.18, frac);
        const terracedT = (stepIdx + steepFrac) / numSteps;
        const rawProfile = 0.85 * terracedT + 0.15 * smoothstep(0, 1, warpedT);
        const profile = Math.pow(clamp(rawProfile, 0, 1), 0.85);
        h = Math.round(floorH + 3 + (plateauH - (floorH + 3)) * profile);
      } else {
        h = Math.round(plateauH);
      }

      heights[z * WORLD_X + x] = clamp(h, 5, WORLD_Y - 6);
    }
  }

  // Compute integer slope (max cardinal difference)
  for (let z = 0; z < WORLD_Z; z++) {
    for (let x = 0; x < WORLD_X; x++) {
      const h = heights[z * WORLD_X + x];
      const hx0 = heights[z * WORLD_X + Math.max(0, x - 1)];
      const hx1 = heights[z * WORLD_X + Math.min(WORLD_X - 1, x + 1)];
      const hz0 = heights[Math.max(0, z - 1) * WORLD_X + x];
      const hz1 = heights[Math.min(WORLD_Z - 1, z + 1) * WORLD_X + x];
      slopes[z * WORLD_X + x] = Math.max(
        Math.abs(h - hx0),
        Math.abs(h - hx1),
        Math.abs(h - hz0),
        Math.abs(h - hz1),
      );
    }
  }

  // Fill voxel columns
  for (let z = 0; z < WORLD_Z; z++) {
    for (let x = 0; x < WORLD_X; x++) {
      const idx2 = z * WORLD_X + x;
      const h = heights[idx2];
      const slope = slopes[idx2];
      const strataOffset = 2.4 * strataSeed.noise2D(x * 0.035, z * 0.035);
      const isFlatGrass = h > WATER_LEVEL + 2 && slope <= 1;
      const isFloorBeach = h <= WATER_LEVEL + 1;

      world.set(x, 0, z, BlockId.BEDROCK, false);

      for (let y = 1; y <= h; y++) {
        let block: BlockId;
        if (y === h) {
          if (isFloorBeach) {
            block = y <= 8 ? BlockId.GRAVEL : BlockId.SAND;
          } else if (isFlatGrass) {
            block = BlockId.GRASS;
          } else {
            block = strataBlock(y, strataOffset);
          }
        } else if (y >= h - 3 && isFlatGrass) {
          block = BlockId.DIRT;
        } else if (y >= h - 1 && isFloorBeach) {
          block = BlockId.GRAVEL;
        } else {
          block = strataBlock(y, strataOffset);
        }
        world.set(x, y, z, block, false);
      }

      if (h < WATER_LEVEL) {
        for (let y = h + 1; y <= WATER_LEVEL; y++) {
          world.set(x, y, z, BlockId.WATER, false);
        }
      }
    }
  }

  // Determine and flatten 6 platform sites (3 per side)
  const platforms: PlatformSite[] = [];
  for (const side of [0, 1] as const) {
    for (let index = 0; index < PLATFORM_X.length; index++) {
      const px = PLATFORM_X[index];
      const cz = centerArr[px];
      const hw = hwArr[px];
      // Place pad right on the canyon rim overlooking the gorge
      const rawZ = side === 0 ? Math.floor(cz - hw) : Math.ceil(cz + hw);
      const pz = clamp(rawZ, 6, WORLD_Z - 7);
      const floorY = clamp(heights[pz * WORLD_X + px], 32, WORLD_Y - 12);

      // Flatten 7x7 pad to floorY and ensure unobstructed sightline toward canyon
      for (let dz = -3; dz <= 3; dz++) {
        for (let dx = -3; dx <= 3; dx++) {
          const wx = px + dx;
          const wz = pz + dz;
          if (wx < 0 || wx >= WORLD_X || wz < 0 || wz >= WORLD_Z) continue;
          const strataOffset = 2.4 * strataSeed.noise2D(wx * 0.035, wz * 0.035);
          for (let y = 1; y < floorY - 1; y++) {
            if (world.get(wx, y, wz) === BlockId.AIR) {
              world.set(wx, y, wz, strataBlock(y, strataOffset), false);
            }
          }
          world.set(wx, floorY - 1, wz, BlockId.STONE, false);
          world.set(wx, floorY, wz, BlockId.COBBLE, false);
          for (let y = floorY + 1; y < WORLD_Y; y++) {
            world.set(wx, y, wz, BlockId.AIR, false);
          }
          heights[wz * WORLD_X + wx] = floorY;
        }
      }

      const dirSign = side === 0 ? 1 : -1;
      for (let step = 4; step <= 8; step++) {
        const wz = pz + dirSign * step;
        if (wz < 0 || wz >= WORLD_Z) continue;
        for (let dx = -3; dx <= 3; dx++) {
          const wx = px + dx;
          if (wx < 0 || wx >= WORLD_X) continue;
          for (let y = floorY + 1; y < WORLD_Y; y++) {
            world.set(wx, y, wz, BlockId.AIR, false);
          }
          if (heights[wz * WORLD_X + wx] > floorY) {
            heights[wz * WORLD_X + wx] = floorY;
          }
        }
      }

      platforms.push(createPlatformSite(side, index, px, pz, floorY));
    }
  }

  // Place trees on plateaus using jittered 5m grid
  const cell = 5;
  for (let gz = 2; gz < WORLD_Z - 2; gz += cell) {
    for (let gx = 2; gx < WORLD_X - 2; gx += cell) {
      const cluster = treeSeed.noise2D(gx * 0.035, gz * 0.035);
      if (cluster < -0.15) continue;

      const jx = Math.floor(hash2i(gx, gz, seed + 101) * 3) - 1;
      const jz = Math.floor(hash2i(gx, gz, seed + 202) * 3) - 1;
      const tx = clamp(gx + jx, 3, WORLD_X - 4);
      const tz = clamp(gz + jz, 3, WORLD_Z - 4);

      // Density gate
      const density = hash2i(gx, gz, seed + 303);
      if (density > 0.42 + 0.35 * cluster) continue;

      // Keep clear of rim edge (>= 3m)
      const distFromCenter = Math.abs(tz - centerArr[tx]);
      if (distFromCenter < hwArr[tx] + 3) continue;

      // Keep clear of platforms (>= 10m)
      let nearPlatform = false;
      for (const p of platforms) {
        if (Math.hypot(tx - p.x, tz - p.z) < 10) {
          nearPlatform = true;
          break;
        }
      }
      if (nearPlatform) continue;

      const baseY = heights[tz * WORLD_X + tx];
      const slope = slopes[tz * WORLD_X + tx];
      if (slope > 1 || world.get(tx, baseY, tz) !== BlockId.GRASS) continue;

      const biome = treeSeed.noise2D(tx * 0.015 + 31.2, tz * 0.015 - 14.8);
      const variant = hash2i(tx, tz, seed + 404);
      if (biome > 0.05) {
        placeSpruceTree(world, tx, baseY + 1, tz, variant);
      } else {
        placeOakTree(world, tx, baseY + 1, tz, variant);
      }
    }
  }

  world.markAllDirty();

  return {
    seed,
    world,
    platforms,
    canyonCenterZ,
    canyonHalfWidth,
  };
}

function strataBlock(y: number, offset: number): BlockId {
  const band = Math.floor((y + offset) / 4);
  const idx = ((band % STRATA_CYCLE.length) + STRATA_CYCLE.length) % STRATA_CYCLE.length;
  return STRATA_CYCLE[idx];
}

function placeOakTree(world: VoxelWorld, x: number, y: number, z: number, r: number): void {
  const height = 4 + Math.floor(r * 3); // 4..6
  if (y + height + 2 >= WORLD_Y) return;

  for (let dy = 0; dy < height; dy++) {
    world.set(x, y + dy, z, BlockId.LOG_OAK, false);
  }
  const topY = y + height;
  for (let dy = -2; dy <= 1; dy++) {
    const rad = dy === 1 ? 1 : 2;
    for (let dz = -rad; dz <= rad; dz++) {
      for (let dx = -rad; dx <= rad; dx++) {
        if (Math.abs(dx) === rad && Math.abs(dz) === rad && (dy === -2 || dy === 0)) continue;
        if (dx === 0 && dz === 0 && dy < 0) continue;
        const wx = x + dx;
        const wy = topY + dy;
        const wz = z + dz;
        if (world.inBounds(wx, wy, wz) && world.get(wx, wy, wz) === BlockId.AIR) {
          world.set(wx, wy, wz, BlockId.LEAVES_OAK, false);
        }
      }
    }
  }
}

function placeSpruceTree(world: VoxelWorld, x: number, y: number, z: number, r: number): void {
  const height = 6 + Math.floor(r * 4); // 6..9
  if (y + height + 1 >= WORLD_Y) return;

  for (let dy = 0; dy < height; dy++) {
    world.set(x, y + dy, z, BlockId.LOG_SPRUCE, false);
  }

  const startLeaves = 2;
  for (let dy = startLeaves; dy <= height + 1; dy++) {
    const progress = (dy - startLeaves) / Math.max(1, height + 1 - startLeaves);
    const rad = dy === height + 1 ? 0 : progress < 0.35 ? 2 : progress < 0.75 ? 1 : 1;
    const wy = y + dy;
    if (wy >= WORLD_Y) continue;
    for (let dz = -rad; dz <= rad; dz++) {
      for (let dx = -rad; dx <= rad; dx++) {
        if (rad === 2 && Math.abs(dx) === 2 && Math.abs(dz) === 2) continue;
        if (rad === 1 && Math.abs(dx) === 1 && Math.abs(dz) === 1 && dy % 2 === 1) continue;
        if (dx === 0 && dz === 0 && dy < height) continue;
        const wx = x + dx;
        const wz = z + dz;
        if (world.inBounds(wx, wy, wz) && world.get(wx, wy, wz) === BlockId.AIR) {
          world.set(wx, wy, wz, BlockId.LEAVES_SPRUCE, false);
        }
      }
    }
  }
}
