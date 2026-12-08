import * as THREE from 'three';
import { XRControllerModelFactory } from 'three/examples/jsm/webxr/XRControllerModelFactory.js';
import { PLATFORM_DECK_OFFSET, PLAYER_EYE_HEIGHT, type PlatformSite } from '@bombers/shared';
import type { VrDebugPanel } from '../ui/VrDebugPanel.js';

export class PlayerRig {
  readonly group = new THREE.Group();
  readonly camera: THREE.PerspectiveCamera;
  private readonly keys = new Set<string>();
  private yaw = Math.PI; // looking +Z (south) from north rim
  private pitch = -0.18;
  private pointerLocked = false;
  private inVr = false;
  private leftStickWasPressed = false;
  private readonly debugPanel: VrDebugPanel;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly spawnPlatform: PlatformSite;

  constructor(
    renderer: THREE.WebGLRenderer,
    camera: THREE.PerspectiveCamera,
    spawnPlatform: PlatformSite,
    debugPanel: VrDebugPanel,
    crosshairEl: HTMLElement,
  ) {
    this.renderer = renderer;
    this.camera = camera;
    this.spawnPlatform = spawnPlatform;
    this.debugPanel = debugPanel;

    this.group.position.set(
      spawnPlatform.x + 0.5,
      spawnPlatform.floorY + PLATFORM_DECK_OFFSET,
      spawnPlatform.z + 0.5,
    );
    // In VR, rotate rig so forward (-Z) points toward opponent (+Z if facing === 1)
    this.group.rotation.y = spawnPlatform.facing === 1 ? Math.PI : 0;

    this.camera.rotation.order = 'YXZ';
    this.resetDesktopCamera();
    this.group.add(this.camera);

    // WebXR controllers + models
    const modelFactory = new XRControllerModelFactory();
    for (let i = 0; i < 2; i++) {
      const controller = renderer.xr.getController(i);
      this.group.add(controller);

      const grip = renderer.xr.getControllerGrip(i);
      grip.add(modelFactory.createControllerModel(grip));
      this.group.add(grip);

      controller.addEventListener('connected', (ev) => {
        const source = ev.data as XRInputSource;
        if (source.handedness === 'left') {
          controller.add(this.debugPanel.mesh);
        }
      });
    }

    renderer.xr.addEventListener('sessionstart', () => {
      this.inVr = true;
      this.camera.position.set(0, 0, 0);
      this.camera.rotation.set(0, 0, 0);
      this.group.position.set(
        this.spawnPlatform.x + 0.5,
        this.spawnPlatform.floorY + PLATFORM_DECK_OFFSET,
        this.spawnPlatform.z + 0.5,
      );
      this.group.rotation.y = this.spawnPlatform.facing === 1 ? Math.PI : 0;
    });

    renderer.xr.addEventListener('sessionend', () => {
      this.inVr = false;
      this.resetDesktopCamera();
    });

    // Desktop fly controls
    const dom = renderer.domElement;
    dom.addEventListener('click', () => {
      if (!this.inVr && document.pointerLockElement !== dom) {
        dom.requestPointerLock();
      }
    });

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === dom;
      crosshairEl.style.display = this.pointerLocked ? 'block' : 'none';
    });

    document.addEventListener('mousemove', (ev) => {
      if (!this.pointerLocked || this.inVr) return;
      this.yaw -= ev.movementX * 0.0022;
      this.pitch = Math.max(
        -Math.PI * 0.47,
        Math.min(Math.PI * 0.47, this.pitch - ev.movementY * 0.0022),
      );
      this.applyDesktopRotation();
    });

    window.addEventListener('keydown', (ev) => {
      this.keys.add(ev.code);
    });
    window.addEventListener('keyup', (ev) => {
      this.keys.delete(ev.code);
    });
  }

  private resetDesktopCamera(): void {
    // Rig has rotation.y = PI (when facing +Z), so local camera yaw = 0 faces south!
    this.yaw = 0;
    this.pitch = -0.18;
    this.camera.position.set(0, PLAYER_EYE_HEIGHT, 0);
    this.applyDesktopRotation();
  }

  private applyDesktopRotation(): void {
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
  }

  update(dt: number): void {
    if (this.inVr) {
      this.pollVrButtons();
      return;
    }

    const forward = new THREE.Vector3();
    this.camera.getWorldDirection(forward);
    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();

    const move = new THREE.Vector3();
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) move.add(forward);
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) move.sub(forward);
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) move.add(right);
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) move.sub(right);
    if (this.keys.has('KeyE') || this.keys.has('Space')) move.y += 1;
    if (this.keys.has('KeyQ') || this.keys.has('ControlLeft')) move.y -= 1;

    if (move.lengthSq() > 0) {
      const speed = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 36 : 16;
      move.normalize().multiplyScalar(speed * dt);
      // Transform world move into rig local space since camera is child of group
      const invQuat = this.group.quaternion.clone().invert();
      move.applyQuaternion(invQuat);
      this.camera.position.add(move);
    }
  }

  private pollVrButtons(): void {
    const session = this.renderer.xr.getSession();
    if (!session) return;
    for (const source of session.inputSources) {
      if (source.handedness === 'left' && source.gamepad) {
        // Button 3 is standard xr-standard thumbstick click
        const pressed = Boolean(source.gamepad.buttons[3]?.pressed);
        if (pressed && !this.leftStickWasPressed) {
          this.debugPanel.toggle();
        }
        this.leftStickWasPressed = pressed;
      }
    }
  }
}
