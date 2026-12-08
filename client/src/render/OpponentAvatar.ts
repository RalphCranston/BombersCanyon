import * as THREE from 'three';
import { PLATFORM_DECK_OFFSET, type PlatformSite } from '@bombers/shared';

export class OpponentAvatar {
  readonly group = new THREE.Group();

  constructor() {
    this.group.name = 'OpponentAvatar';

    const bodyMat = new THREE.MeshBasicMaterial({ color: 0xb91c1c });
    const trimMat = new THREE.MeshBasicMaterial({ color: 0xfca5a5 });
    const headMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0 });
    const bowMat = new THREE.MeshBasicMaterial({ color: 0x7c4d25 });

    const legs = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.78, 0.24), trimMat);
    legs.position.y = 0.39;

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.68, 0.3), bodyMat);
    torso.position.y = 1.12;

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.36, 0.36), headMat);
    head.position.y = 1.66;

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, 0.04), trimMat);
    visor.position.set(0, 1.68, -0.19);

    const bow = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.0, 0.08), bowMat);
    bow.position.set(-0.36, 1.25, -0.25);

    this.group.add(legs, torso, head, visor, bow);
  }

  setPlatform(platform: PlatformSite): void {
    this.group.position.set(
      platform.x + 0.5,
      platform.floorY + PLATFORM_DECK_OFFSET,
      platform.z + 0.5,
    );
    // Face North (-Z) when on South side (facing === -1)
    this.group.rotation.y = platform.facing === -1 ? 0 : Math.PI;
  }
}
