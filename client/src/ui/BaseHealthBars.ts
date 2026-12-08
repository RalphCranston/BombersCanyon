import * as THREE from 'three';
import type { PlacedBase } from '@bombers/shared';

interface BarSlot {
  mesh: THREE.Mesh;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  lastHp: number;
  lastDestroyed: boolean;
}

export class BaseHealthBars {
  readonly group = new THREE.Group();
  private readonly slots = new Map<string, BarSlot>();
  private readonly barGeo = new THREE.PlaneGeometry(7.2, 2.0);
  private readonly tmpCamPos = new THREE.Vector3();

  constructor() {
    this.group.name = 'BaseHealthBars';
  }

  sync(bases: readonly PlacedBase[], camera: THREE.Camera): void {
    camera.getWorldPosition(this.tmpCamPos);

    for (const b of bases) {
      const visible = b.side === 0 || b.revealed;
      let slot = this.slots.get(b.id);

      if (!visible) {
        if (slot) slot.mesh.visible = false;
        continue;
      }

      if (!slot) {
        const canvas = document.createElement('canvas');
        canvas.width = 256;
        canvas.height = 72;
        const ctx = canvas.getContext('2d')!;
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        const mat = new THREE.MeshBasicMaterial({
          map: texture,
          transparent: true,
          depthTest: true,
        });
        const mesh = new THREE.Mesh(this.barGeo, mat);
        this.group.add(mesh);
        slot = { mesh, canvas, ctx, texture, lastHp: -1, lastDestroyed: false };
        this.slots.set(b.id, slot);
      }

      slot.mesh.visible = true;
      slot.mesh.position.set(b.x + 0.5, b.y + 8.5, b.z + 0.5);
      slot.mesh.lookAt(this.tmpCamPos);

      if (slot.lastHp !== b.hp || slot.lastDestroyed !== b.destroyed) {
        slot.lastHp = b.hp;
        slot.lastDestroyed = b.destroyed;
        this.redraw(slot, b);
      }
    }
  }

  clear(): void {
    for (const slot of this.slots.values()) {
      this.group.remove(slot.mesh);
      (slot.mesh.material as THREE.Material).dispose();
      slot.texture.dispose();
    }
    this.slots.clear();
  }

  private redraw(slot: BarSlot, b: PlacedBase): void {
    const { ctx, canvas } = slot;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = 'rgba(15, 22, 34, 0.85)';
    ctx.strokeStyle = b.side === 0 ? '#22c55e' : '#ef4444';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(4, 4, canvas.width - 8, canvas.height - 8, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 20px system-ui, sans-serif';
    const title = b.destroyed
      ? `${b.kind.toUpperCase()} • DESTROYED`
      : `${b.kind.toUpperCase()} • ${b.hp} HP`;
    ctx.fillText(title, 16, 30);

    // Health bar track
    ctx.fillStyle = '#334155';
    ctx.fillRect(16, 42, 224, 16);

    const frac = Math.max(0, Math.min(1, b.hp / b.maxHp));
    ctx.fillStyle = b.destroyed
      ? '#475569'
      : b.side === 0
        ? '#22c55e'
        : frac > 0.4
          ? '#ef4444'
          : '#f59e0b';
    ctx.fillRect(16, 42, Math.round(224 * frac), 16);

    slot.texture.needsUpdate = true;
  }
}
