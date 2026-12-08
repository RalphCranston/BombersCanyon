import * as THREE from 'three';
import { XRControllerModelFactory } from 'three/examples/jsm/webxr/XRControllerModelFactory.js';
import { PLATFORM_DECK_OFFSET, PLAYER_EYE_HEIGHT, type PlatformSite } from '@bombers/shared';
import type { VrDebugPanel } from '../ui/VrDebugPanel.js';

export type Handedness = 'left' | 'right';

export class PlayerRig {
  readonly group = new THREE.Group();
  readonly camera: THREE.PerspectiveCamera;

  private readonly keys = new Set<string>();
  private yaw = 0;
  private pitch = -0.05;
  private pointerLocked = false;
  private inVr = false;

  private leftController: THREE.Group | null = null;
  private rightController: THREE.Group | null = null;
  private leftInputSource: XRInputSource | null = null;
  private rightInputSource: XRInputSource | null = null;

  private leftStickWasPressed = false;
  private menuBtnWasPressed = false;
  private binoBtnWasPressed = false;
  private rotateBtnWasPressed = false;
  private stickZoomCooldown = 0;
  private rightTriggerNow = false;
  private rightTriggerPrev = false;
  private leftGripNow = false;
  private rightGripNow = false;

  private readonly fadeMesh: THREE.Mesh;
  private fadeTimer = 0;
  private fadeDuration = 0.24;
  private pendingPlatform: PlatformSite | null = null;
  private currentPlatform: PlatformSite;

  private readonly debugPanel: VrDebugPanel;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly onToggleMenu?: () => void;
  private readonly onToggleBinoculars?: () => void;
  private readonly onToggleBinoZoom?: () => void;
  private readonly onRotatePlacement?: () => void;

  constructor(opts: {
    renderer: THREE.WebGLRenderer;
    camera: THREE.PerspectiveCamera;
    spawnPlatform: PlatformSite;
    debugPanel: VrDebugPanel;
    crosshairEl: HTMLElement;
    onToggleMenu?: () => void;
    onToggleBinoculars?: () => void;
    onToggleBinoZoom?: () => void;
    onRotatePlacement?: () => void;
    onSessionStart?: () => void;
    onSessionEnd?: () => void;
  }) {
    this.renderer = opts.renderer;
    this.camera = opts.camera;
    this.currentPlatform = opts.spawnPlatform;
    this.debugPanel = opts.debugPanel;
    this.onToggleMenu = opts.onToggleMenu;
    this.onToggleBinoculars = opts.onToggleBinoculars;
    this.onToggleBinoZoom = opts.onToggleBinoZoom;
    this.onRotatePlacement = opts.onRotatePlacement;

    this.applyPlatformPose(this.currentPlatform);
    this.camera.rotation.order = 'YXZ';
    this.resetDesktopCamera();
    this.group.add(this.camera);

    // Comfort fade sphere around camera for platform teleport
    const fadeGeo = new THREE.SphereGeometry(0.4, 8, 8);
    const fadeMat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      side: THREE.BackSide,
      transparent: true,
      opacity: 0,
      depthTest: false,
    });
    this.fadeMesh = new THREE.Mesh(fadeGeo, fadeMat);
    this.fadeMesh.renderOrder = 1000;
    this.fadeMesh.visible = false;
    this.camera.add(this.fadeMesh);

    // WebXR controllers + models
    const modelFactory = new XRControllerModelFactory();
    for (let i = 0; i < 2; i++) {
      const controller = this.renderer.xr.getController(i);
      this.group.add(controller);

      const grip = this.renderer.xr.getControllerGrip(i);
      grip.add(modelFactory.createControllerModel(grip));
      this.group.add(grip);

      controller.addEventListener('connected', (ev) => {
        const source = ev.data as XRInputSource;
        if (source.handedness === 'left') {
          this.leftController = controller;
          this.leftInputSource = source;
          controller.add(this.debugPanel.mesh);
        } else if (source.handedness === 'right') {
          this.rightController = controller;
          this.rightInputSource = source;
        }
      });

      controller.addEventListener('disconnected', (ev) => {
        const source = ev.data as XRInputSource | undefined;
        if (source?.handedness === 'left') {
          this.leftController = null;
          this.leftInputSource = null;
        } else if (source?.handedness === 'right') {
          this.rightController = null;
          this.rightInputSource = null;
        }
      });
    }

    this.renderer.xr.addEventListener('sessionstart', () => {
      this.inVr = true;
      this.camera.position.set(0, 0, 0);
      this.camera.rotation.set(0, 0, 0);
      this.applyPlatformPose(this.currentPlatform);
      opts.onSessionStart?.();
    });

    this.renderer.xr.addEventListener('sessionend', () => {
      this.inVr = false;
      this.leftController = null;
      this.rightController = null;
      this.leftInputSource = null;
      this.rightInputSource = null;
      this.resetDesktopCamera();
      opts.onSessionEnd?.();
    });

    // Desktop fly controls
    const dom = this.renderer.domElement;
    dom.addEventListener('click', () => {
      if (!this.inVr && document.pointerLockElement !== dom) {
        dom.requestPointerLock();
      }
    });

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === dom;
      opts.crosshairEl.style.display = this.pointerLocked ? 'block' : 'none';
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

  get isInVr(): boolean {
    return this.inVr;
  }

  get isPointerLocked(): boolean {
    return this.pointerLocked;
  }

  get activePlatform(): PlatformSite {
    return this.currentPlatform;
  }

  getLeftController(): THREE.Group | null {
    return this.leftController;
  }

  getRightController(): THREE.Group | null {
    return this.rightController;
  }

  isTriggerPressed(hand: Handedness): boolean {
    if (hand === 'right') return this.rightTriggerNow;
    return Boolean(this.leftInputSource?.gamepad?.buttons[0]?.pressed);
  }

  isTriggerJustPressed(hand: Handedness): boolean {
    if (hand === 'right') return this.rightTriggerNow && !this.rightTriggerPrev;
    return false;
  }

  isGripPressed(hand: Handedness): boolean {
    return hand === 'left' ? this.leftGripNow : this.rightGripNow;
  }

  pulseHaptics(hand: Handedness, intensity: number, durationMs: number): void {
    const src = hand === 'left' ? this.leftInputSource : this.rightInputSource;
    const actuator = src?.gamepad?.hapticActuators?.[0] as
      | { pulse?: (value: number, duration: number) => Promise<boolean> }
      | undefined;
    if (actuator?.pulse) {
      actuator.pulse(Math.max(0, Math.min(1, intensity)), durationMs).catch(() => {});
    }
  }

  teleportToPlatform(platform: PlatformSite): void {
    if (platform.index === this.currentPlatform.index && platform.side === this.currentPlatform.side) {
      return;
    }
    if (this.inVr) {
      this.pendingPlatform = platform;
      this.fadeTimer = this.fadeDuration;
      this.fadeMesh.visible = true;
    } else {
      this.currentPlatform = platform;
      this.applyPlatformPose(platform);
      this.resetDesktopCamera();
    }
  }

  snapToPlatform(platform: PlatformSite): void {
    this.pendingPlatform = null;
    this.fadeTimer = 0;
    this.fadeMesh.visible = false;
    this.currentPlatform = platform;
    this.applyPlatformPose(platform);
    if (!this.inVr) {
      this.resetDesktopCamera();
    }
  }

  private applyPlatformPose(platform: PlatformSite): void {
    this.group.position.set(
      platform.x + 0.5,
      platform.floorY + PLATFORM_DECK_OFFSET,
      platform.z + 0.5,
    );
    this.group.rotation.y = platform.facing === 1 ? Math.PI : 0;
  }

  private resetDesktopCamera(): void {
    this.yaw = 0;
    this.pitch = -0.05;
    this.camera.position.set(0, PLAYER_EYE_HEIGHT, 0);
    this.applyDesktopRotation();
  }

  private applyDesktopRotation(): void {
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
  }

  update(dt: number): void {
    // Handle comfort fade teleport
    if (this.fadeTimer > 0) {
      this.fadeTimer -= dt;
      const half = this.fadeDuration * 0.5;
      if (this.pendingPlatform && this.fadeTimer <= half) {
        this.currentPlatform = this.pendingPlatform;
        this.applyPlatformPose(this.pendingPlatform);
        this.pendingPlatform = null;
      }
      const alpha =
        this.fadeTimer > half
          ? 1 - (this.fadeTimer - half) / half
          : Math.max(0, this.fadeTimer / half);
      (this.fadeMesh.material as THREE.MeshBasicMaterial).opacity = alpha;
      if (this.fadeTimer <= 0) {
        this.fadeMesh.visible = false;
      }
    }

    if (this.inVr) {
      this.pollVrButtons(dt);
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
      const invQuat = this.group.quaternion.clone().invert();
      move.applyQuaternion(invQuat);
      this.camera.position.add(move);
    }
  }

  private pollVrButtons(dt: number): void {
    const session = this.renderer.xr.getSession();
    if (!session) return;

    this.rightTriggerPrev = this.rightTriggerNow;
    this.rightTriggerNow = false;
    this.leftGripNow = false;
    this.rightGripNow = false;
    if (this.stickZoomCooldown > 0) this.stickZoomCooldown -= dt;

    for (const source of session.inputSources) {
      if (source.handedness === 'left') {
        this.leftInputSource = source;
        const gp = source.gamepad;
        if (!gp) continue;
        this.leftGripNow = Boolean(gp.buttons[1]?.pressed);

        // Button 3: thumbstick click -> FPS panel
        const stickPressed = Boolean(gp.buttons[3]?.pressed);
        if (stickPressed && !this.leftStickWasPressed) {
          this.debugPanel.toggle();
        }
        this.leftStickWasPressed = stickPressed;

        // Button 5 (Y) or 4 (X) -> VR menu panel
        const menuPressed = Boolean(gp.buttons[5]?.pressed || gp.buttons[4]?.pressed);
        if (menuPressed && !this.menuBtnWasPressed) {
          this.onToggleMenu?.();
        }
        this.menuBtnWasPressed = menuPressed;
      } else if (source.handedness === 'right') {
        this.rightInputSource = source;
        const gp = source.gamepad;
        this.rightTriggerNow = Boolean(gp?.buttons[0]?.pressed);
        if (!gp) continue;
        this.rightGripNow = Boolean(gp.buttons[1]?.pressed);

        // Button 5 (B) -> Binoculars toggle
        const bPressed = Boolean(gp.buttons[5]?.pressed);
        if (bPressed && !this.binoBtnWasPressed) {
          this.onToggleBinoculars?.();
        }
        this.binoBtnWasPressed = bPressed;

        // Button 4 (A) -> Rotate placement ghost
        const aPressed = Boolean(gp.buttons[4]?.pressed);
        if (aPressed && !this.rotateBtnWasPressed) {
          this.onRotatePlacement?.();
        }
        this.rotateBtnWasPressed = aPressed;

        // Right thumbstick Y flick -> toggle 4x / 8x zoom
        const stickY = gp.axes[3] ?? 0;
        if (Math.abs(stickY) > 0.65 && this.stickZoomCooldown <= 0) {
          this.stickZoomCooldown = 0.35;
          this.onToggleBinoZoom?.();
        }
      }
    }
  }
}
