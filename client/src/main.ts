import * as THREE from 'three';
import { createSeededNoise, generateWorld, type Vec3 } from '@bombers/shared';
import { SoundFX } from './audio/SoundFX.js';
import { BowSystem } from './game/BowSystem.js';
import { ExplosionFX } from './game/ExplosionFX.js';
import { ProjectileManager } from './game/ProjectileManager.js';
import { createPlatformPlaceholders } from './render/Platforms.js';
import { setupSky } from './render/Sky.js';
import { createVoxelMaterials } from './render/VoxelMaterial.js';
import { WindFlag } from './render/WindFlag.js';
import { VrDebugPanel } from './ui/VrDebugPanel.js';
import { VrMenuPanel } from './ui/VrMenuPanel.js';
import { ChunkManager } from './voxel/ChunkManager.js';
import { PlayerRig } from './xr/PlayerRig.js';

interface DebugStats {
  fps: number;
  calls: number;
  triangles: number;
  chunks: number;
  seed: number;
  meshingDone: boolean;
}

declare global {
  interface Window {
    __stats?: DebugStats;
  }
}

function parseSeed(): number {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('seed');
  if (raw !== null) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) return Math.floor(parsed);
  }
  return Math.floor(Math.random() * 1_000_000);
}

function connectWebSocket(statusEl: HTMLElement, seed: number): void {
  const isDevOrServerPort =
    window.location.port === '5173' ||
    window.location.port === '5174' ||
    window.location.port === '8443' ||
    new URLSearchParams(window.location.search).has('ws');

  if (!isDevOrServerPort || window.location.hostname.endsWith('.github.io')) {
    statusEl.textContent = `Solo sandbox • Seed ${seed}`;
    return;
  }

  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const url = `${proto}//${window.location.host}/ws`;
  const ws = new WebSocket(url);

  ws.addEventListener('open', () => {
    statusEl.textContent = `Connected (WS) • Seed ${seed}`;
  });
  ws.addEventListener('message', (ev) => {
    try {
      const msg = JSON.parse(String(ev.data)) as { type?: string };
      if (msg.type === 'hello') {
        statusEl.textContent = `Server ready • Seed ${seed}`;
      }
    } catch {
      // ignore
    }
  });
  ws.addEventListener('close', () => {
    statusEl.textContent = `Offline preview • Seed ${seed}`;
  });
  ws.addEventListener('error', () => {
    statusEl.textContent = `Offline preview • Seed ${seed}`;
  });
}

async function init(): Promise<void> {
  const appEl = document.getElementById('app')!;
  const landingEl = document.getElementById('landing')!;
  const statusEl = document.getElementById('status')!;
  const debugEl = document.getElementById('debug')!;
  const crosshairEl = document.getElementById('crosshair')!;
  const btnCpu = document.getElementById('btn-cpu') as HTMLButtonElement;
  const btnVr = document.getElementById('btn-vr') as HTMLButtonElement;

  const seed = parseSeed();
  connectWebSocket(statusEl, seed);

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local-floor');
  renderer.xr.setFramebufferScaleFactor(1.0);
  renderer.xr.setFoveation(1);
  appEl.appendChild(renderer.domElement);

  const soundFX = new SoundFX();
  let activeSession: XRSession | null = null;
  btnVr.disabled = true;
  btnVr.textContent = 'VR (Quest Browser)';

  if (navigator.xr) {
    navigator.xr
      .isSessionSupported('immersive-vr')
      .then((supported) => {
        if (supported) {
          btnVr.disabled = false;
          btnVr.textContent = 'Enter VR';
        }
      })
      .catch(() => {});
  }

  btnVr.addEventListener('click', async () => {
    soundFX.unlock();
    if (activeSession) {
      await activeSession.end();
      return;
    }
    if (!navigator.xr) return;
    try {
      const session = await navigator.xr.requestSession('immersive-vr', {
        optionalFeatures: ['local-floor', 'bounded-floor'],
      });
      activeSession = session;
      landingEl.style.display = 'none';
      btnVr.textContent = 'Exit VR';
      session.addEventListener('end', () => {
        activeSession = null;
        landingEl.style.display = '';
        btnVr.textContent = 'Enter VR';
      });
      await renderer.xr.setSession(session);
    } catch (err) {
      statusEl.textContent = `VR launch failed: ${String(err)}`;
    }
  });

  btnCpu.addEventListener('click', () => {
    soundFX.unlock();
    statusEl.textContent = `Bow Sandbox (Click to aim, Hold LMB/F to shoot) • Seed ${seed}`;
    renderer.domElement.requestPointerLock();
  });

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    75,
    window.innerWidth / window.innerHeight,
    0.2,
    600,
  );

  // Sky + fog
  const { horizonColor } = await setupSky(scene);
  const voxelMats = await createVoxelMaterials(horizonColor);

  // Generate canyon world
  const genStart = performance.now();
  const generated = generateWorld(seed);
  const genMs = Math.round(performance.now() - genStart);

  const chunkManager = new ChunkManager(
    generated.world,
    voxelMats.opaque,
    voxelMats.water,
    2,
  );
  scene.add(chunkManager.group);
  chunkManager.enqueueDirty();

  // 6 platform placeholders + North side list
  const platformGroup = createPlatformPlaceholders(generated.platforms);
  scene.add(platformGroup);
  const northPlatforms = generated.platforms
    .filter((p) => p.side === 0)
    .sort((a, b) => a.index - b.index);
  const spawnPlatform = northPlatforms[1] ?? generated.platforms[0];

  // Wind RNG & state
  const windNoise = createSeededNoise(`${seed}:wind`);
  const rollWind = (): Vec3 => {
    const speed = windNoise.rng() * 3.8;
    const angle = windNoise.rng() * Math.PI * 2;
    return { x: Math.cos(angle) * speed, y: 0, z: Math.sin(angle) * speed };
  };
  let currentWind = rollWind();

  const vrDebugPanel = new VrDebugPanel();
  const windFlag = new WindFlag();
  windFlag.setPlatform(spawnPlatform);
  windFlag.setWind(currentWind);
  scene.add(windFlag.group);

  const explosionFX = new ExplosionFX();
  scene.add(explosionFX.group);

  let playerRig: PlayerRig;
  let bowSystem: BowSystem;
  let projectiles: ProjectileManager;
  let vrMenu: VrMenuPanel;

  const selectPlatform = (idx: number) => {
    const target = northPlatforms[idx];
    if (!target) return;
    soundFX.playTeleport();
    playerRig.teleportToPlatform(target);
    windFlag.setPlatform(target);
    vrMenu.setState({ activePlatformIdx: idx });
  };

  const applyNewWind = () => {
    currentWind = rollWind();
    projectiles.setWind(currentWind);
    windFlag.setWind(currentWind);
    vrMenu.setState({ wind: currentWind });
  };

  vrMenu = new VrMenuPanel({
    onSelectPlatform: (idx) => {
      soundFX.playClick();
      selectPlatform(idx);
    },
    onTogglePracticeArc: () => {
      soundFX.playClick();
      return bowSystem.togglePracticeArc();
    },
    onToggleFps: () => {
      soundFX.playClick();
      vrDebugPanel.toggle();
      return vrDebugPanel.visible;
    },
    onNewWind: () => {
      soundFX.playClick();
      applyNewWind();
    },
  });
  vrMenu.setState({
    activePlatformIdx: spawnPlatform.index,
    practiceArcOn: false,
    fpsOn: false,
    wind: currentWind,
  });
  scene.add(vrMenu.laserLine);

  playerRig = new PlayerRig({
    renderer,
    camera,
    spawnPlatform,
    debugPanel: vrDebugPanel,
    crosshairEl,
    onToggleMenu: () => {
      soundFX.playClick();
      vrMenu.setState({ fpsOn: vrDebugPanel.visible, wind: currentWind });
      vrMenu.toggle();
    },
    onSessionStart: () => {
      soundFX.unlock();
      vrMenu.setState({
        activePlatformIdx: playerRig.activePlatform.index,
        practiceArcOn: bowSystem.practiceArcEnabled,
        fpsOn: vrDebugPanel.visible,
        wind: currentWind,
      });
      vrMenu.setVisible(true);
    },
    onSessionEnd: () => {
      vrMenu.setVisible(false);
    },
  });
  playerRig.group.add(vrMenu.mesh);
  scene.add(playerRig.group);

  const tmpPlayerPos = new THREE.Vector3();
  projectiles = new ProjectileManager({
    world: generated.world,
    chunkManager,
    explosionFX,
    soundFX,
    getPlayerPos: () => playerRig.camera.getWorldPosition(tmpPlayerPos),
    onExplosion: (_impact, dist) => {
      if (playerRig.isInVr) {
        const rumble = Math.max(0.15, Math.min(0.85, 1 - dist / 180));
        playerRig.pulseHaptics('left', rumble, 180);
        playerRig.pulseHaptics('right', rumble, 180);
      }
    },
  });
  projectiles.setWind(currentWind);
  scene.add(projectiles.group);

  bowSystem = new BowSystem({
    playerRig,
    projectiles,
    soundFX,
    isMenuPointed: () => vrMenu.isPointed,
  });
  scene.add(bowSystem.group);

  const params = new URLSearchParams(window.location.search);
  if (params.get('view') === 'overview') {
    const centreZ = generated.canyonCenterZ(128);
    const camWorld = new THREE.Vector3(128, 75, centreZ - 70);
    const lookWorld = new THREE.Vector3(128, 25, centreZ + 10);
    playerRig.group.updateMatrixWorld(true);
    camera.position.copy(playerRig.group.worldToLocal(camWorld.clone()));
    camera.lookAt(lookWorld);
  }

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  let debugVisible = params.get('debug') === '1';
  if (debugVisible) {
    debugEl.style.display = 'block';
  }
  window.addEventListener('keydown', (ev) => {
    if (ev.code === 'F3') {
      ev.preventDefault();
      debugVisible = !debugVisible;
      debugEl.style.display = debugVisible ? 'block' : 'none';
    } else if (ev.code === 'Digit1') {
      selectPlatform(0);
    } else if (ev.code === 'Digit2') {
      selectPlatform(1);
    } else if (ev.code === 'Digit3') {
      selectPlatform(2);
    } else if (ev.code === 'KeyP') {
      const on = bowSystem.togglePracticeArc();
      vrMenu.setState({ practiceArcOn: on });
    } else if (ev.code === 'KeyR') {
      applyNewWind();
    }
  });

  let lastTime = performance.now();
  let fpsAccum = 0;
  let fpsFrames = 0;
  let currentFps = 0;
  let autoShotFired = false;
  const wantAutoShot = params.get('autoshot') === '1';

  const stats: DebugStats = {
    fps: 0,
    calls: 0,
    triangles: 0,
    chunks: 0,
    seed,
    meshingDone: false,
  };
  window.__stats = stats;

  renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.1, (now - lastTime) / 1000);
    lastTime = now;

    fpsAccum += dt;
    fpsFrames++;
    if (fpsAccum >= 0.5) {
      currentFps = Math.round(fpsFrames / fpsAccum);
      fpsAccum = 0;
      fpsFrames = 0;
    }

    voxelMats.water.uniforms.uTime.value = now * 0.001;
    playerRig.update(dt);

    if (playerRig.isInVr) {
      vrMenu.updatePointer(
        playerRig.getRightController(),
        playerRig.isTriggerJustPressed('right'),
      );
    }

    bowSystem.update(dt);
    projectiles.update(dt);
    explosionFX.update(dt);
    windFlag.update(now * 0.001);

    if (wantAutoShot && !autoShotFired && chunkManager.isInitialMeshDone) {
      autoShotFired = true;
      projectiles.fire(
        { x: spawnPlatform.x + 0.5, y: spawnPlatform.eyeY, z: spawnPlatform.z + 2.5 },
        { x: 0, y: 17, z: 33 },
      );
    }

    renderer.render(scene, camera);

    const calls = renderer.info.render.calls;
    const triangles = renderer.info.render.triangles;
    const chunks = chunkManager.activeChunkCount;
    const meshingDone = chunkManager.isInitialMeshDone;

    stats.fps = currentFps;
    stats.calls = calls;
    stats.triangles = triangles;
    stats.chunks = chunks;
    stats.meshingDone = meshingDone;

    if (debugVisible) {
      const windSpeed = Math.hypot(currentWind.x, currentWind.z).toFixed(1);
      debugEl.textContent =
        `FPS: ${currentFps}\n` +
        `Draw calls: ${calls}\n` +
        `Triangles: ${triangles.toLocaleString()}\n` +
        `Chunks: ${chunks}/192 (${meshingDone ? 'ready' : 'meshing'})\n` +
        `Seed: ${seed} (gen ${genMs} ms) | Wind: ${windSpeed} m/s`;
    }

    vrDebugPanel.update(now, [
      `FPS: ${currentFps}`,
      `Calls: ${calls}`,
      `Tris: ${triangles.toLocaleString()}`,
      `Chunks: ${chunks}/192`,
      `Seed: ${seed}`,
    ]);
  });
}

init().catch((err) => {
  console.error('[BombersCanyon] Init failed:', err);
  const statusEl = document.getElementById('status');
  if (statusEl) statusEl.textContent = `Error: ${String(err)}`;
});
