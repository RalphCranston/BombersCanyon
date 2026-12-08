import * as THREE from 'three';
import { generateWorld } from '@bombers/shared';
import { ChunkManager } from './voxel/ChunkManager.js';
import { createVoxelMaterials } from './render/VoxelMaterial.js';
import { setupSky } from './render/Sky.js';
import { createPlatformPlaceholders } from './render/Platforms.js';
import { VrDebugPanel } from './ui/VrDebugPanel.js';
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
    statusEl.textContent = `Solo preview • Seed ${seed}`;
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
      .catch(() => {
        // Keep VR button disabled on unsupported browsers
      });
  }

  btnVr.addEventListener('click', async () => {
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
    statusEl.textContent = `Solo Canyon Explore (CPU opponent arrives in M4) • Seed ${seed}`;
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

  // 6 platform placeholders
  const platformGroup = createPlatformPlaceholders(generated.platforms);
  scene.add(platformGroup);

  // Spawn at North Centre platform (side=0, index=1)
  const spawnPlatform =
    generated.platforms.find((p) => p.side === 0 && p.index === 1) ?? generated.platforms[0];
  const vrDebugPanel = new VrDebugPanel();
  const playerRig = new PlayerRig(renderer, camera, spawnPlatform, vrDebugPanel, crosshairEl);
  scene.add(playerRig.group);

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
    }
  });

  let lastTime = performance.now();
  let fpsAccum = 0;
  let fpsFrames = 0;
  let currentFps = 0;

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
      debugEl.textContent =
        `FPS: ${currentFps}\n` +
        `Draw calls: ${calls}\n` +
        `Triangles: ${triangles.toLocaleString()}\n` +
        `Chunks: ${chunks}/192 (${meshingDone ? 'ready' : 'meshing'})\n` +
        `Seed: ${seed} (gen ${genMs} ms)`;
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
