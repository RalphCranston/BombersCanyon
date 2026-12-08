import { PLATFORM_DECK_OFFSET, PLATFORM_X, PLAYER_EYE_HEIGHT } from './constants.js';

export type Side = 0 | 1; // 0 = north (low z), 1 = south (high z)

export interface PlatformSite {
  side: Side;
  index: number; // 0 = west, 1 = centre, 2 = east
  x: number;
  z: number;
  floorY: number;
  facing: 1 | -1; // +1 = looking +Z (south), -1 = looking -Z (north)
  eyeY: number;
}

export function createPlatformSite(
  side: Side,
  index: number,
  x: number,
  z: number,
  floorY: number,
): PlatformSite {
  return {
    side,
    index,
    x,
    z,
    floorY,
    facing: side === 0 ? 1 : -1,
    eyeY: floorY + PLATFORM_DECK_OFFSET + PLAYER_EYE_HEIGHT,
  };
}

export function getPlatformPositions(): readonly number[] {
  return PLATFORM_X;
}
