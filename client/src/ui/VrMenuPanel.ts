import * as THREE from 'three';
import { BASE_SPECS, type BaseKind, type MatchPhase, type Side, type Vec3 } from '@bombers/shared';

interface MenuButtonRect {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  active?: boolean;
  onClick: () => void;
}

export interface VrMenuCallbacks {
  onSelectPlatform: (index: number) => void;
  onAutoPlace: () => void;
  onToggleBinoculars: () => boolean;
  onTogglePracticeArc: () => boolean;
  onToggleFps: () => boolean;
  onResetMap: () => void;
  onNewMatch: () => void;
}

export interface VrMenuState {
  phase: MatchPhase;
  placedCount: number;
  nextBaseKind: BaseKind | null;
  playerRemaining: number;
  aiRemaining: number;
  turnTimer: number;
  winner: Side | null;
  activePlatformIdx: number;
  binocularsOn: boolean;
  practiceArcOn: boolean;
  fpsOn: boolean;
  wind: Vec3;
}

export class VrMenuPanel {
  readonly mesh: THREE.Mesh;
  readonly laserLine: THREE.Line;

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private readonly raycaster = new THREE.Raycaster();
  private readonly tmpOrigin = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly laserPos: Float32Array;
  private readonly laserGeo: THREE.BufferGeometry;
  private readonly callbacks: VrMenuCallbacks;

  private state: VrMenuState = {
    phase: 'PLACEMENT',
    placedCount: 0,
    nextBaseKind: 'fortress',
    playerRemaining: 0,
    aiRemaining: 5,
    turnTimer: 60,
    winner: null,
    activePlatformIdx: 1,
    binocularsOn: false,
    practiceArcOn: false,
    fpsOn: false,
    wind: { x: 0, y: 0, z: 0 },
  };
  private hoveredId: string | null = null;
  private pointed = false;
  private dirty = true;

  constructor(callbacks: VrMenuCallbacks) {
    this.callbacks = callbacks;

    this.canvas = document.createElement('canvas');
    this.canvas.width = 768;
    this.canvas.height = 512;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Could not create 2D context for VrMenuPanel');
    this.ctx = ctx;

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;

    const geom = new THREE.PlaneGeometry(0.95, 0.64);
    const mat = new THREE.MeshBasicMaterial({
      map: this.texture,
      transparent: true,
    });
    this.mesh = new THREE.Mesh(geom, mat);
    this.mesh.position.set(-1.12, 1.35, -1.25);
    this.mesh.rotation.y = 0.56;
    this.mesh.visible = false;

    this.laserPos = new Float32Array([0, 0, 0, 0, 0, -1]);
    this.laserGeo = new THREE.BufferGeometry();
    this.laserGeo.setAttribute('position', new THREE.BufferAttribute(this.laserPos, 3));
    this.laserLine = new THREE.Line(
      this.laserGeo,
      new THREE.LineBasicMaterial({ color: 0x38bdf8 }),
    );
    this.laserLine.frustumCulled = false;
    this.laserLine.visible = false;
  }

  get visible(): boolean {
    return this.mesh.visible;
  }

  get isPointed(): boolean {
    return this.pointed;
  }

  setVisible(v: boolean): void {
    this.mesh.visible = v;
    if (!v) {
      this.pointed = false;
      this.hoveredId = null;
      this.laserLine.visible = false;
    } else {
      this.dirty = true;
    }
  }

  toggle(): boolean {
    this.setVisible(!this.mesh.visible);
    return this.mesh.visible;
  }

  setState(partial: Partial<VrMenuState>): void {
    Object.assign(this.state, partial);
    if (partial.wind) {
      this.state.wind = { ...partial.wind };
    }
    this.dirty = true;
  }

  private getButtons(): MenuButtonRect[] {
    const isPlacement = this.state.phase === 'PLACEMENT';
    return [
      {
        id: 'plat-0',
        label: 'West',
        x: 40,
        y: 194,
        w: 210,
        h: 58,
        active: this.state.activePlatformIdx === 0,
        onClick: () => {
          this.state.activePlatformIdx = 0;
          this.callbacks.onSelectPlatform(0);
          this.dirty = true;
        },
      },
      {
        id: 'plat-1',
        label: 'Centre',
        x: 279,
        y: 194,
        w: 210,
        h: 58,
        active: this.state.activePlatformIdx === 1,
        onClick: () => {
          this.state.activePlatformIdx = 1;
          this.callbacks.onSelectPlatform(1);
          this.dirty = true;
        },
      },
      {
        id: 'plat-2',
        label: 'East',
        x: 518,
        y: 194,
        w: 210,
        h: 58,
        active: this.state.activePlatformIdx === 2,
        onClick: () => {
          this.state.activePlatformIdx = 2;
          this.callbacks.onSelectPlatform(2);
          this.dirty = true;
        },
      },
      isPlacement
        ? {
            id: 'auto-place',
            label: 'Auto-Place Bases',
            x: 40,
            y: 288,
            w: 332,
            h: 58,
            active: true,
            onClick: () => {
              this.callbacks.onAutoPlace();
              this.dirty = true;
            },
          }
        : {
            id: 'bino',
            label: `Binoculars (B): ${this.state.binocularsOn ? 'ON' : 'OFF'}`,
            x: 40,
            y: 288,
            w: 332,
            h: 58,
            active: this.state.binocularsOn,
            onClick: () => {
              this.state.binocularsOn = this.callbacks.onToggleBinoculars();
              this.dirty = true;
            },
          },
      {
        id: 'arc',
        label: `Practice Arc: ${this.state.practiceArcOn ? 'ON' : 'OFF'}`,
        x: 396,
        y: 288,
        w: 332,
        h: 58,
        active: this.state.practiceArcOn,
        onClick: () => {
          this.state.practiceArcOn = this.callbacks.onTogglePracticeArc();
          this.dirty = true;
        },
      },
      {
        id: 'fps',
        label: `FPS: ${this.state.fpsOn ? 'ON' : 'OFF'}`,
        x: 340,
        y: 388,
        w: 112,
        h: 58,
        active: this.state.fpsOn,
        onClick: () => {
          this.state.fpsOn = this.callbacks.onToggleFps();
          this.dirty = true;
        },
      },
      {
        id: 'reset-map',
        label: 'Reset Map',
        x: 462,
        y: 388,
        w: 126,
        h: 58,
        onClick: () => {
          this.callbacks.onResetMap();
        },
      },
      {
        id: 'rematch',
        label: 'New Match',
        x: 598,
        y: 388,
        w: 130,
        h: 58,
        onClick: () => {
          this.callbacks.onNewMatch();
          this.dirty = true;
        },
      },
    ];
  }

  updatePointer(rightController: THREE.Object3D | null, triggerJustPressed: boolean): void {
    if (!this.mesh.visible || !rightController) {
      this.pointed = false;
      this.laserLine.visible = false;
      if (this.dirty) this.redraw();
      return;
    }

    rightController.getWorldPosition(this.tmpOrigin);
    rightController.getWorldQuaternion(this.tmpQuat);
    this.tmpDir.set(0, 0, -1).applyQuaternion(this.tmpQuat).normalize();

    this.raycaster.set(this.tmpOrigin, this.tmpDir);
    const hits = this.raycaster.intersectObject(this.mesh, false);

    if (hits.length === 0 || !hits[0].uv) {
      if (this.hoveredId !== null) {
        this.hoveredId = null;
        this.dirty = true;
      }
      this.pointed = false;
      this.laserLine.visible = false;
      if (this.dirty) this.redraw();
      return;
    }

    const hit = hits[0];
    this.pointed = true;
    this.laserLine.visible = true;
    this.laserPos[0] = this.tmpOrigin.x;
    this.laserPos[1] = this.tmpOrigin.y;
    this.laserPos[2] = this.tmpOrigin.z;
    this.laserPos[3] = hit.point.x;
    this.laserPos[4] = hit.point.y;
    this.laserPos[5] = hit.point.z;
    (this.laserGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;

    const px = hit.uv!.x * this.canvas.width;
    const py = (1 - hit.uv!.y) * this.canvas.height;

    const buttons = this.getButtons();
    let newHover: string | null = null;
    let hoveredBtn: MenuButtonRect | null = null;
    for (const btn of buttons) {
      if (px >= btn.x && px <= btn.x + btn.w && py >= btn.y && py <= btn.y + btn.h) {
        newHover = btn.id;
        hoveredBtn = btn;
        break;
      }
    }

    if (newHover !== this.hoveredId) {
      this.hoveredId = newHover;
      this.dirty = true;
    }

    if (triggerJustPressed && hoveredBtn) {
      hoveredBtn.onClick();
    }

    if (this.dirty) {
      this.redraw();
    }
  }

  private redraw(): void {
    this.dirty = false;
    const { ctx, canvas, state } = this;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = 'rgba(15, 22, 34, 0.92)';
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.8)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(6, 6, canvas.width - 12, canvas.height - 12, 22);
    ctx.fill();
    ctx.stroke();

    // Header + match phase banner
    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.fillText("BOMBERS' CANYON", 40, 52);

    const phaseText = formatPhase(state);
    ctx.fillStyle =
      state.phase === 'GAME_OVER'
        ? state.winner === 0
          ? '#4ade80'
          : '#f87171'
        : state.phase === 'PLAYER_TURN'
          ? '#4ade80'
          : '#38bdf8';
    ctx.font = 'bold 26px system-ui, sans-serif';
    const pw = ctx.measureText(phaseText).width;
    ctx.fillText(phaseText, canvas.width - 40 - pw, 52);

    // Score & instructions
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '20px system-ui, sans-serif';
    if (state.phase === 'PLACEMENT' && state.nextBaseKind) {
      const spec = BASE_SPECS[state.nextBaseKind];
      ctx.fillText(
        `Next Base: ${spec.label.toUpperCase()} (${spec.width}×${spec.depth}, ${spec.maxHp} HP)   •   Enemy: 5`,
        40,
        90,
      );
    } else {
      ctx.fillText(
        `Your Bases: ${state.playerRemaining}/5   •   Enemy Remaining: ${state.aiRemaining}/5`,
        40,
        90,
      );
    }

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '18px system-ui, sans-serif';
    ctx.fillText(
      state.phase === 'PLACEMENT'
        ? 'Grip: grab/move/scale map • Trigger on map: place (A rotates) or Auto-Place'
        : 'Left hand: bow • Right trigger: shoot • Grip: move/scale map • B: Bino • Y: Menu',
      40,
      122,
    );

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 17px system-ui, sans-serif';
    ctx.fillText('FIRING PLATFORM', 40, 178);
    ctx.fillText('TOOLS & OPTIONS', 40, 274);

    // Wind readout
    const windSpeed = Math.hypot(state.wind.x, state.wind.z);
    const windDir = formatWindDir(state.wind.x, state.wind.z);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 24px system-ui, sans-serif';
    ctx.fillText(`Wind: ${windSpeed.toFixed(1)} m/s ${windDir}`, 40, 426);

    for (const btn of this.getButtons()) {
      const hovered = this.hoveredId === btn.id;
      ctx.fillStyle = btn.active
        ? hovered
          ? '#f59e0b'
          : '#d97706'
        : hovered
          ? '#475569'
          : '#293548';
      ctx.strokeStyle = hovered ? '#fbbf24' : 'rgba(255,255,255,0.22)';
      ctx.lineWidth = hovered ? 3 : 2;
      ctx.beginPath();
      ctx.roundRect(btn.x, btn.y, btn.w, btn.h, 12);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 21px system-ui, sans-serif';
      const textWidth = ctx.measureText(btn.label).width;
      ctx.fillText(btn.label, btn.x + (btn.w - textWidth) * 0.5, btn.y + 37);
    }

    this.texture.needsUpdate = true;
  }
}

function formatPhase(s: VrMenuState): string {
  if (s.phase === 'PLACEMENT') return `PLACE BASES (${s.placedCount}/5)`;
  if (s.phase === 'PLAYER_TURN') return `YOUR TURN • ${Math.ceil(s.turnTimer)}s`;
  if (s.phase === 'RESOLVING') return 'SHOT IN FLIGHT...';
  if (s.phase === 'AI_TURN') return 'OPPONENT TURN';
  return s.winner === 0 ? 'VICTORY!' : 'DEFEAT';
}

function formatWindDir(wx: number, wz: number): string {
  if (Math.hypot(wx, wz) < 0.15) return 'Calm';
  const angle = Math.atan2(wx, -wz);
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round(((angle + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 4)) % 8;
  return dirs[idx];
}
