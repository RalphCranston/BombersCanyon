export const WORLD_X = 256;
export const WORLD_Z = 192;
export const WORLD_Y = 64;
export const CHUNK = 16;

export const CHUNKS_X = WORLD_X / CHUNK; // 16
export const CHUNKS_Z = WORLD_Z / CHUNK; // 12
export const TOTAL_CHUNKS = CHUNKS_X * CHUNKS_Z; // 192

export const PLATFORM_X = [48, 128, 208] as const;
export const PLATFORM_DECK_OFFSET = 3;
export const PLAYER_EYE_HEIGHT = 1.6;

export const WATER_LEVEL = 10;

// Normalized (-0.4, 0.8, -0.45) — warm afternoon sun
const rawSun = { x: -0.4, y: 0.8, z: -0.45 };
const sunLen = Math.hypot(rawSun.x, rawSun.y, rawSun.z);
export const SUN_DIR = {
  x: rawSun.x / sunLen,
  y: rawSun.y / sunLen,
  z: rawSun.z / sunLen,
} as const;
