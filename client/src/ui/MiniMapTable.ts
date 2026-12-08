import * as THREE from 'three';
import {
  BlockId,
  WORLD_X,
  WORLD_Y,
  WORLD_Z,
  validateBasePlacement,
  type GeneratedWorld,
  type PlacedBase,
  type PlatformSite,
  type ShotRecord,
  type VoxelWorld,
} from '@bombers/shared';

const GRID_X = 128;
const GRID_Z = 96;
const MAP_W = 1.12;
const MAP_D = 0.84;
const MAP_SCALE_X = MAP_W / WORLD_X;
const MAP_SCALE_Z = MAP_D / WORLD_Z;
const MAP_SCALE_Y = 0.24 / WORLD_Y;
const MAX_PEGS = 128;
const MAX_BASE_MARKERS = 12;

const MINI_COLORS: Partial<Record<BlockId, [number, number, number]>> = {
  [BlockId.GRASS]: [0.38, 0.66, 0.25],
  [BlockId.DIRT]: [0.48, 0.34, 0.22],
  [BlockId.STONE]: [0.48, 0.47, 0.46],
  [BlockId.ROCK_ORANGE]: [0.76, 0.47, 0.29],
  [BlockId.ROCK_TAN]: [0.7, 0.58, 0.44],
  [BlockId.ROCK_RED]: [0.64, 0.34, 0.24],
  [BlockId.SAND]: [0.84, 0.78, 0.58],
  [BlockId.GRAVEL]: [0.52, 0.5, 0.48],
  [BlockId.WATER]: [0.16, 0.48, 0.72],
  [BlockId.LOG_OAK]: [0.42, 0.3, 0.18],
  [BlockId.LEAVES_OAK]: [0.22, 0.48, 0.18],
  [BlockId.LOG_SPRUCE]: [0.3, 0.2, 0.12],
  [BlockId.LEAVES_SPRUCE]: [0.18, 0.38, 0.24],
  [BlockId.COBBLE]: [0.5, 0.5, 0.48],
  [BlockId.PLANK]: [0.68, 0.52, 0.32],
  [BlockId.ROOF_TILE]: [0.68, 0.3, 0.22],
  [BlockId.CHARRED]: [0.15, 0.13, 0.13],
};

export interface PlacementHover {
  hit: boolean;
  worldX: number;
  worldZ: number;
  valid: boolean;
  reason?: string;
}

export class MiniMapTable {
  readonly group = new THREE.Group();
  readonly hitPlane: THREE.Mesh;

  private readonly terrainGeo: THREE.BufferGeometry;
  private readonly posAttr: THREE.BufferAttribute;
  private readonly colAttr: THREE.BufferAttribute;
  private readonly baseMarkers: THREE.InstancedMesh;
  private readonly shotPegs: THREE.InstancedMesh;
  private readonly platformBeacon: THREE.Mesh;
  private readonly ghostMesh: THREE.Mesh;
  private readonly raycaster = new THREE.Raycaster();
  private readonly dummy = new THREE.Object3D();
  private readonly tmpColor = new THREE.Color();

  constructor() {
    this.group.name = 'MiniMapTable';
    // Mounted to right-front of player on the platform
    this.group.position.set(1.02, 0.92, -0.96);
    this.group.rotation.y = -0.52;

    // Frame / table base
    const baseMesh = new THREE.Mesh(
      new THREE.BoxGeometry(MAP_W + 0.08, 0.06, MAP_D + 0.08),
      new THREE.MeshBasicMaterial({ color: 0x1e293b }),
    );
    baseMesh.position.y = -0.02;
    this.group.add(baseMesh);

    // Invisible raycast plane above terrain
    this.hitPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(MAP_W, MAP_D),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    this.hitPlane.rotation.x = -Math.PI * 0.5;
    this.hitPlane.position.y = 0.14;
    this.group.add(this.hitPlane);

    // 128 x 96 heightfield terrain mesh
    const vertCount = GRID_X * GRID_Z;
    const positions = new Float32Array(vertCount * 3);
    const colors = new Float32Array(vertCount * 3);
    const indices: number[] = [];

    for (let gz = 0; gz < GRID_Z; gz++) {
      for (let gx = 0; gx < GRID_X; gx++) {
        const idx = gz * GRID_X + gx;
        positions[idx * 3] = (gx / (GRID_X - 1) - 0.5) * MAP_W;
        positions[idx * 3 + 1] = 0.02;
        positions[idx * 3 + 2] = (gz / (GRID_Z - 1) - 0.5) * MAP_D;
      }
    }

    for (let gz = 0; gz < GRID_Z - 1; gz++) {
      for (let gx = 0; gx < GRID_X - 1; gx++) {
        const a = gz * GRID_X + gx;
        const b = a + 1;
        const c = a + GRID_X;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }

    this.terrainGeo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(positions, 3);
    this.colAttr = new THREE.BufferAttribute(colors, 3);
    this.terrainGeo.setAttribute('position', this.posAttr);
    this.terrainGeo.setAttribute('color', this.colAttr);
    this.terrainGeo.setIndex(indices);

    const terrainMesh = new THREE.Mesh(
      this.terrainGeo,
      new THREE.MeshBasicMaterial({ vertexColors: true }),
    );
    this.group.add(terrainMesh);

    // Base markers
    this.baseMarkers = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.026, 0.032, 0.026),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      MAX_BASE_MARKERS,
    );
    this.baseMarkers.count = 0;
    this.group.add(this.baseMarkers);

    // Shot impact pegs
    this.shotPegs = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.006, 0.006, 0.036, 6),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      MAX_PEGS,
    );
    this.shotPegs.count = 0;
    this.group.add(this.shotPegs);

    // Active platform gold beacon
    this.platformBeacon = new THREE.Mesh(
      new THREE.ConeGeometry(0.016, 0.04, 6),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24 }),
    );
    this.platformBeacon.rotation.x = Math.PI;
    this.group.add(this.platformBeacon);

    // Placement ghost cube
    this.ghostMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.028, 0.036, 0.028),
      new THREE.MeshBasicMaterial({
        color: 0x22c55e,
        transparent: true,
        opacity: 0.78,
      }),
    );
    this.ghostMesh.visible = false;
    this.group.add(this.ghostMesh);
  }

  private worldToMap(wx: number, wy: number, wz: number): [number, number, number] {
    return [
      (wx / WORLD_X - 0.5) * MAP_W,
      0.015 + wy * MAP_SCALE_Y,
      (wz / WORLD_Z - 0.5) * MAP_D,
    ];
  }

  rebuildRegion(
    world: VoxelWorld,
    minWx = 0,
    maxWx = WORLD_X - 1,
    minWz = 0,
    maxWz = WORLD_Z - 1,
  ): void {
    const gx0 = Math.max(0, Math.floor((minWx / WORLD_X) * (GRID_X - 1)) - 1);
    const gx1 = Math.min(GRID_X - 1, Math.ceil((maxWx / WORLD_X) * (GRID_X - 1)) + 1);
    const gz0 = Math.max(0, Math.floor((minWz / WORLD_Z) * (GRID_Z - 1)) - 1);
    const gz1 = Math.min(GRID_Z - 1, Math.ceil((maxWz / WORLD_Z) * (GRID_Z - 1)) + 1);

    for (let gz = gz0; gz <= gz1; gz++) {
      const wz = Math.min(WORLD_Z - 1, Math.round((gz / (GRID_Z - 1)) * (WORLD_Z - 1)));
      for (let gx = gx0; gx <= gx1; gx++) {
        const wx = Math.min(WORLD_X - 1, Math.round((gx / (GRID_X - 1)) * (WORLD_X - 1)));

        let topY = 0;
        let topBlock = BlockId.BEDROCK;
        for (let y = WORLD_Y - 1; y >= 0; y--) {
          const b = world.get(wx, y, wz);
          if (b !== BlockId.AIR) {
            topY = y;
            topBlock = b;
            break;
          }
        }

        const idx = gz * GRID_X + gx;
        this.posAttr.setY(idx, 0.015 + topY * MAP_SCALE_Y);

        const baseRgb = MINI_COLORS[topBlock] ?? [0.5, 0.5, 0.5];
        // Simple NW slope shading for mini-map depth
        const hw = world.heightAt(Math.max(0, wx - 2), wz);
        const hn = world.heightAt(wx, Math.max(0, wz - 2));
        const slopeShade = Math.max(0.65, Math.min(1.18, 1.0 + (topY - (hw + hn) * 0.5) * 0.06));

        this.colAttr.setXYZ(
          idx,
          Math.min(1, baseRgb[0] * slopeShade),
          Math.min(1, baseRgb[1] * slopeShade),
          Math.min(1, baseRgb[2] * slopeShade),
        );
      }
    }

    this.posAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
    this.terrainGeo.computeBoundingSphere();
  }

  updateEntities(
    bases: readonly PlacedBase[],
    shots: readonly ShotRecord[],
    activePlatform: PlatformSite,
  ): void {
    // Active platform beacon
    const [bx, by, bz] = this.worldToMap(
      activePlatform.x + 0.5,
      activePlatform.floorY + 6,
      activePlatform.z + 0.5,
    );
    this.platformBeacon.position.set(bx, by, bz);

    // Base markers (player bases + revealed enemy bases)
    let mCount = 0;
    for (const b of bases) {
      if (b.side === 1 && !b.revealed) continue;
      if (mCount >= MAX_BASE_MARKERS) break;
      const [mx, my, mz] = this.worldToMap(b.x + 0.5, b.y + 3, b.z + 0.5);
      this.dummy.position.set(mx, my, mz);
      this.dummy.rotation.set(0, (b.rotation * Math.PI) / 2, 0);
      this.dummy.scale.setScalar(b.destroyed ? 0.65 : 1.0);
      this.dummy.updateMatrix();
      this.baseMarkers.setMatrixAt(mCount, this.dummy.matrix);

      const hex = b.destroyed ? 0x475569 : b.side === 0 ? 0x22c55e : 0xef4444;
      this.baseMarkers.setColorAt(mCount, this.tmpColor.setHex(hex));
      mCount++;
    }
    this.baseMarkers.count = mCount;
    this.baseMarkers.instanceMatrix.needsUpdate = true;
    if (this.baseMarkers.instanceColor) this.baseMarkers.instanceColor.needsUpdate = true;

    // Shot pegs
    const startIdx = Math.max(0, shots.length - MAX_PEGS);
    let pCount = 0;
    for (let i = startIdx; i < shots.length; i++) {
      const s = shots[i];
      const [px, py, pz] = this.worldToMap(s.impact.x, s.impact.y + 1.5, s.impact.z);
      this.dummy.position.set(px, py, pz);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      this.shotPegs.setMatrixAt(pCount, this.dummy.matrix);

      const pegHex = s.hitBase
        ? 0xef4444
        : s.hitType === 'water' || s.hitType === 'oob'
          ? 0x38bdf8
          : 0xf8fafc;
      this.shotPegs.setColorAt(pCount, this.tmpColor.setHex(pegHex));
      pCount++;
    }
    this.shotPegs.count = pCount;
    this.shotPegs.instanceMatrix.needsUpdate = true;
    if (this.shotPegs.instanceColor) this.shotPegs.instanceColor.needsUpdate = true;
  }

  updatePlacementRay(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    world: VoxelWorld,
    generated: GeneratedWorld,
    existingBases: readonly PlacedBase[],
    active: boolean,
  ): PlacementHover {
    if (!active) {
      this.ghostMesh.visible = false;
      return { hit: false, worldX: 0, worldZ: 0, valid: false };
    }

    this.raycaster.set(origin, dir);
    const hits = this.raycaster.intersectObject(this.hitPlane, false);
    if (hits.length === 0 || !hits[0].uv) {
      this.ghostMesh.visible = false;
      return { hit: false, worldX: 0, worldZ: 0, valid: false };
    }

    const uv = hits[0].uv;
    const worldX = Math.max(0, Math.min(WORLD_X - 1, Math.round(uv.x * (WORLD_X - 1))));
    const worldZ = Math.max(0, Math.min(WORLD_Z - 1, Math.round((1 - uv.y) * (WORLD_Z - 1))));

    const check = validateBasePlacement(world, generated, 0, worldX, worldZ, existingBases);
    const [gx, gy, gz] = this.worldToMap(worldX + 0.5, check.y + 2, worldZ + 0.5);
    this.ghostMesh.position.set(gx, gy, gz);
    this.ghostMesh.visible = true;
    (this.ghostMesh.material as THREE.MeshBasicMaterial).color.setHex(
      check.valid ? 0x22c55e : 0xef4444,
    );

    return {
      hit: true,
      worldX,
      worldZ,
      valid: check.valid,
      reason: check.reason,
    };
  }
}
