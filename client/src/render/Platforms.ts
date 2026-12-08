import * as THREE from 'three';
import { PLATFORM_DECK_OFFSET, type PlatformSite } from '@bombers/shared';

export function createPlatformPlaceholders(platforms: readonly PlatformSite[]): THREE.Group {
  const group = new THREE.Group();
  group.name = 'PlatformPlaceholders';

  const count = platforms.length;

  // Stone foundation pillars (1 instanced draw call)
  const pillarHeight = PLATFORM_DECK_OFFSET - 0.36;
  const pillarGeo = new THREE.BoxGeometry(3.2, pillarHeight, 3.2);
  const pillarMat = new THREE.MeshBasicMaterial({ color: 0x767470 });
  const pillars = new THREE.InstancedMesh(pillarGeo, pillarMat, count);

  // Wooden decks (1 instanced draw call)
  const deckGeo = new THREE.BoxGeometry(4.6, 0.36, 4.6);
  const deckMat = new THREE.MeshBasicMaterial({ color: 0xa47444 });
  const decks = new THREE.InstancedMesh(deckGeo, deckMat, count);

  // 4 corner posts per platform (1 instanced draw call)
  const postGeo = new THREE.BoxGeometry(0.24, 1.3, 0.24);
  const postMat = new THREE.MeshBasicMaterial({ color: 0x6b4726 });
  const posts = new THREE.InstancedMesh(postGeo, postMat, count * 4);

  const dummy = new THREE.Object3D();
  const offsets: ReadonlyArray<[number, number]> = [
    [-2.1, -2.1],
    [2.1, -2.1],
    [-2.1, 2.1],
    [2.1, 2.1],
  ];

  platforms.forEach((p, idx) => {
    const cx = p.x + 0.5;
    const cz = p.z + 0.5;
    const deckTop = p.floorY + PLATFORM_DECK_OFFSET;

    dummy.position.set(cx, deckTop - 0.36 - pillarHeight * 0.5, cz);
    dummy.updateMatrix();
    pillars.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(cx, deckTop - 0.18, cz);
    dummy.updateMatrix();
    decks.setMatrixAt(idx, dummy.matrix);

    offsets.forEach(([ox, oz], k) => {
      dummy.position.set(cx + ox, deckTop + 0.65, cz + oz);
      dummy.updateMatrix();
      posts.setMatrixAt(idx * 4 + k, dummy.matrix);
    });
  });

  pillars.instanceMatrix.needsUpdate = true;
  decks.instanceMatrix.needsUpdate = true;
  posts.instanceMatrix.needsUpdate = true;

  group.add(pillars, decks, posts);
  return group;
}
