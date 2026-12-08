import { describe, expect, it } from 'vitest';
import {
  BlockId,
  CHUNK,
  CHUNKS_X,
  CHUNKS_Z,
  WATER_LEVEL,
  WORLD_X,
  WORLD_Z,
  generateWorld,
} from '../src/index.js';

function hashBuffer(buf: Uint8Array): number {
  let h = 2166136261;
  for (let i = 0; i < buf.length; i++) {
    h ^= buf[i];
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

describe('terrain generation', () => {
  it('is deterministic for the same seed and differs for different seeds', () => {
    const a = generateWorld(42);
    const b = generateWorld(42);
    const c = generateWorld(99);

    expect(hashBuffer(a.world.data)).toBe(hashBuffer(b.world.data));
    expect(hashBuffer(a.world.data)).not.toBe(hashBuffer(c.world.data));
  });

  it('generates north and south sides independently (even mirrored)', () => {
    const { world } = generateWorld(42);
    let mirrorMatches = 0;
    let totalSamples = 0;
    for (let x = 8; x < WORLD_X - 8; x += 4) {
      for (let z = 4; z < 40; z += 4) {
        const northH = world.heightAt(x, z);
        const southH = world.heightAt(x, WORLD_Z - 1 - z);
        if (northH === southH) mirrorMatches++;
        totalSamples++;
      }
    }
    expect(mirrorMatches).toBeLessThan(totalSamples * 0.5);
  });

  it('contains river water along the canyon center', () => {
    const { world, canyonCenterZ } = generateWorld(42);
    let waterCols = 0;
    for (let x = 0; x < WORLD_X; x += 4) {
      const cz = Math.round(canyonCenterZ(x));
      if (world.get(x, WATER_LEVEL, cz) === BlockId.WATER) {
        waterCols++;
      }
    }
    expect(waterCols).toBeGreaterThan(WORLD_X / 8);
  });

  it('creates all 6 platforms with flat, solid 7x7 pads', () => {
    const { world, platforms } = generateWorld(42);
    expect(platforms).toHaveLength(6);
    expect(platforms.filter((p) => p.side === 0)).toHaveLength(3);
    expect(platforms.filter((p) => p.side === 1)).toHaveLength(3);

    for (const p of platforms) {
      for (let dz = -3; dz <= 3; dz++) {
        for (let dx = -3; dx <= 3; dx++) {
          const wx = p.x + dx;
          const wz = p.z + dz;
          expect(world.heightAt(wx, wz)).toBe(p.floorY);
          expect(world.get(wx, p.floorY, wz)).toBe(BlockId.COBBLE);
          expect(world.get(wx, p.floorY + 1, wz)).toBe(BlockId.AIR);
        }
      }
    }
  });

  it('marks border neighbor chunks dirty when setting voxels', () => {
    const { world } = generateWorld(42);
    world.consumeDirtyChunks();
    world.set(CHUNK, 20, CHUNK, BlockId.AIR, true);
    const dirty = world.consumeDirtyChunks();
    const keys = new Set(dirty.map((c) => `${c.cx},${c.cz}`));
    expect(keys.has('1,1')).toBe(true);
    expect(keys.has('0,1')).toBe(true);
    expect(keys.has('1,0')).toBe(true);
    expect(CHUNKS_X * CHUNKS_Z).toBe(192);
  });

  it('generates in under 1.5s in Node', () => {
    const start = performance.now();
    generateWorld(12345);
    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThan(1500);
  });
});
