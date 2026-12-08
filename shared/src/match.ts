import { chooseAiShot, placeSideBases, type AiShotPlan } from './ai.js';
import type { ArrowHitType, Vec3 } from './ballistics.js';
import {
  BASE_KINDS,
  createPlacedBase,
  evaluateBaseDamage,
  getBaseWorldVoxels,
  settleBasesAfterCrater,
  stampBase,
  validateBasePlacement,
  type BaseDamageEvent,
  type BaseKind,
  type PlacedBase,
  type PlacementCheck,
  type SlippedBaseEvent,
} from './bases.js';
import { BLAST_RADIUS, type VoxelPatch } from './explosion.js';
import type { Side } from './platforms.js';
import { createSeededNoise } from './rng.js';
import type { GeneratedWorld } from './terrain.js';
import { VoxelWorld } from './world.js';

export type MatchPhase = 'PLACEMENT' | 'PLAYER_TURN' | 'RESOLVING' | 'AI_TURN' | 'GAME_OVER';

export interface ShotRecord {
  side: Side;
  impact: Vec3;
  hitBase: boolean;
  hitType: Exclude<ArrowHitType, 'none'>;
}

export interface ImpactResolution {
  damageEvents: BaseDamageEvent[];
  slippedEvents: SlippedBaseEvent[];
  revealedPatches: VoxelPatch[];
  winner: Side | null;
}

export const TURN_DURATION_SECONDS = 60;
export const BASES_PER_SIDE = 5;

export class MatchState {
  phase: MatchPhase = 'PLACEMENT';
  turnNumber = 1;
  turnTimer = TURN_DURATION_SECONDS;
  wind: Vec3 = { x: 0, y: 0, z: 0 };
  winner: Side | null = null;
  aiPlatformIndex = 1;
  readonly playerBases: PlacedBase[] = [];
  readonly aiBases: PlacedBase[] = [];
  readonly shots: ShotRecord[] = [];

  private readonly world: VoxelWorld;
  private readonly generated: GeneratedWorld;
  private readonly seed: number;
  private readonly windRng: () => number;
  private resolvingSettleTimer = 0;
  private pendingNextPhase: 'PLAYER_TURN' | 'AI_TURN' = 'AI_TURN';

  constructor(world: VoxelWorld, generated: GeneratedWorld, seed: number) {
    this.world = world;
    this.generated = generated;
    this.seed = seed;
    this.windRng = createSeededNoise(`${seed}:matchWind`).rng;
    this.rollWind();

    // Place AI bases and stamp them physically into the 3D canyon (hidden on mini-map until damaged)
    const placedAi = placeSideBases(this.world, this.generated, 1, seed, false);
    for (const b of placedAi) {
      stampBase(this.world, b, false);
    }
    this.aiBases.push(...placedAi);
  }

  getHiddenEnemyVoxelSet(): Set<number> {
    const hidden = new Set<number>();
    for (const b of this.aiBases) {
      if (b.revealed) continue;
      for (const v of getBaseWorldVoxels(b)) {
        if (this.world.inBounds(v.x, v.y, v.z)) {
          hidden.add(VoxelWorld.index(v.x, v.y, v.z));
        }
      }
    }
    return hidden;
  }

  get allBases(): PlacedBase[] {
    return [...this.playerBases, ...this.aiBases];
  }

  get playerRemaining(): number {
    return this.playerBases.filter((b) => !b.destroyed).length;
  }

  get aiRemaining(): number {
    return this.aiBases.filter((b) => !b.destroyed).length;
  }

  rollWind(): Vec3 {
    const speed = this.windRng() * 3.8;
    const angle = this.windRng() * Math.PI * 2;
    this.wind = {
      x: Math.cos(angle) * speed,
      y: 0,
      z: Math.sin(angle) * speed,
    };
    return this.wind;
  }

  canPlayerPlace(): boolean {
    return this.phase === 'PLACEMENT' && this.playerBases.length < BASES_PER_SIDE;
  }

  canPlayerShoot(): boolean {
    return this.phase === 'PLAYER_TURN';
  }

  getNextBaseKind(): BaseKind | null {
    if (this.playerBases.length >= BASES_PER_SIDE) return null;
    return BASE_KINDS[this.playerBases.length % BASE_KINDS.length];
  }

  validatePlayerPlacement(x: number, z: number, rotation: 0 | 1 | 2 | 3 = 0): PlacementCheck {
    const kind = this.getNextBaseKind() ?? 'cottage';
    return validateBasePlacement(this.world, this.generated, 0, x, z, this.playerBases, kind, rotation);
  }

  placePlayerBase(
    x: number,
    z: number,
    rotation: 0 | 1 | 2 | 3 = 0,
  ): { ok: boolean; reason?: string; base?: PlacedBase; patches: VoxelPatch[] } {
    if (!this.canPlayerPlace()) {
      return { ok: false, reason: 'Not in placement phase', patches: [] };
    }
    const check = this.validatePlayerPlacement(x, z, rotation);
    if (!check.valid) {
      return { ok: false, reason: check.reason, patches: [] };
    }

    const idx = this.playerBases.length;
    const kind = BASE_KINDS[idx % BASE_KINDS.length];
    const base = createPlacedBase(`s0-${idx}-${kind}`, 0, kind, x, check.y, z, rotation);
    this.playerBases.push(base);
    const patches = stampBase(this.world, base, true);

    if (this.playerBases.length >= BASES_PER_SIDE) {
      this.startBattle();
    }

    return { ok: true, base, patches };
  }

  autoPlaceRemainingPlayerBases(): VoxelPatch[] {
    if (this.phase !== 'PLACEMENT') return [];
    const needed = BASES_PER_SIDE - this.playerBases.length;
    if (needed <= 0) {
      this.startBattle();
      return [];
    }

    const patches: VoxelPatch[] = [];
    const auto = placeSideBases(this.world, this.generated, 0, this.seed + 55, false);
    for (const candidate of auto) {
      if (this.playerBases.length >= BASES_PER_SIDE) break;
      const idx = this.playerBases.length;
      const kind = BASE_KINDS[idx % BASE_KINDS.length];
      const check = validateBasePlacement(
        this.world,
        this.generated,
        0,
        candidate.x,
        candidate.z,
        this.playerBases,
        kind,
        candidate.rotation,
      );
      if (!check.valid) continue;
      const base = createPlacedBase(
        `s0-${idx}-${kind}`,
        0,
        kind,
        candidate.x,
        check.y,
        candidate.z,
        candidate.rotation,
      );
      this.playerBases.push(base);
      patches.push(...stampBase(this.world, base, true));
    }

    if (this.playerBases.length >= BASES_PER_SIDE) {
      this.startBattle();
    }
    return patches;
  }

  private startBattle(): void {
    this.phase = 'PLAYER_TURN';
    this.turnNumber = 1;
    this.turnTimer = TURN_DURATION_SECONDS;
    this.rollWind();
  }

  beginShot(shooterSide: Side): boolean {
    if (shooterSide === 0 && this.phase !== 'PLAYER_TURN') return false;
    if (shooterSide === 1 && this.phase !== 'AI_TURN') return false;
    this.phase = 'RESOLVING';
    this.pendingNextPhase = shooterSide === 0 ? 'AI_TURN' : 'PLAYER_TURN';
    this.resolvingSettleTimer = 0;
    return true;
  }

  resolveImpact(
    hitType: Exclude<ArrowHitType, 'none'>,
    impact: Vec3,
    shooterSide: Side,
  ): ImpactResolution {
    let damageEvents: BaseDamageEvent[] = [];
    let slippedEvents: SlippedBaseEvent[] = [];
    const revealedPatches: VoxelPatch[] = [];

    if (hitType === 'terrain') {
      damageEvents = evaluateBaseDamage(this.world, this.allBases, impact, BLAST_RADIUS);
      for (const ev of damageEvents) {
        revealedPatches.push(...ev.revealedPatches);
      }
      slippedEvents = settleBasesAfterCrater(this.world, this.allBases, impact, BLAST_RADIUS);
      for (const sev of slippedEvents) {
        revealedPatches.push(...sev.patches);
      }
    }

    this.shots.push({
      side: shooterSide,
      impact: { ...impact },
      hitBase: damageEvents.length > 0,
      hitType,
    });

    const winner = this.checkWinner();
    if (winner !== null) {
      this.winner = winner;
      this.phase = 'GAME_OVER';
    } else {
      this.resolvingSettleTimer = 2.2;
    }

    return { damageEvents, slippedEvents, revealedPatches, winner };
  }

  checkWinner(): Side | null {
    if (this.aiBases.length > 0 && this.aiRemaining === 0) return 0;
    if (this.playerBases.length > 0 && this.playerRemaining === 0) return 1;
    return null;
  }

  planAiShot(): AiShotPlan {
    const pastAiShots = this.shots
      .filter((s) => s.side === 1)
      .map((s) => s.impact);
    const plan = chooseAiShot(
      this.world,
      this.generated,
      this.playerBases,
      pastAiShots,
      this.wind,
      this.seed,
      this.turnNumber,
    );
    this.aiPlatformIndex = plan.platformIndex;
    return plan;
  }

  tick(dt: number): { turnTimedOut: boolean; phaseChanged: boolean } {
    let turnTimedOut = false;
    let phaseChanged = false;

    if (this.phase === 'PLAYER_TURN') {
      this.turnTimer -= dt;
      if (this.turnTimer <= 0) {
        turnTimedOut = true;
        phaseChanged = true;
        this.phase = 'AI_TURN';
        this.turnTimer = TURN_DURATION_SECONDS;
        this.rollWind();
      }
    } else if (this.phase === 'RESOLVING' && this.resolvingSettleTimer > 0) {
      this.resolvingSettleTimer -= dt;
      if (this.resolvingSettleTimer <= 0) {
        this.resolvingSettleTimer = 0;
        this.phase = this.pendingNextPhase;
        if (this.phase === 'PLAYER_TURN') {
          this.turnNumber++;
        }
        this.turnTimer = TURN_DURATION_SECONDS;
        this.rollWind();
        phaseChanged = true;
      }
    }

    return { turnTimedOut, phaseChanged };
  }
}
