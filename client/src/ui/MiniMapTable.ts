import * as THREE from 'three';
import {
  BASE_SPECS,
  BLOCK_LIST,
  BlockId,
  WORLD_X,
  WORLD_Y,
  WORLD_Z,
  validateBasePlacement,
  type BaseKind,
  type GeneratedWorld,
  type PlacedBase,
  type PlatformSite,
  type ShotRecord,
  type VoxelWorld,
} from '@bombers/shared';

const MINI_X = 128;
const MINI_Y = 32;
const MINI_Z = 96;
const QUAD_X = MINI_X / 2; // 64
const QUAD_Z = MINI_Z / 2; // 48

const MAP_W = 1.12;
const MAP_D = 0.84;
const VOXEL_SIZE = MAP_W / MINI_X; // 0.00875m miniature cubes
const MAX_PEGS = 128;
const MAX_BASE_MARKERS = 12;

const DEFAULT_POS = new THREE.Vector3(1.02, 0.92, -0.96);
const DEFAULT_ROT_Y = -0.52;

const MINI_COLORS: Partial<Record<BlockId, [number, number, number]>> = {
  [BlockId.BEDROCK]: [0.22, 0.22, 0.22],
  [BlockId.GRASS]: [0.38, 0.66, 0.25],
  [BlockId.DIRT]: [0.48, 0.34, 0.22],
  [BlockId.STONE]: [0.48, 0.47, 0.46],
  [BlockId.ROCK_ORANGE]: [0.76, 0.47, 0.29],
  [BlockId.ROCK_TAN]: [0.7, 0.58, 0.44],
  [BlockId.ROCK_RED]: [0.64, 0.34, 0.24],
  [BlockId.SAND]: [0.84, 0.78, 0.58],
  [BlockId.GRAVEL]: [0.52, 0.5, 0.48],
  [BlockId.WATER]: [0.16, 0.48, 0.72],
  [BlockId.LOG_OAK]: [0.44, 0.3, 0.18],
  [BlockId.LEAVES_OAK]: [0.24, 0.5, 0.18],
  [BlockId.LOG_SPRUCE]: [0.32, 0.2, 0.12],
  [BlockId.LEAVES_SPRUCE]: [0.18, 0.4, 0.24],
  [BlockId.COBBLE]: [0.56, 0.56, 0.54],
  [BlockId.PLANK]: [0.72, 0.54, 0.34],
  [BlockId.ROOF_TILE]: [0.72, 0.32, 0.24],
  [BlockId.CHARRED]: [0.16, 0.14, 0.14],
};

const BASE_BLOCK_SET = new Set<BlockId>([
  BlockId.COBBLE,
  BlockId.PLANK,
  BlockId.ROOF_TILE,
  BlockId.LOG_OAK,
  BlockId.LOG_SPRUCE,
]);

interface FaceDef {
  dir: [number, number, number];
  corners: [
    [number, number, number],
    [number, number, number],
    [number, number, number],
    [number, number, number],
  ];
  shade: number;
}

const FACES: readonly FaceDef[] = [
  // +Y
  {
    dir: [0, 1, 0],
    corners: [
      [0, 1, 1],
      [1, 1, 1],
      [1, 1, 0],
      [0, 1, 0],
    ],
    shade: 1.0,
  },
  // -Y
  {
    dir: [0, -1, 0],
    corners: [
      [0, 0, 0],
      [1, 0, 0],
      [1, 0, 1],
      [0, 0, 1],
    ],
    shade: 0.52,
  },
  // +Z
  {
    dir: [0, 0, 1],
    corners: [
      [0, 0, 1],
      [1, 0, 1],
      [1, 1, 1],
      [0, 1, 1],
    ],
    shade: 0.84,
  },
  // -Z
  {
    dir: [0, 0, -1],
    corners: [
      [1, 0, 0],
      [0, 0, 0],
      [0, 1, 0],
      [1, 1, 0],
    ],
    shade: 0.84,
  },
  // +X
  {
    dir: [1, 0, 0],
    corners: [
      [1, 0, 1],
      [1, 0, 0],
      [1, 1, 0],
      [1, 1, 1],
    ],
    shade: 0.7,
  },
  // -X
  {
    dir: [-1, 0, 0],
    corners: [
      [0, 0, 0],
      [0, 0, 1],
      [0, 1, 1],
      [0, 1, 0],
    ],
    shade: 0.7,
  },
];

export interface PlacementHover {
  hit: boolean;
  worldX: number;
  worldZ: number;
  valid: boolean;
  reason?: string;
}

type GrabMode = 'none' | 'left' | 'right' | 'two';

export class MiniMapTable {
  readonly group = new THREE.Group();
  readonly hitPlane: THREE.Mesh;

  private readonly miniGrid = new Uint8Array(MINI_X * MINI_Y * MINI_Z);
  private readonly quadMeshes: THREE.Mesh[] = [];
  private readonly quadMat = new THREE.MeshBasicMaterial({ vertexColors: true });

  private readonly baseMarkers: THREE.InstancedMesh;
  private readonly shotPegs: THREE.InstancedMesh;
  private readonly platformBeacon: THREE.Mesh;
  private readonly ghostGroup = new THREE.Group();
  private readonly ghostBox: THREE.Mesh;
  private readonly ghostBeam: THREE.Mesh;
  private readonly raycaster = new THREE.Raycaster();
  private readonly dummy = new THREE.Object3D();
  private readonly tmpColor = new THREE.Color();

  // Grab / move / scale state (in rig-local coordinates)
  private grabMode: GrabMode = 'none';
  private readonly grabStartPos = new THREE.Vector3();
  private grabStartRotY = DEFAULT_ROT_Y;
  private grabStartScale = 1;
  private readonly grabStartHandA = new THREE.Vector3();
  private grabStartHandYaw = 0;
  private readonly grabStartMid = new THREE.Vector3();
  private grabStartDist = 0.3;
  private grabStartAngle = 0;

  private readonly tmpLeft = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpMid = new THREE.Vector3();
  private readonly tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly tmpQuat = new THREE.Quaternion();

  constructor() {
    this.group.name = 'MiniMapTable';
    this.resetPose();

    // Frame / table base
    const baseMesh = new THREE.Mesh(
      new THREE.BoxGeometry(MAP_W + 0.08, 0.04, MAP_D + 0.08),
      new THREE.MeshBasicMaterial({ color: 0x1e293b }),
    );
    baseMesh.position.y = -0.02;
    this.group.add(baseMesh);

    // Invisible raycast plane above miniature voxels
    this.hitPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(MAP_W, MAP_D),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    this.hitPlane.rotation.x = -Math.PI * 0.5;
    this.hitPlane.position.y = 0.16;
    this.group.add(this.hitPlane);

    // 4 miniature voxel quadrant meshes (2 x 2)
    for (let qz = 0; qz < 2; qz++) {
      for (let qx = 0; qx < 2; qx++) {
        const mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.quadMat);
        mesh.position.set(-MAP_W * 0.5, 0, -MAP_D * 0.5);
        this.group.add(mesh);
        this.quadMeshes.push(mesh);
      }
    }

    // Base markers (floating colored indicators above each known base)
    this.baseMarkers = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.022, 0.018, 0.022),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      MAX_BASE_MARKERS,
    );
    this.baseMarkers.count = 0;
    this.group.add(this.baseMarkers);

    // Shot impact pegs
    this.shotPegs = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.005, 0.005, 0.032, 6),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      MAX_PEGS,
    );
    this.shotPegs.count = 0;
    this.group.add(this.shotPegs);

    // Active platform gold beacon
    this.platformBeacon = new THREE.Mesh(
      new THREE.ConeGeometry(0.014, 0.036, 6),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24 }),
    );
    this.platformBeacon.rotation.x = Math.PI;
    this.group.add(this.platformBeacon);

    // Sized placement ghost box + guide beam
    this.ghostBox = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial({
        color: 0x22c55e,
        transparent: true,
        opacity: 0.72,
      }),
    );
    this.ghostBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.003, 0.003, 0.12, 6),
      new THREE.MeshBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0.6 }),
    );
    this.ghostBeam.position.y = 0.06;
    this.ghostGroup.add(this.ghostBox, this.ghostBeam);
    this.ghostGroup.visible = false;
    this.group.add(this.ghostGroup);
  }

  get isGrabbing(): boolean {
    return this.grabMode !== 'none';
  }

  resetPose(): void {
    this.group.position.copy(DEFAULT_POS);
    this.group.rotation.set(0, DEFAULT_ROT_Y, 0);
    this.group.scale.setScalar(1);
    this.grabMode = 'none';
  }

  adjustScale(factor: number): void {
    const next = Math.max(0.55, Math.min(2.4, this.group.scale.x * factor));
    this.group.scale.setScalar(next);
  }

  private miniIndex(mx: number, my: number, mz: number): number {
    return (my * MINI_Z + mz) * MINI_X + mx;
  }

  private worldToMap(wx: number, wy: number, wz: number): [number, number, number] {
    return [
      (wx / WORLD_X - 0.5) * MAP_W,
      (wy / 2) * VOXEL_SIZE,
      (wz / WORLD_Z - 0.5) * MAP_D,
    ];
  }

  private sampleDownsampledCell(world: VoxelWorld, mx: number, my: number, mz: number): BlockId {
    const wx0 = mx * 2;
    const wy0 = my * 2;
    const wz0 = mz * 2;

    let best: BlockId = BlockId.AIR;
    let bestPriority = 0;

    for (let dy = 0; dy < 2; dy++) {
      for (let dz = 0; dz < 2; dz++) {
        for (let dx = 0; dx < 2; dx++) {
          const b = world.get(wx0 + dx, wy0 + dy, wz0 + dz);
          if (b === BlockId.AIR) continue;
          let prio = 2;
          if (b === BlockId.WATER) prio = 1;
          else if (b === BlockId.CHARRED) prio = 3;
          else if (BASE_BLOCK_SET.has(b)) prio = 4;

          if (prio > bestPriority) {
            bestPriority = prio;
            best = b;
            if (prio === 4) return best;
          }
        }
      }
    }
    return best;
  }

  rebuildRegion(
    world: VoxelWorld,
    minWx = 0,
    maxWx = WORLD_X - 1,
    minWz = 0,
    maxWz = WORLD_Z - 1,
  ): void {
    const mx0 = Math.max(0, Math.floor(minWx / 2) - 1);
    const mx1 = Math.min(MINI_X - 1, Math.ceil(maxWx / 2) + 1);
    const mz0 = Math.max(0, Math.floor(minWz / 2) - 1);
    const mz1 = Math.min(MINI_Z - 1, Math.ceil(maxWz / 2) + 1);

    for (let my = 0; my < MINI_Y; my++) {
      for (let mz = mz0; mz <= mz1; mz++) {
        for (let mx = mx0; mx <= mx1; mx++) {
          this.miniGrid[this.miniIndex(mx, my, mz)] = this.sampleDownsampledCell(world, mx, my, mz);
        }
      }
    }

    for (let qz = 0; qz < 2; qz++) {
      const qzStart = qz * QUAD_Z;
      const qzEnd = qzStart + QUAD_Z - 1;
      if (mz1 < qzStart || mz0 > qzEnd) continue;

      for (let qx = 0; qx < 2; qx++) {
        const qxStart = qx * QUAD_X;
        const qxEnd = qxStart + QUAD_X - 1;
        if (mx1 < qxStart || mx0 > qxEnd) continue;

        this.rebuildQuadrant(qx, qz);
      }
    }
  }

  private getMini(mx: number, my: number, mz: number): BlockId {
    if (mx < 0 || mx >= MINI_X || my < 0 || my >= MINI_Y || mz < 0 || mz >= MINI_Z) {
      return BlockId.AIR;
    }
    return this.miniGrid[this.miniIndex(mx, my, mz)] as BlockId;
  }

  private rebuildQuadrant(qx: number, qz: number): void {
    const startX = qx * QUAD_X;
    const endX = startX + QUAD_X;
    const startZ = qz * QUAD_Z;
    const endZ = startZ + QUAD_Z;

    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    let vCount = 0;

    for (let my = 0; my < MINI_Y; my++) {
      for (let mz = startZ; mz < endZ; mz++) {
        for (let mx = startX; mx < endX; mx++) {
          const b = this.miniGrid[this.miniIndex(mx, my, mz)] as BlockId;
          if (b === BlockId.AIR) continue;

          const baseRgb = MINI_COLORS[b] ?? [0.5, 0.5, 0.5];

          if (b === BlockId.WATER) {
            // Top face of water only
            if (this.getMini(mx, my + 1, mz) === BlockId.AIR) {
              const f = FACES[0];
              const base = vCount;
              for (let c = 0; c < 4; c++) {
                pos.push(
                  (mx + f.corners[c][0]) * VOXEL_SIZE,
                  (my + f.corners[c][1] - 0.15) * VOXEL_SIZE,
                  (mz + f.corners[c][2]) * VOXEL_SIZE,
                );
                col.push(baseRgb[0], baseRgb[1], baseRgb[2]);
              }
              idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
              vCount += 4;
            }
            continue;
          }

          for (let fi = 0; fi < 6; fi++) {
            const f = FACES[fi];
            const nx = mx + f.dir[0];
            const ny = my + f.dir[1];
            const nz = mz + f.dir[2];
            if (ny < 0) continue;

            const nb = this.getMini(nx, ny, nz);
            if (nb !== BlockId.AIR && nb !== BlockId.WATER && BLOCK_LIST[nb].solid) {
              continue;
            }

            const base = vCount;
            const r = baseRgb[0] * f.shade;
            const g = baseRgb[1] * f.shade;
            const bl = baseRgb[2] * f.shade;

            for (let c = 0; c < 4; c++) {
              pos.push(
                (mx + f.corners[c][0]) * VOXEL_SIZE,
                (my + f.corners[c][1]) * VOXEL_SIZE,
                (mz + f.corners[c][2]) * VOXEL_SIZE,
              );
              col.push(r, g, bl);
            }
            idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
            vCount += 4;
          }
        }
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geom.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geom.setIndex(vCount > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
    geom.computeBoundingSphere();

    const mesh = this.quadMeshes[qz * 2 + qx];
    mesh.geometry.dispose();
    mesh.geometry = geom;
  }

  updateGrab(
    rigGroup: THREE.Group,
    leftCtrl: THREE.Object3D | null,
    rightCtrl: THREE.Object3D | null,
    leftGrip: boolean,
    rightGrip: boolean,
  ): boolean {
    const haveLeft = leftGrip && leftCtrl !== null;
    const haveRight = rightGrip && rightCtrl !== null;

    if (!haveLeft && !haveRight) {
      this.grabMode = 'none';
      return false;
    }

    if (haveLeft) {
      leftCtrl!.getWorldPosition(this.tmpLeft);
      rigGroup.worldToLocal(this.tmpLeft);
    }
    if (haveRight) {
      rightCtrl!.getWorldPosition(this.tmpRight);
      rigGroup.worldToLocal(this.tmpRight);
    }

    // Require hand to start near map when initiating a grab so accidental grips elsewhere don't yank it
    if (this.grabMode === 'none') {
      const checkDist = haveLeft && haveRight
        ? Math.min(
            this.tmpLeft.distanceTo(this.group.position),
            this.tmpRight.distanceTo(this.group.position),
          )
        : (haveLeft ? this.tmpLeft : this.tmpRight).distanceTo(this.group.position);
      const maxGrabDist = 1.15 * this.group.scale.x + 0.35;
      if (checkDist > maxGrabDist) {
        return false;
      }
    }

    const desiredMode: GrabMode =
      haveLeft && haveRight ? 'two' : haveLeft ? 'left' : 'right';

    if (desiredMode !== this.grabMode) {
      this.grabMode = desiredMode;
      this.grabStartPos.copy(this.group.position);
      this.grabStartRotY = this.group.rotation.y;
      this.grabStartScale = this.group.scale.x;

      if (desiredMode === 'two') {
        this.grabStartMid.addVectors(this.tmpLeft, this.tmpRight).multiplyScalar(0.5);
        this.grabStartDist = Math.max(0.08, this.tmpLeft.distanceTo(this.tmpRight));
        this.grabStartAngle = Math.atan2(
          this.tmpRight.z - this.tmpLeft.z,
          this.tmpRight.x - this.tmpLeft.x,
        );
      } else {
        const ctrl = desiredMode === 'left' ? leftCtrl! : rightCtrl!;
        this.grabStartHandA.copy(desiredMode === 'left' ? this.tmpLeft : this.tmpRight);
        ctrl.getWorldQuaternion(this.tmpQuat);
        this.tmpEuler.setFromQuaternion(this.tmpQuat, 'YXZ');
        this.grabStartHandYaw = this.tmpEuler.y;
      }
      return true;
    }

    if (this.grabMode === 'two') {
      this.tmpMid.addVectors(this.tmpLeft, this.tmpRight).multiplyScalar(0.5);
      this.group.position.copy(this.grabStartPos).add(this.tmpMid).sub(this.grabStartMid);

      const curDist = Math.max(0.08, this.tmpLeft.distanceTo(this.tmpRight));
      const nextScale = Math.max(0.55, Math.min(2.4, this.grabStartScale * (curDist / this.grabStartDist)));
      this.group.scale.setScalar(nextScale);

      const curAngle = Math.atan2(
        this.tmpRight.z - this.tmpLeft.z,
        this.tmpRight.x - this.tmpLeft.x,
      );
      this.group.rotation.y = this.grabStartRotY - (curAngle - this.grabStartAngle);
    } else {
      const curHand = this.grabMode === 'left' ? this.tmpLeft : this.tmpRight;
      const ctrl = this.grabMode === 'left' ? leftCtrl! : rightCtrl!;
      this.group.position.copy(this.grabStartPos).add(curHand).sub(this.grabStartHandA);

      ctrl.getWorldQuaternion(this.tmpQuat);
      this.tmpEuler.setFromQuaternion(this.tmpQuat, 'YXZ');
      this.group.rotation.y = this.grabStartRotY + (this.tmpEuler.y - this.grabStartHandYaw);
    }

    return true;
  }

  updateEntities(
    bases: readonly PlacedBase[],
    shots: readonly ShotRecord[],
    activePlatform: PlatformSite,
  ): void {
    const [bx, by, bz] = this.worldToMap(
      activePlatform.x + 0.5,
      activePlatform.floorY + 10,
      activePlatform.z + 0.5,
    );
    this.platformBeacon.position.set(bx, by, bz);

    let mCount = 0;
    for (const b of bases) {
      if (b.side === 1 && !b.revealed) continue;
      if (mCount >= MAX_BASE_MARKERS) break;
      const spec = BASE_SPECS[b.kind];
      const [mx, my, mz] = this.worldToMap(b.x + 0.5, b.y + spec.height + 2.5, b.z + 0.5);
      this.dummy.position.set(mx, my, mz);
      this.dummy.rotation.set(0, (b.rotation * Math.PI) / 2, 0);
      this.dummy.scale.set(
        (spec.width / 5) * (b.destroyed ? 0.6 : 1),
        b.destroyed ? 0.5 : 1,
        (spec.depth / 5) * (b.destroyed ? 0.6 : 1),
      );
      this.dummy.updateMatrix();
      this.baseMarkers.setMatrixAt(mCount, this.dummy.matrix);

      const hex = b.destroyed ? 0x475569 : b.side === 0 ? 0x22c55e : 0xef4444;
      this.baseMarkers.setColorAt(mCount, this.tmpColor.setHex(hex));
      mCount++;
    }
    this.baseMarkers.count = mCount;
    this.baseMarkers.instanceMatrix.needsUpdate = true;
    if (this.baseMarkers.instanceColor) this.baseMarkers.instanceColor.needsUpdate = true;

    const startIdx = Math.max(0, shots.length - MAX_PEGS);
    let pCount = 0;
    for (let i = startIdx; i < shots.length; i++) {
      const s = shots[i];
      const [px, py, pz] = this.worldToMap(s.impact.x, s.impact.y + 3, s.impact.z);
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
    baseKind: BaseKind = 'cottage',
    rotation: 0 | 1 | 2 | 3 = 0,
  ): PlacementHover {
    if (!active) {
      this.ghostGroup.visible = false;
      return { hit: false, worldX: 0, worldZ: 0, valid: false };
    }

    this.raycaster.set(origin, dir);
    const hits = this.raycaster.intersectObject(this.hitPlane, false);
    if (hits.length === 0 || !hits[0].uv) {
      this.ghostGroup.visible = false;
      return { hit: false, worldX: 0, worldZ: 0, valid: false };
    }

    const uv = hits[0].uv;
    const worldX = Math.max(0, Math.min(WORLD_X - 1, Math.round(uv.x * (WORLD_X - 1))));
    const worldZ = Math.max(0, Math.min(WORLD_Z - 1, Math.round((1 - uv.y) * (WORLD_Z - 1))));

    const check = validateBasePlacement(
      world,
      generated,
      0,
      worldX,
      worldZ,
      existingBases,
      baseKind,
      rotation,
    );
    const spec = BASE_SPECS[baseKind];
    const unit = VOXEL_SIZE / 2; // 1 world meter in miniature map space
    const gw = spec.width * unit;
    const gh = spec.height * unit;
    const gd = spec.depth * unit;

    const [gx, gy, gz] = this.worldToMap(worldX + 0.5, check.y + spec.height * 0.5, worldZ + 0.5);
    this.ghostGroup.position.set(gx, gy, gz);
    this.ghostGroup.rotation.y = (rotation * Math.PI) / 2;
    this.ghostBox.scale.set(gw, gh, gd);
    this.ghostBeam.position.y = gh * 0.5 + 0.06;

    const colHex = check.valid ? 0x22c55e : 0xef4444;
    (this.ghostBox.material as THREE.MeshBasicMaterial).color.setHex(colHex);
    (this.ghostBeam.material as THREE.MeshBasicMaterial).color.setHex(colHex);
    this.ghostGroup.visible = true;

    return {
      hit: true,
      worldX,
      worldZ,
      valid: check.valid,
      reason: check.reason,
    };
  }
}
