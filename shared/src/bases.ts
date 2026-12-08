import { BLOCK_LIST, BlockId } from './blocks.js';
import { WATER_LEVEL, WORLD_X, WORLD_Y, WORLD_Z } from './constants.js';
import type { Vec3 } from './ballistics.js';
import type { VoxelPatch } from './explosion.js';
import type { Side } from './platforms.js';
import type { GeneratedWorld } from './terrain.js';
import { VoxelWorld } from './world.js';

export type BaseKind = 'cottage' | 'watchtower' | 'barn' | 'windmill' | 'bunker';

export const BASE_KINDS: readonly BaseKind[] = [
  'cottage',
  'watchtower',
  'barn',
  'windmill',
  'bunker',
];

export interface BaseVoxel {
  dx: number;
  dy: number;
  dz: number;
  block: BlockId;
}

export interface PlacedBase {
  id: string;
  side: Side;
  kind: BaseKind;
  x: number;
  y: number; // ground block top + 1 (base dy=0 rests at y)
  z: number;
  rotation: 0 | 1 | 2 | 3;
  hp: number;
  maxHp: number;
  revealed: boolean;
  destroyed: boolean;
  totalVoxels: number;
  aliveVoxels: number;
}

export interface PlacementCheck {
  valid: boolean;
  reason?: string;
  y: number;
}

export interface BaseDamageEvent {
  base: PlacedBase;
  damage: number;
  newlyRevealed: boolean;
  newlyDestroyed: boolean;
  revealedPatches: VoxelPatch[];
}

function buildTemplates(): Record<BaseKind, BaseVoxel[]> {
  const cottage: BaseVoxel[] = [];
  for (let dy = 0; dy < 3; dy++) {
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const edge = Math.abs(dx) === 2 || Math.abs(dz) === 2;
        if (!edge) continue;
        if (dy === 1 && dz === 2 && dx === 0) continue; // doorway
        const corner = Math.abs(dx) === 2 && Math.abs(dz) === 2;
        cottage.push({
          dx,
          dy,
          dz,
          block: dy === 0 ? BlockId.COBBLE : corner ? BlockId.LOG_OAK : BlockId.PLANK,
        });
      }
    }
  }
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      cottage.push({ dx, dy: 3, dz, block: BlockId.ROOF_TILE });
      if (Math.abs(dx) <= 1 && Math.abs(dz) <= 1) {
        cottage.push({ dx, dy: 4, dz, block: BlockId.ROOF_TILE });
      }
    }
  }

  const watchtower: BaseVoxel[] = [];
  for (let dy = 0; dy < 5; dy++) {
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dz === 0 && dy < 4) continue;
        const corner = Math.abs(dx) === 1 && Math.abs(dz) === 1;
        watchtower.push({
          dx,
          dy,
          dz,
          block: dy < 2 ? BlockId.COBBLE : corner ? BlockId.LOG_SPRUCE : BlockId.PLANK,
        });
      }
    }
  }
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      if (Math.abs(dx) === 2 || Math.abs(dz) === 2) {
        watchtower.push({ dx, dy: 5, dz, block: BlockId.ROOF_TILE });
      }
    }
  }
  watchtower.push({ dx: 0, dy: 5, dz: 0, block: BlockId.ROOF_TILE });

  const barn: BaseVoxel[] = [];
  for (let dy = 0; dy < 3; dy++) {
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const edge = Math.abs(dx) === 2 || Math.abs(dz) === 2;
        if (!edge) continue;
        if (dy < 2 && dz === 2 && Math.abs(dx) === 0) continue;
        barn.push({
          dx,
          dy,
          dz,
          block: dy === 0 ? BlockId.COBBLE : BlockId.ROOF_TILE,
        });
      }
    }
  }
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      barn.push({ dx, dy: 3, dz, block: BlockId.PLANK });
    }
    for (let dx = -1; dx <= 1; dx++) {
      barn.push({ dx, dy: 4, dz, block: BlockId.PLANK });
    }
  }

  const windmill: BaseVoxel[] = [];
  for (let dy = 0; dy < 5; dy++) {
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dz === 0 && dy < 4) continue;
        windmill.push({
          dx,
          dy,
          dz,
          block: dy < 2 ? BlockId.STONE : BlockId.PLANK,
        });
      }
    }
  }
  // Sail arms facing +Z
  for (const s of [-2, -1, 1, 2]) {
    windmill.push({ dx: s, dy: 4, dz: 2, block: BlockId.LOG_OAK });
    windmill.push({ dx: 0, dy: 4 + s, dz: 2, block: BlockId.LOG_OAK });
  }
  windmill.push({ dx: 0, dy: 4, dz: 2, block: BlockId.COBBLE });
  windmill.push({ dx: 0, dy: 5, dz: 0, block: BlockId.ROOF_TILE });

  const bunker: BaseVoxel[] = [];
  for (let dy = 0; dy < 2; dy++) {
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const edge = Math.abs(dx) === 2 || Math.abs(dz) === 2;
        if (!edge && dy === 0) continue;
        if (dy === 1 && dz === 2 && Math.abs(dx) <= 1) continue;
        bunker.push({
          dx,
          dy,
          dz,
          block: dy === 1 && !edge ? BlockId.COBBLE : BlockId.STONE,
        });
      }
    }
  }
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      bunker.push({ dx, dy: 2, dz, block: BlockId.COBBLE });
    }
  }

  return { cottage, watchtower, barn, windmill, bunker };
}

export const BASE_TEMPLATES: Record<BaseKind, BaseVoxel[]> = buildTemplates();

function rotateOffset(dx: number, dz: number, rot: 0 | 1 | 2 | 3): [number, number] {
  if (rot === 0) return [dx, dz];
  if (rot === 1) return [-dz, dx];
  if (rot === 2) return [-dx, -dz];
  return [dz, -dx];
}

export function getBaseWorldVoxels(
  base: Pick<PlacedBase, 'kind' | 'x' | 'y' | 'z' | 'rotation'>,
): Array<{ x: number; y: number; z: number; block: BlockId }> {
  const tmpl = BASE_TEMPLATES[base.kind];
  const out: Array<{ x: number; y: number; z: number; block: BlockId }> = [];
  for (const v of tmpl) {
    const [rx, rz] = rotateOffset(v.dx, v.dz, base.rotation);
    out.push({
      x: base.x + rx,
      y: base.y + v.dy,
      z: base.z + rz,
      block: v.block,
    });
  }
  return out;
}

export function createPlacedBase(
  id: string,
  side: Side,
  kind: BaseKind,
  x: number,
  y: number,
  z: number,
  rotation: 0 | 1 | 2 | 3,
): PlacedBase {
  const totalVoxels = BASE_TEMPLATES[kind].length;
  return {
    id,
    side,
    kind,
    x,
    y,
    z,
    rotation,
    hp: 100,
    maxHp: 100,
    revealed: side === 0,
    destroyed: false,
    totalVoxels,
    aliveVoxels: totalVoxels,
  };
}

export function validateBasePlacement(
  world: VoxelWorld,
  generated: GeneratedWorld,
  side: Side,
  x: number,
  z: number,
  existingBases: readonly PlacedBase[],
): PlacementCheck {
  if (x < 4 || x >= WORLD_X - 4 || z < 4 || z >= WORLD_Z - 4) {
    return { valid: false, reason: 'Out of bounds', y: 0 };
  }

  const cz = generated.canyonCenterZ(x);
  const hw = generated.canyonHalfWidth(x);
  // Own side only (allows ledges up to 12m inside the canyon rim)
  const onOwnSide = side === 0 ? z < cz - hw + 12 : z > cz + hw - 12;
  if (!onOwnSide) {
    return { valid: false, reason: 'Must place on your side', y: 0 };
  }

  // Ground height & flatness across 5x5 footprint
  let minH = WORLD_Y;
  let maxH = 0;
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      const h = terrainSurfaceHeight(world, x + dx, z + dz);
      if (h < minH) minH = h;
      if (h > maxH) maxH = h;
    }
  }

  const centerH = terrainSurfaceHeight(world, x, z);
  if (centerH <= WATER_LEVEL + 1 || centerH >= WORLD_Y - 8) {
    return { valid: false, reason: 'Invalid elevation', y: centerH + 1 };
  }

  if (maxH - minH > 3) {
    return { valid: false, reason: 'Ground too steep', y: centerH + 1 };
  }

  for (const p of generated.platforms) {
    if (Math.hypot(x - p.x, z - p.z) < 9) {
      return { valid: false, reason: 'Too close to platform', y: centerH + 1 };
    }
  }

  for (const b of existingBases) {
    if (b.side === side && Math.hypot(x - b.x, z - b.z) < 15) {
      return { valid: false, reason: 'Need 15m spacing', y: centerH + 1 };
    }
  }

  return { valid: true, y: centerH + 1 };
}

function terrainSurfaceHeight(world: VoxelWorld, x: number, z: number): number {
  for (let y = WORLD_Y - 1; y >= 0; y--) {
    const b = world.get(x, y, z);
    if (
      b !== BlockId.AIR &&
      b !== BlockId.WATER &&
      b !== BlockId.LEAVES_OAK &&
      b !== BlockId.LEAVES_SPRUCE &&
      b !== BlockId.LOG_OAK &&
      b !== BlockId.LOG_SPRUCE
    ) {
      return y;
    }
  }
  return 0;
}

export function stampBase(
  world: VoxelWorld,
  base: PlacedBase,
  trackDirty = true,
  skipInsideRadius?: { center: Vec3; radius: number },
): VoxelPatch[] {
  const patches: VoxelPatch[] = [];

  // Clear trees/leaves immediately in 5x5 above base.y and level shallow foundation under base
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      const wx = base.x + dx;
      const wz = base.z + dz;
      for (let y = base.y; y < Math.min(WORLD_Y, base.y + 8); y++) {
        const cur = world.get(wx, y, wz);
        if (
          cur === BlockId.LOG_OAK ||
          cur === BlockId.LEAVES_OAK ||
          cur === BlockId.LOG_SPRUCE ||
          cur === BlockId.LEAVES_SPRUCE
        ) {
          world.set(wx, y, wz, BlockId.AIR, trackDirty);
          patches.push({ x: wx, y, z: wz, b: BlockId.AIR });
        }
      }
      for (let d = 1; d <= 2; d++) {
        const fy = base.y - d;
        if (fy >= 1 && !BLOCK_LIST[world.get(wx, fy, wz)].solid) {
          world.set(wx, fy, wz, BlockId.STONE, trackDirty);
          patches.push({ x: wx, y: fy, z: wz, b: BlockId.STONE });
        }
      }
    }
  }

  for (const v of getBaseWorldVoxels(base)) {
    if (!world.inBounds(v.x, v.y, v.z)) continue;
    if (skipInsideRadius) {
      const d = Math.hypot(
        v.x + 0.5 - skipInsideRadius.center.x,
        v.y + 0.5 - skipInsideRadius.center.y,
        v.z + 0.5 - skipInsideRadius.center.z,
      );
      if (d < skipInsideRadius.radius) {
        continue;
      }
    }
    world.set(v.x, v.y, v.z, v.block, trackDirty);
    patches.push({ x: v.x, y: v.y, z: v.z, b: v.block });
  }

  return patches;
}

export function evaluateBaseDamage(
  world: VoxelWorld,
  bases: PlacedBase[],
  center: Vec3,
  radius = 4.5,
): BaseDamageEvent[] {
  const events: BaseDamageEvent[] = [];

  for (const base of bases) {
    if (base.destroyed) continue;
    const baseDist = Math.hypot(
      base.x + 0.5 - center.x,
      base.y + 2 - center.y,
      base.z + 0.5 - center.z,
    );
    if (baseDist > radius + 7.5) continue;

    const voxels = getBaseWorldVoxels(base);
    const splashDmg = baseDist < 7.5 ? Math.round(15 * (1 - baseDist / 7.5)) : 0;

    if (!base.revealed) {
      // Unrevealed enemy base: compute how many template cells fall inside crater radius
      let destroyedCount = 0;
      for (const v of voxels) {
        const vd = Math.hypot(
          v.x + 0.5 - center.x,
          v.y + 0.5 - center.y,
          v.z + 0.5 - center.z,
        );
        if (vd < radius + 0.65) {
          destroyedCount++;
        }
      }
      if (destroyedCount === 0 && splashDmg === 0) continue;

      const voxelDmg = Math.round(250 * (destroyedCount / Math.max(1, base.totalVoxels)));
      const dmg = Math.max(1, voxelDmg + splashDmg);

      base.revealed = true;
      base.hp = Math.max(0, base.hp - dmg);
      base.aliveVoxels = Math.max(0, base.totalVoxels - destroyedCount);

      // Stamp surviving voxels into the world now that the base is revealed
      const revealedPatches = stampBase(world, base, true, { center, radius: radius + 0.65 });

      let newlyDestroyed = false;
      if (base.hp === 0) {
        base.destroyed = true;
        newlyDestroyed = true;
      }

      events.push({
        base,
        damage: dmg,
        newlyRevealed: true,
        newlyDestroyed,
        revealedPatches,
      });
      continue;
    }

    // Already stamped base: count surviving solid template voxels in world
    let newAlive = 0;
    for (const v of voxels) {
      if (BLOCK_LIST[world.get(v.x, v.y, v.z)].solid) {
        newAlive++;
      }
    }

    const destroyedDelta = Math.max(0, base.aliveVoxels - newAlive);
    base.aliveVoxels = newAlive;
    const voxelDmg = Math.round(250 * (destroyedDelta / Math.max(1, base.totalVoxels)));
    const dmg = voxelDmg + splashDmg;
    if (dmg <= 0) continue;

    base.hp = Math.max(0, base.hp - dmg);
    let newlyDestroyed = false;
    if (base.hp === 0 && !base.destroyed) {
      base.destroyed = true;
      newlyDestroyed = true;
    }

    events.push({
      base,
      damage: dmg,
      newlyRevealed: false,
      newlyDestroyed,
      revealedPatches: [],
    });
  }

  return events;
}
