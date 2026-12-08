import { BLOCK_LIST, BlockId } from './blocks.js';
import { WORLD_X, WORLD_Y, WORLD_Z } from './constants.js';
import type { Vec3 } from './ballistics.js';
import { VoxelWorld } from './world.js';

export interface VoxelPatch {
  x: number;
  y: number;
  z: number;
  b: BlockId;
}

export interface RemovedVoxel {
  x: number;
  y: number;
  z: number;
  block: BlockId;
}

export interface CraterResult {
  patches: VoxelPatch[];
  removed: RemovedVoxel[];
  dirtyChunks: Array<{ cx: number; cz: number }>;
}

function hash3i(x: number, y: number, z: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

export function carveCrater(
  world: VoxelWorld,
  center: Vec3,
  radius = 4.5,
  seed = 0,
): CraterResult {
  const minX = Math.max(0, Math.floor(center.x - radius - 2));
  const maxX = Math.min(WORLD_X - 1, Math.ceil(center.x + radius + 2));
  const minY = Math.max(1, Math.floor(center.y - radius - 2));
  const maxY = Math.min(WORLD_Y - 1, Math.ceil(center.y + radius + 2));
  const minZ = Math.max(0, Math.floor(center.z - radius - 2));
  const maxZ = Math.min(WORLD_Z - 1, Math.ceil(center.z + radius + 2));

  const patches: VoxelPatch[] = [];
  const removed: RemovedVoxel[] = [];

  for (let y = minY; y <= maxY; y++) {
    for (let z = minZ; z <= maxZ; z++) {
      for (let x = minX; x <= maxX; x++) {
        const dist = Math.hypot(x + 0.5 - center.x, y + 0.5 - center.y, z + 0.5 - center.z);
        const noisyDist = dist + (hash3i(x, y, z, seed) - 0.5) * 1.4;
        const block = world.get(x, y, z);

        if (noisyDist < radius) {
          if (block !== BlockId.AIR && block !== BlockId.WATER && block !== BlockId.BEDROCK) {
            world.set(x, y, z, BlockId.AIR, true);
            removed.push({ x, y, z, block });
            patches.push({ x, y, z, b: BlockId.AIR });
          }
        } else if (noisyDist <= radius + 1.35) {
          if (
            BLOCK_LIST[block].solid &&
            block !== BlockId.BEDROCK &&
            block !== BlockId.LEAVES_OAK &&
            block !== BlockId.LEAVES_SPRUCE &&
            block !== BlockId.CHARRED &&
            hash3i(x, y, z, seed + 7) < 0.65
          ) {
            world.set(x, y, z, BlockId.CHARRED, true);
            patches.push({ x, y, z, b: BlockId.CHARRED });
          }
        }
      }
    }
  }

  // Loose-earth gravity settle: overhanging soil/sand/gravel slumps into the crater
  const looseSet = new Set<BlockId>([
    BlockId.GRASS,
    BlockId.DIRT,
    BlockId.SAND,
    BlockId.GRAVEL,
  ]);
  const settleMaxY = Math.min(WORLD_Y - 1, maxY + 4);
  for (let z = minZ; z <= maxZ; z++) {
    for (let x = minX; x <= maxX; x++) {
      if (Math.hypot(x + 0.5 - center.x, z + 0.5 - center.z) > radius + 1.5) continue;
      for (let y = 2; y <= settleMaxY; y++) {
        const b = world.get(x, y, z);
        if (!looseSet.has(b)) continue;
        let destY = y;
        while (destY > 1 && world.get(x, destY - 1, z) === BlockId.AIR) {
          destY--;
        }
        if (destY < y) {
          world.set(x, y, z, BlockId.AIR, true);
          patches.push({ x, y, z, b: BlockId.AIR });
          const landed = b === BlockId.GRASS ? BlockId.DIRT : b;
          world.set(x, destY, z, landed, true);
          patches.push({ x, y: destY, z, b: landed });
        }
      }
    }
  }

  return {
    patches,
    removed,
    dirtyChunks: world.consumeDirtyChunks(),
  };
}
