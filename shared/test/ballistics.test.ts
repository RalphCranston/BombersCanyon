import { describe, expect, it } from 'vitest';
import {
  BlockId,
  MAX_DRAW_METERS,
  MAX_LAUNCH_SPEED,
  MIN_DRAW_METERS,
  MIN_LAUNCH_SPEED,
  WATER_LEVEL,
  VoxelWorld,
  carveCrater,
  drawToSpeed,
  simulateArrow,
} from '../src/index.js';

function makeFlatWorld(floorY = 20): VoxelWorld {
  const world = new VoxelWorld();
  for (let z = 0; z < 192; z++) {
    for (let x = 0; x < 256; x++) {
      world.set(x, 0, z, BlockId.BEDROCK, false);
      for (let y = 1; y <= floorY; y++) {
        world.set(x, y, z, y === floorY ? BlockId.GRASS : BlockId.STONE, false);
      }
    }
  }
  world.consumeDirtyChunks();
  return world;
}

describe('ballistics and craters', () => {
  it('maps draw length linearly to launch speed with clamping', () => {
    expect(drawToSpeed(0)).toBe(MIN_LAUNCH_SPEED);
    expect(drawToSpeed(MIN_DRAW_METERS)).toBe(MIN_LAUNCH_SPEED);
    expect(drawToSpeed(MAX_DRAW_METERS)).toBe(MAX_LAUNCH_SPEED);
    expect(drawToSpeed(2)).toBe(MAX_LAUNCH_SPEED);
    const mid = (MIN_DRAW_METERS + MAX_DRAW_METERS) / 2;
    expect(drawToSpeed(mid)).toBeCloseTo((MIN_LAUNCH_SPEED + MAX_LAUNCH_SPEED) / 2, 5);
  });

  it('hits flat terrain at expected ballistic range and flight time', () => {
    const world = makeFlatWorld(20);
    // Launch from y=21 at 45 degrees with speed 30 m/s -> range ≈ 30^2 / 9.81 ≈ 91.7 m
    const speed = 30;
    const vx = 0;
    const vy = speed * Math.SQRT1_2;
    const vz = speed * Math.SQRT1_2;
    const res = simulateArrow(world, { x: 128, y: 21.5, z: 30 }, { x: vx, y: vy, z: vz }, { x: 0, y: 0, z: 0 });

    expect(res.hit).toBe('terrain');
    expect(res.impact.z - 30).toBeGreaterThan(85);
    expect(res.impact.z - 30).toBeLessThan(98);
    expect(res.flightTime).toBeGreaterThan(4.0);
    expect(res.flightTime).toBeLessThan(4.8);
  });

  it('deflects arrow trajectory along horizontal wind', () => {
    const world = makeFlatWorld(20);
    const origin = { x: 128, y: 22, z: 30 };
    const vel = { x: 0, y: 20, z: 25 };

    const calm = simulateArrow(world, origin, vel, { x: 0, y: 0, z: 0 });
    const windy = simulateArrow(world, origin, vel, { x: 3.5, y: 0, z: 0 });

    expect(calm.hit).toBe('terrain');
    expect(windy.hit).toBe('terrain');
    expect(windy.impact.x).toBeGreaterThan(calm.impact.x + 15);
  });

  it('detects water hits and out-of-bounds shots', () => {
    const world = new VoxelWorld();
    for (let z = 0; z < 192; z++) {
      for (let x = 0; x < 256; x++) {
        world.set(x, 0, z, BlockId.BEDROCK, false);
        for (let y = 1; y <= WATER_LEVEL; y++) {
          world.set(x, y, z, BlockId.WATER, false);
        }
      }
    }

    const splash = simulateArrow(world, { x: 128, y: 15, z: 50 }, { x: 0, y: 5, z: 10 }, { x: 0, y: 0, z: 0 });
    expect(splash.hit).toBe('water');

    const oob = simulateArrow(world, { x: 128, y: 40, z: 185 }, { x: 0, y: 10, z: 30 }, { x: 0, y: 0, z: 0 });
    expect(oob.hit).toBe('oob');
  });

  it('carves craters, preserves bedrock, scorches outer blocks, and marks dirty chunks', () => {
    const world = makeFlatWorld(10);
    const crater = carveCrater(world, { x: 16.5, y: 4, z: 16.5 }, 4.5, 42);

    expect(crater.removed.length).toBeGreaterThan(50);
    expect(crater.patches.length).toBeGreaterThan(crater.removed.length);
    // Bedrock at y=0 must remain intact
    expect(world.get(16, 0, 16)).toBe(BlockId.BEDROCK);
    // Center at y=4 should be air
    expect(world.get(16, 4, 16)).toBe(BlockId.AIR);
    // Outer scorch should create some CHARRED blocks
    expect(crater.patches.some((p) => p.b === BlockId.CHARRED)).toBe(true);
    // Border crater at x=16,z=16 should mark chunk (1,1) and neighbor chunks (0,1),(1,0) dirty
    const keys = new Set(crater.dirtyChunks.map((c) => `${c.cx},${c.cz}`));
    expect(keys.has('1,1')).toBe(true);
    expect(keys.has('0,1')).toBe(true);
    expect(keys.has('1,0')).toBe(true);
  });

  it('destroys severed trees without leaving floating canopies', () => {
    const world = makeFlatWorld(10);
    // Build a tall oak tree at (50, 11..16, 50) with leaves up to y=17
    for (let y = 11; y <= 16; y++) {
      world.set(50, y, 50, BlockId.LOG_OAK, false);
    }
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        world.set(50 + dx, 17, 50 + dz, BlockId.LEAVES_OAK, false);
      }
    }
    world.consumeDirtyChunks();

    // Blast crater at base of trunk (y=9.5, below top canopy)
    carveCrater(world, { x: 50.5, y: 9.5, z: 50.5 }, 4.0, 1);

    // Upper trunk & canopy should be completely cleared
    expect(world.get(50, 16, 50)).toBe(BlockId.AIR);
    expect(world.get(50, 17, 50)).toBe(BlockId.AIR);
    expect(world.get(51, 17, 51)).toBe(BlockId.AIR);
  });
});
