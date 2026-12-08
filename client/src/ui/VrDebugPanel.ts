import * as THREE from 'three';

export class VrDebugPanel {
  readonly mesh: THREE.Mesh;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private lastDraw = 0;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 512;
    this.canvas.height = 256;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Could not get 2D context for VrDebugPanel');
    this.ctx = ctx;

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;

    const geom = new THREE.PlaneGeometry(0.36, 0.18);
    const mat = new THREE.MeshBasicMaterial({
      map: this.texture,
      transparent: true,
      depthTest: false,
    });
    this.mesh = new THREE.Mesh(geom, mat);
    this.mesh.renderOrder = 99;
    this.mesh.visible = false;
    this.mesh.position.set(0, 0.14, -0.12);
    this.mesh.rotation.x = -0.5;
  }

  get visible(): boolean {
    return this.mesh.visible;
  }

  toggle(): void {
    this.mesh.visible = !this.mesh.visible;
    if (this.mesh.visible) {
      this.lastDraw = 0;
    }
  }

  update(nowMs: number, lines: readonly string[]): void {
    if (!this.mesh.visible) return;
    if (nowMs - this.lastDraw < 250) return;
    this.lastDraw = nowMs;

    const { ctx, canvas } = this;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(12, 16, 24, 0.85)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(4, 4, canvas.width - 8, canvas.height - 8, 16);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 28px monospace';
    lines.forEach((line, idx) => {
      ctx.fillText(line, 24, 48 + idx * 38);
    });
    this.texture.needsUpdate = true;
  }
}
