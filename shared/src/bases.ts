import { BLOCK_LIST, BlockId } from './blocks.js';
import { WATER_LEVEL, WORLD_X, WORLD_Y, WORLD_Z } from './constants.js';
import type { Vec3 } from './ballistics.js';
import { BLAST_RADIUS, type VoxelPatch } from './explosion.js';
import type { Side } from './platforms.js';
import type { GeneratedWorld } from './terrain.js';
import { VoxelWorld } from './world.js';

export type BaseKind = 'fortress' | 'barn' | 'windmill' | 'cottage' | 'watchtower';

export const BASE_KINDS: readonly BaseKind[] = [
  'fortress',
  'barn',
  'windmill',
  'cottage',
  'watchtower',
];

export interface BaseSpec {
  label: string;
  width: number;
  depth: number;
  height: number;
  maxHp: number;
}

export const BASE_SPECS: Record<BaseKind, BaseSpec> = {
  fortress: { label: 'Fortress', width: 9, depth: 7, height: 7, maxHp: 160 },
  barn: { label: 'Barn', width: 7, depth: 5, height: 6, maxHp: 130 },
  windmill: { label: 'Windmill', width: 5, depth: 5, height: 8, maxHp: 110 },
  cottage: { label: 'Cottage', width: 5, depth: 5, height: 5, maxHp: 90 },
  watchtower: { label: 'Watchtower', width: 3, depth: 3, height: 6, maxHp: 70 },
};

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

export interface SlippedBaseEvent {
  base: PlacedBase;
  drop: number;
  fallDamage: number;
  patches: VoxelPatch[];
}

function buildTemplates(): Record<BaseKind, BaseVoxel[]> {
  // 1. Fortress (9x7x7) - Flagship Battleship target
  const fortress: BaseVoxel[] = [];
  for (let dy = 0; dy < 4; dy++) {
    for (let dz = -3; dz <= 3; dz++) {
      for (let dx = -4; dx <= 4; dx++) {
        const outer = Math.abs(dx) === 4 || Math.abs(dz) === 3;
        const corner = Math.abs(dx) >= 3 && Math.abs(dz) >= 2;
        if (!outer && dy > 0 && !(dy === 2 && Math.abs(dx) <= 2 && Math.abs(dz) <= 1)) continue;
        if (dy < 2 && dz === 3 && Math.abs(dx) <= 1) continue; // gate
        fortress.push({
          dx,
          dy,
          dz,
          block: corner ? BlockId.COBBLE : dy === 0 ? BlockId.STONE : BlockId.PLANK,
        });
      }
    }
  }
  for (const cx of [-4, 4]) {
    for (const cz of [-3, 3]) {
      for (let dy = 4; dy <= 6; dy++) {
        fortress.push({ dx: cx, dy, dz: cz, block: dy === 6 ? BlockId.ROOF_TILE : BlockId.COBBLE });
      }
    }
  }
  for (let dx = -3; dx <= 3; dx += 2) {
    fortress.push({ dx, dy: 4, dz: -3, block: BlockId.COBBLE });
    fortress.push({ dx, dy: 4, dz: 3, block: BlockId.COBBLE });
  }

  // 2. Barn (7x5x6)
  const barn: BaseVoxel[] = [];
  for (let dy = 0; dy < 4; dy++) {
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -3; dx <= 3; dx++) {
        const edge = Math.abs(dx) === 3 || Math.abs(dz) === 2;
        if (!edge) continue;
        if (dy < 2 && dz === 2 && dx === 0) continue;
        barn.push({
          dx,
          dy,
          dz,
          block:
            dy === 0
              ? BlockId.COBBLE
              : Math.abs(dx) === 3 && Math.abs(dz) === 2
                ? BlockId.LOG_OAK
                : BlockId.ROOF_TILE,
        });
      }
    }
  }
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -3; dx <= 3; dx++) {
      barn.push({ dx, dy: 4, dz, block: BlockId.PLANK });
    }
    for (let dx = -1; dx <= 1; dx++) {
      barn.push({ dx, dy: 5, dz, block: BlockId.PLANK });
    }
  }

  // 3. Windmill (5x5x8)
  const windmill: BaseVoxel[] = [];
  for (let dy = 0; dy < 6; dy++) {
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dz === 0 && dy < 5) continue;
        windmill.push({
          dx,
          dy,
          dz,
          block: dy < 2 ? BlockId.STONE : BlockId.PLANK,
        });
      }
    }
  }
  for (const s of [-2, -1, 1, 2]) {
    windmill.push({ dx: s, dy: 5, dz: 2, block: BlockId.LOG_OAK });
    windmill.push({ dx: 0, dy: 5 + s, dz: 2, block: BlockId.LOG_OAK });
  }
  windmill.push({ dx: 0, dy: 5, dz: 2, block: BlockId.COBBLE });
  windmill.push({ dx: 0, dy: 6, dz: 0, block: BlockId.ROOF_TILE });

  // 4. Cottage (5x5x5)
  const cottage: BaseVoxel[] = [];
  for (let dy = 0; dy < 3; dy++) {
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const edge = Math.abs(dx) === 2 || Math.abs(dz) === 2;
        if (!edge) continue;
        if (dy === 1 && dz === 2 && dx === 0) continue;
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

  // 5. Watchtower (3x3x6) - Smallest Battleship target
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
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      watchtower.push({ dx, dy: 5, dz, block: BlockId.ROOF_TILE });
    }
  }

  return { fortress, barn, windmill, cottage, watchtower };
}

export const BASE_TEMPLATES: Record<BaseKind, BaseVoxel[]> = buildTemplates();

export function getRotatedHalfExtents(
  kind: BaseKind,
  rotation: 0 | 1 | 2 | 3,
): { halfX: number; halfZ: number } {
  const spec = BASE_SPECS[kind];
  const rx = Math.floor(spec.width / 2);
  const rz = Math.floor(spec.depth / 2);
  return rotation % 2 === 1 ? { halfX: rz, halfZ: rx } : { halfX: rx, halfZ: rz };
}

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
  const maxHp = BASE_SPECS[kind].maxHp;
  return {
    id,
    side,
    kind,
    x,
    y,
    z,
    rotation,
    hp: maxHp,
    maxHp,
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
  kind: BaseKind = 'cottage',
  rotation: 0 | 1 | 2 | 3 = 0,
): PlacementCheck {
  const { halfX, halfZ } = getRotatedHalfExtents(kind, rotation);

  if (
    x < halfX + 2 ||
    x >= WORLD_X - halfX - 2 ||
    z < halfZ + 2 ||
    z >= WORLD_Z - halfZ - 2
  ) {
    return { valid: false, reason: 'Out of bounds', y: 0 };
  }

  const cz = generated.canyonCenterZ(x);
  const hw = generated.canyonHalfWidth(x);
  const onOwnSide = side === 0 ? z < cz - hw + 12 : z > cz + hw - 12;
  if (!onOwnSide) {
    return { valid: false, reason: 'Must place on your side', y: 0 };
  }

  let minH = WORLD_Y;
  let maxH = 0;
  for (let dz = -halfZ; dz <= halfZ; dz++) {
    for (let dx = -halfX; dx <= halfX; dx++) {
      const h = terrainSurfaceHeight(world, x + dx, z + dz);
      if (h < minH) minH = h;
      if (h > maxH) maxH = h;
    }
  }

  const centerH = terrainSurfaceHeight(world, x, z);
  if (centerH <= WATER_LEVEL + 1 || centerH >= WORLD_Y - 9) {
    return { valid: false, reason: 'Invalid elevation', y: centerH + 1 };
  }

  const maxSlope = kind === 'fortress' || kind === 'barn' ? 4 : 3;
  if (maxH - minH > maxSlope) {
    return { valid: false, reason: 'Ground too steep', y: centerH + 1 };
  }

  for (const p of generated.platforms) {
    if (Math.hypot(x - p.x, z - p.z) < 9 + halfX * 0.5) {
      return { valid: false, reason: 'Too close to platform', y: centerH + 1 };
    }
  }

  for (const b of existingBases) {
    if (b.side === side && Math.hypot(x - b.x, z - b.z) < 14) {
      return { valid: false, reason: 'Need 14m spacing', y: centerH + 1 };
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
  const { halfX, halfZ } = getRotatedHalfExtents(base.kind, base.rotation);

  for (let dz = -halfZ; dz <= halfZ; dz++) {
    for (let dx = -halfX; dx <= halfX; dx++) {
      const wx = base.x + dx;
      const wz = base.z + dz;
      for (let y = base.y; y < Math.min(WORLD_Y, base.y + 9); y++) {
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
  radius = BLAST_RADIUS,
): BaseDamageEvent[] {
  const events: BaseDamageEvent[] = [];
  const splashRadius = radius + 3.0;

  for (const base of bases) {
    if (base.destroyed) continue;
    const baseDist = Math.hypot(
      base.x + 0.5 - center.x,
      base.y + 2 - center.y,
      base.z + 0.5 - center.z,
    );
    if (baseDist > splashRadius + 6.5) continue;

    const voxels = getBaseWorldVoxels(base);
    const splashDmg = baseDist < splashRadius ? Math.round(18 * (1 - baseDist / splashRadius)) : 0;

    if (!base.revealed) {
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

      const voxelDmg = Math.round(
        base.maxHp * 2.2 * (destroyedCount / Math.max(1, base.totalVoxels)),
      );
      const dmg = Math.max(1, voxelDmg + splashDmg);

      base.revealed = true;
      base.hp = Math.max(0, base.hp - dmg);
      base.aliveVoxels = Math.max(0, base.totalVoxels - destroyedCount);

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

    let newAlive = 0;
    for (const v of voxels) {
      if (BLOCK_LIST[world.get(v.x, v.y, v.z)].solid) {
        newAlive++;
      }
    }

    const destroyedDelta = Math.max(0, base.aliveVoxels - newAlive);
    base.aliveVoxels = newAlive;
    const voxelDmg = Math.round(
      base.maxHp * 2.2 * (destroyedDelta / Math.max(1, base.totalVoxels)),
    );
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

export function settleBasesAfterCrater(
  world: VoxelWorld,
  bases: PlacedBase[],
  center: Vec3,
  radius = BLAST_RADIUS,
): SlippedBaseEvent[] {
  const slipped: SlippedBaseEvent[] = [];

  for (const base of bases) {
    if (base.side === 1 && !base.revealed) continue;
    const baseDist = Math.hypot(
      base.x + 0.5 - center.x,
      base.y + 2 - center.y,
      base.z + 0.5 - center.z,
    );
    if (baseDist > radius + 9.5) continue;

    const surviving: Array<{ x: number; y: number; z: number; block: BlockId }> = [];
    for (const v of getBaseWorldVoxels(base)) {
      if (!world.inBounds(v.x, v.y, v.z)) continue;
      const cur = world.get(v.x, v.y, v.z);
      if (BLOCK_LIST[cur].solid) {
        surviving.push({ x: v.x, y: v.y, z: v.z, block: cur });
      }
    }
    if (surviving.length === 0) continue;

    const { halfX, halfZ } = getRotatedHalfExtents(base.kind, base.rotation);
    let totalCols = 0;
    let unsupportedCols = 0;
    let sumSupportY = 0;

    for (let dz = -halfZ; dz <= halfZ; dz++) {
      for (let dx = -halfX; dx <= halfX; dx++) {
        const wx = base.x + dx;
        const wz = base.z + dz;
        if (wx < 0 || wx >= WORLD_X || wz < 0 || wz >= WORLD_Z) continue;
        totalCols++;

        let supportY = 0;
        for (let y = base.y - 1; y >= 1; y--) {
          if (BLOCK_LIST[world.get(wx, y, wz)].solid) {
            supportY = y;
            break;
          }
        }
        if (supportY < base.y - 1) {
          unsupportedCols++;
        }
        sumSupportY += supportY;
      }
    }

    if (totalCols === 0 || unsupportedCols / totalCols < 0.38) continue;

    const targetBaseY = Math.max(2, Math.round(sumSupportY / totalCols) + 1);
    if (targetBaseY >= base.y) continue;

    const drop = base.y - targetBaseY;
    const patches: VoxelPatch[] = [];

    for (const sv of surviving) {
      world.set(sv.x, sv.y, sv.z, BlockId.AIR, true);
      patches.push({ x: sv.x, y: sv.y, z: sv.z, b: BlockId.AIR });
    }

    base.y = targetBaseY;

    for (const sv of surviving) {
      const ny = sv.y - drop;
      if (ny < 1) continue;
      world.set(sv.x, ny, sv.z, sv.block, true);
      patches.push({ x: sv.x, y: ny, z: sv.z, b: sv.block });
    }

    const fallDamage = !base.destroyed ? drop * 12 : 0;
    if (fallDamage > 0) {
      base.hp = Math.max(0, base.hp - fallDamage);
      if (base.hp === 0) base.destroyed = true;
    }

    slipped.push({ base, drop, fallDamage, patches });
  }

  return slipped;
}
