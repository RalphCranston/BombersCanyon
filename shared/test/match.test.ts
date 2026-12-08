import { describe, expect, it } from 'vitest';
import {
  BASES_PER_SIDE,
  BlockId,
  MatchState,
  carveCrater,
  generateWorld,
  simulateArrow,
  validateBasePlacement,
} from '../src/index.js';

describe('bases, AI, and match state machine', () => {
  it('places 5 valid AI bases secretly without stamping them into the world', () => {
    const generated = generateWorld(42);
    const match = new MatchState(generated.world, generated, 42);

    expect(match.aiBases).toHaveLength(BASES_PER_SIDE);
    for (const b of match.aiBases) {
      expect(b.side).toBe(1);
      expect(b.revealed).toBe(false);
      expect(b.hp).toBe(100);
      // Should not be stamped as COBBLE/ROOF_TILE yet in raw terrain
      const others = match.aiBases.filter((o) => o.id !== b.id);
      const check = validateBasePlacement(generated.world, generated, 1, b.x, b.z, others);
      expect(check.valid).toBe(true);
    }
  });

  it('auto-places 5 player bases, transitions to PLAYER_TURN, and reveals damaged AI base on hit', () => {
    const generated = generateWorld(42);
    const match = new MatchState(generated.world, generated, 42);
    expect(match.phase).toBe('PLACEMENT');

    const patches = match.autoPlaceRemainingPlayerBases();
    expect(patches.length).toBeGreaterThan(0);
    expect(match.playerBases).toHaveLength(BASES_PER_SIDE);
    expect(match.phase).toBe('PLAYER_TURN');

    // Player hits an unrevealed AI base
    const target = match.aiBases[0];
    expect(target.revealed).toBe(false);
    expect(match.beginShot(0)).toBe(true);
    expect(match.phase).toBe('RESOLVING');

    const impact = { x: target.x + 0.5, y: target.y + 1.5, z: target.z + 0.5 };
    carveCrater(generated.world, impact, 4.5, 99);
    const res = match.resolveImpact('terrain', impact, 0);

    expect(target.revealed).toBe(true);
    expect(target.hp).toBeLessThan(100);
    expect(res.damageEvents.length).toBeGreaterThanOrEqual(1);
    expect(res.revealedPatches.length).toBeGreaterThan(0);
    // Surviving voxels of revealed AI base should now be stamped in world
    const anyStampedSolid = res.revealedPatches.some((p) => p.b !== BlockId.AIR);
    expect(anyStampedSolid).toBe(true);
  });

  it('computes AI ballistic shots toward North side', () => {
    const generated = generateWorld(42);
    const match = new MatchState(generated.world, generated, 42);
    match.autoPlaceRemainingPlayerBases();

    const plan = match.planAiShot();
    expect(plan.platformIndex).toBeGreaterThanOrEqual(0);
    expect(plan.platformIndex).toBeLessThanOrEqual(2);
    expect(plan.velocity.z).toBeLessThan(0); // aiming north (-Z)

    const sim = simulateArrow(generated.world, plan.origin, plan.velocity, match.wind);
    expect(sim.hit).not.toBe('timeout');
  });

  it('advances turns after resolving settle and ends match when all enemy bases are destroyed', () => {
    const generated = generateWorld(42);
    const match = new MatchState(generated.world, generated, 42);
    match.autoPlaceRemainingPlayerBases();

    // Resolve a harmless miss in river -> should settle into AI_TURN
    match.beginShot(0);
    match.resolveImpact('water', { x: 128, y: 10, z: 96 }, 0);
    expect(match.phase).toBe('RESOLVING');
    const step = match.tick(2.5);
    expect(step.phaseChanged).toBe(true);
    expect(match.phase).toBe('AI_TURN');

    // Destroy all AI bases -> GAME_OVER with winner = 0
    for (const b of match.aiBases) {
      b.revealed = true;
      b.hp = 0;
      b.destroyed = true;
    }
    expect(match.checkWinner()).toBe(0);
    match.beginShot(1);
    const finalRes = match.resolveImpact('water', { x: 128, y: 10, z: 96 }, 1);
    expect(finalRes.winner).toBe(0);
    expect(match.phase).toBe('GAME_OVER');
  });
});
