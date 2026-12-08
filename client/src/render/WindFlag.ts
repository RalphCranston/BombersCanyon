import * as THREE from 'three';
import { PLATFORM_DECK_OFFSET, type PlatformSite, type Vec3 } from '@bombers/shared';

export class WindFlag {
  readonly group = new THREE.Group();
  private readonly pivot = new THREE.Group();
  private readonly pennant: THREE.Mesh;
  private windSpeed = 0;

  constructor() {
    this.group.name = 'WindFlag';

    const poleGeo = new THREE.CylinderGeometry(0.04, 0.05, 2.8, 6);
    const poleMat = new THREE.MeshBasicMaterial({ color: 0x5c4028 });
    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.y = 1.4;
    this.group.add(pole);

    const pennantGeo = new THREE.ConeGeometry(0.24, 1.05, 4);
    pennantGeo.rotateX(Math.PI * 0.5);
    pennantGeo.translate(0, 0, 0.52);
    const pennantMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    this.pennant = new THREE.Mesh(pennantGeo, pennantMat);

    this.pivot.position.set(0, 2.68, 0);
    this.pivot.add(this.pennant);
    this.group.add(this.pivot);
  }

  setPlatform(platform: PlatformSite): void {
    this.group.position.set(
      platform.x + 2.35,
      platform.floorY + PLATFORM_DECK_OFFSET,
      platform.z + 2.35,
    );
  }

  setWind(wind: Vec3): void {
    this.windSpeed = Math.hypot(wind.x, wind.z);
    if (this.windSpeed > 0.05) {
      // Cone points +Z at rotation.y = 0
      this.pivot.rotation.y = Math.atan2(wind.x, wind.z);
    }
  }

  update(timeSec: number): void {
    const t = Math.min(1, this.windSpeed / 4);
    const droop = THREE.MathUtils.lerp(-0.95, -0.05, t);
    const flutter = Math.sin(timeSec * (4 + t * 8)) * (0.04 + t * 0.14);
    this.pennant.rotation.x = droop + flutter * 0.5;
    this.pennant.rotation.y = flutter;
  }
}
