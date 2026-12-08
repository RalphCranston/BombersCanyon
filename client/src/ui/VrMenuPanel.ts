import * as THREE from 'three';
import type { Vec3 } from '@bombers/shared';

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
  onTogglePracticeArc: () => boolean;
  onToggleFps: () => boolean;
  onNewWind: () => void;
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

  private activePlatformIdx = 1;
  private practiceArcOn = false;
  private fpsOn = false;
  private wind: Vec3 = { x: 0, y: 0, z: 0 };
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

    // Right-hand laser pointer line (in world/rig space, updated when hovering menu)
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

  setState(state: {
    activePlatformIdx?: number;
    practiceArcOn?: boolean;
    fpsOn?: boolean;
    wind?: Vec3;
  }): void {
    if (state.activePlatformIdx !== undefined) this.activePlatformIdx = state.activePlatformIdx;
    if (state.practiceArcOn !== undefined) this.practiceArcOn = state.practiceArcOn;
    if (state.fpsOn !== undefined) this.fpsOn = state.fpsOn;
    if (state.wind !== undefined) this.wind = { ...state.wind };
    this.dirty = true;
  }

  private getButtons(): MenuButtonRect[] {
    return [
      {
        id: 'plat-0',
        label: 'West',
        x: 40,
        y: 178,
        w: 210,
        h: 64,
        active: this.activePlatformIdx === 0,
        onClick: () => {
          this.activePlatformIdx = 0;
          this.callbacks.onSelectPlatform(0);
          this.dirty = true;
        },
      },
      {
        id: 'plat-1',
        label: 'Centre',
        x: 279,
        y: 178,
        w: 210,
        h: 64,
        active: this.activePlatformIdx === 1,
        onClick: () => {
          this.activePlatformIdx = 1;
          this.callbacks.onSelectPlatform(1);
          this.dirty = true;
        },
      },
      {
        id: 'plat-2',
        label: 'East',
        x: 518,
        y: 178,
        w: 210,
        h: 64,
        active: this.activePlatformIdx === 2,
        onClick: () => {
          this.activePlatformIdx = 2;
          this.callbacks.onSelectPlatform(2);
          this.dirty = true;
        },
      },
      {
        id: 'arc',
        label: `Practice Arc: ${this.practiceArcOn ? 'ON' : 'OFF'}`,
        x: 40,
        y: 282,
        w: 332,
        h: 64,
        active: this.practiceArcOn,
        onClick: () => {
          this.practiceArcOn = this.callbacks.onTogglePracticeArc();
          this.dirty = true;
        },
      },
      {
        id: 'fps',
        label: `FPS Panel: ${this.fpsOn ? 'ON' : 'OFF'}`,
        x: 396,
        y: 282,
        w: 332,
        h: 64,
        active: this.fpsOn,
        onClick: () => {
          this.fpsOn = this.callbacks.onToggleFps();
          this.dirty = true;
        },
      },
      {
        id: 'wind',
        label: 'New Wind',
        x: 396,
        y: 386,
        w: 162,
        h: 64,
        onClick: () => {
          this.callbacks.onNewWind();
          this.dirty = true;
        },
      },
      {
        id: 'hide',
        label: 'Hide (Y)',
        x: 574,
        y: 386,
        w: 154,
        h: 64,
        onClick: () => {
          this.setVisible(false);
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
    const { ctx, canvas } = this;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Panel backdrop
    ctx.fillStyle = 'rgba(15, 22, 34, 0.90)';
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.75)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(6, 6, canvas.width - 12, canvas.height - 12, 22);
    ctx.fill();
    ctx.stroke();

    // Header
    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 34px system-ui, sans-serif';
    ctx.fillText("BOMBERS' CANYON", 40, 56);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '20px system-ui, sans-serif';
    ctx.fillText('Left hand: bow   •   Right trigger near string: draw & release', 40, 92);
    ctx.fillText('Point right hand at menu + trigger to click   •   Y button: toggle menu', 40, 120);

    // Section labels
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 18px system-ui, sans-serif';
    ctx.fillText('FIRING PLATFORM', 40, 164);
    ctx.fillText('OPTIONS', 40, 268);

    // Wind readout
    const windSpeed = Math.hypot(this.wind.x, this.wind.z);
    const windDir = formatWindDir(this.wind.x, this.wind.z);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.fillText(`Wind: ${windSpeed.toFixed(1)} m/s ${windDir}`, 40, 428);

    // Buttons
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
      ctx.font = 'bold 24px system-ui, sans-serif';
      const textWidth = ctx.measureText(btn.label).width;
      ctx.fillText(btn.label, btn.x + (btn.w - textWidth) * 0.5, btn.y + 41);
    }

    this.texture.needsUpdate = true;
  }
}

function formatWindDir(wx: number, wz: number): string {
  if (Math.hypot(wx, wz) < 0.15) return 'Calm';
  const angle = Math.atan2(wx, -wz); // 0 = N (-Z), +PI/2 = E (+X)
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round(((angle + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 4)) % 8;
  return dirs[idx];
}
