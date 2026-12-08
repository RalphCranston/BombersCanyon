import * as THREE from 'three';
import {
  BASE_SPECS,
  MatchState,
  WORLD_X,
  WORLD_Z,
  generateWorld,
  type VoxelPatch,
} from '@bombers/shared';
import { SoundFX } from './audio/SoundFX.js';
import { Binoculars } from './game/Binoculars.js';
import { BowSystem } from './game/BowSystem.js';
import { ExplosionFX } from './game/ExplosionFX.js';
import { ProjectileManager } from './game/ProjectileManager.js';
import { OpponentAvatar } from './render/OpponentAvatar.js';
import { createPlatformPlaceholders } from './render/Platforms.js';
import { setupSky } from './render/Sky.js';
import { createVoxelMaterials } from './render/VoxelMaterial.js';
import { WindFlag } from './render/WindFlag.js';
import { BaseHealthBars } from './ui/BaseHealthBars.js';
import { MiniMapTable } from './ui/MiniMapTable.js';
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
    statusEl.textContent = `Vs Computer • Seed ${seed}`;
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
    statusEl.textContent = `Vs Computer • Seed ${seed}`;
  });
  ws.addEventListener('error', () => {
    statusEl.textContent = `Vs Computer • Seed ${seed}`;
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

  const params = new URLSearchParams(window.location.search);
  let seed = parseSeed();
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

  // Generate canyon world & match state
  const genStart = performance.now();
  let generated = generateWorld(seed);
  let genMs = Math.round(performance.now() - genStart);

  let match = new MatchState(generated.world, generated, seed);

  let chunkManager = new ChunkManager(
    generated.world,
    voxelMats.opaque,
    voxelMats.water,
    2,
  );
  scene.add(chunkManager.group);
  chunkManager.enqueueDirty();

  let platformGroup = createPlatformPlaceholders(generated.platforms);
  scene.add(platformGroup);

  let northPlatforms = generated.platforms
    .filter((p) => p.side === 0)
    .sort((a, b) => a.index - b.index);
  let southPlatforms = generated.platforms
    .filter((p) => p.side === 1)
    .sort((a, b) => a.index - b.index);
  let spawnPlatform = northPlatforms[1] ?? generated.platforms[0];

  const vrDebugPanel = new VrDebugPanel();
  const windFlag = new WindFlag();
  windFlag.setPlatform(spawnPlatform);
  windFlag.setWind(match.wind);
  scene.add(windFlag.group);

  const opponentAvatar = new OpponentAvatar();
  opponentAvatar.setPlatform(southPlatforms[1] ?? generated.platforms[0]);
  scene.add(opponentAvatar.group);

  const explosionFX = new ExplosionFX();
  scene.add(explosionFX.group);

  const miniMap = new MiniMapTable();
  miniMap.rebuildRegion(
    generated.world,
    0,
    WORLD_X - 1,
    0,
    WORLD_Z - 1,
    match.getHiddenEnemyVoxelSet(),
  );

  const baseHealthBars = new BaseHealthBars();
  scene.add(baseHealthBars.group);

  const binoculars = new Binoculars();

  let playerRig: PlayerRig;
  let bowSystem: BowSystem;
  let projectiles: ProjectileManager;
  let vrMenu: VrMenuPanel;
  let placementRotation: 0 | 1 | 2 | 3 = 0;
  let aiThinkTimer = 0;
  let pendingAiShot: ReturnType<MatchState['planAiShot']> | null = null;

  const syncUiAndMap = () => {
    projectiles.setWind(match.wind);
    windFlag.setWind(match.wind);
    miniMap.updateEntities(match.allBases, match.shots, playerRig.activePlatform);
    baseHealthBars.sync(match.allBases, camera);
    vrMenu.setState({
      phase: match.phase,
      placedCount: match.playerBases.length,
      nextBaseKind: match.getNextBaseKind(),
      playerRemaining: match.playerRemaining,
      aiRemaining: match.aiRemaining,
      turnTimer: match.turnTimer,
      winner: match.winner,
      activePlatformIdx: playerRig.activePlatform.index,
      binocularsOn: binoculars.isActive,
      practiceArcOn: bowSystem.practiceArcEnabled,
      fpsOn: vrDebugPanel.visible,
      wind: match.wind,
    });
    if (match.phase === 'PLACEMENT') {
      const nextKind = match.getNextBaseKind();
      const label = nextKind ? `${BASE_SPECS[nextKind].label} (${BASE_SPECS[nextKind].width}×${BASE_SPECS[nextKind].depth})` : '';
      statusEl.textContent = `Place ${label} (${match.playerBases.length}/5) or press G`;
    } else if (match.phase === 'PLAYER_TURN') {
      statusEl.textContent = `Your Turn (${Math.ceil(match.turnTimer)}s) • You ${match.playerRemaining}/5 • Enemy ${match.aiRemaining}/5`;
    } else if (match.phase === 'RESOLVING') {
      statusEl.textContent = 'Shot in flight...';
    } else if (match.phase === 'AI_TURN') {
      statusEl.textContent = `Opponent's Turn • You ${match.playerRemaining}/5 • Enemy ${match.aiRemaining}/5`;
    } else {
      statusEl.textContent =
        match.winner === 0
          ? `VICTORY! All enemy bases destroyed! (Press N for New Match)`
          : `DEFEAT! Your bases were destroyed. (Press N for New Match)`;
    }
  };

  const applyPatches = (patches: VoxelPatch[], minX?: number, maxX?: number, minZ?: number, maxZ?: number) => {
    if (patches.length > 0) {
      chunkManager.patchWorkers(patches);
      chunkManager.enqueueDirty();
    }
    miniMap.rebuildRegion(
      generated.world,
      minX,
      maxX,
      minZ,
      maxZ,
      match.getHiddenEnemyVoxelSet(),
    );
  };

  const handleAutoPlace = () => {
    const patches = match.autoPlaceRemainingPlayerBases();
    applyPatches(patches);
    syncUiAndMap();
  };

  const selectPlatform = (idx: number) => {
    const target = northPlatforms[idx];
    if (!target) return;
    soundFX.playTeleport();
    playerRig.teleportToPlatform(target);
    windFlag.setPlatform(target);
    syncUiAndMap();
  };

  const startNewMatch = () => {
    seed = Math.floor(Math.random() * 1_000_000);
    const t0 = performance.now();
    generated = generateWorld(seed);
    genMs = Math.round(performance.now() - t0);
    match = new MatchState(generated.world, generated, seed);

    scene.remove(chunkManager.group);
    chunkManager.dispose();
    chunkManager = new ChunkManager(
      generated.world,
      voxelMats.opaque,
      voxelMats.water,
      2,
    );
    scene.add(chunkManager.group);
    chunkManager.enqueueDirty();

    scene.remove(platformGroup);
    platformGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });
    platformGroup = createPlatformPlaceholders(generated.platforms);
    scene.add(platformGroup);

    northPlatforms = generated.platforms
      .filter((p) => p.side === 0)
      .sort((a, b) => a.index - b.index);
    southPlatforms = generated.platforms
      .filter((p) => p.side === 1)
      .sort((a, b) => a.index - b.index);
    spawnPlatform = northPlatforms[1] ?? generated.platforms[0];

    baseHealthBars.clear();
    projectiles.reset(generated.world, chunkManager);
    pendingAiShot = null;
    aiThinkTimer = 0;
    placementRotation = 0;
    binoculars.setActive(false);

    playerRig.snapToPlatform(spawnPlatform);
    windFlag.setPlatform(spawnPlatform);
    opponentAvatar.setPlatform(southPlatforms[1] ?? generated.platforms[0]);
    miniMap.rebuildRegion(
      generated.world,
      0,
      WORLD_X - 1,
      0,
      WORLD_Z - 1,
      match.getHiddenEnemyVoxelSet(),
    );
    syncUiAndMap();

    try {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set('seed', String(seed));
      nextUrl.searchParams.delete('autoshot');
      nextUrl.searchParams.delete('overshoot');
      nextUrl.searchParams.delete('bino');
      window.history.replaceState(null, '', nextUrl.toString());
    } catch {
      // Ignore history error in restricted contexts
    }
  };

  vrMenu = new VrMenuPanel({
    onSelectPlatform: (idx) => {
      soundFX.playClick();
      selectPlatform(idx);
    },
    onAutoPlace: () => {
      soundFX.playClick();
      handleAutoPlace();
    },
    onToggleBinoculars: () => {
      soundFX.playClick();
      const on = binoculars.toggle();
      syncUiAndMap();
      return on;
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
    onResetMap: () => {
      soundFX.playClick();
      miniMap.resetPose();
    },
    onNewMatch: () => {
      soundFX.playClick();
      startNewMatch();
    },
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
      vrMenu.toggle();
      syncUiAndMap();
    },
    onToggleBinoculars: () => {
      soundFX.playClick();
      binoculars.toggle();
      syncUiAndMap();
    },
    onToggleBinoZoom: () => {
      if (binoculars.isActive) {
        soundFX.playClick();
        binoculars.toggleZoom();
      }
    },
    onRotatePlacement: () => {
      if (match.canPlayerPlace()) {
        soundFX.playClick();
        placementRotation = ((placementRotation + 1) % 4) as 0 | 1 | 2 | 3;
      }
    },
    onSessionStart: () => {
      soundFX.unlock();
      vrMenu.setVisible(true);
      syncUiAndMap();
    },
    onSessionEnd: () => {
      vrMenu.setVisible(false);
    },
  });
  playerRig.group.add(vrMenu.mesh);
  playerRig.group.add(miniMap.group);
  camera.add(binoculars.group);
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
    onShotResolved: (ev) => {
      const res = match.resolveImpact(ev.hit, ev.impact, ev.shooterSide);
      if (res.revealedPatches.length > 0) {
        chunkManager.patchWorkers(res.revealedPatches);
        chunkManager.enqueueDirty();
      }
      if (res.winner !== null) {
        // Reveal all unrevealed bases on the mini-map & HP board on game over
        for (const b of match.aiBases) {
          b.revealed = true;
        }
        miniMap.rebuildRegion(
          generated.world,
          0,
          WORLD_X - 1,
          0,
          WORLD_Z - 1,
          match.getHiddenEnemyVoxelSet(),
        );
      } else {
        miniMap.rebuildRegion(
          generated.world,
          ev.impact.x - 11,
          ev.impact.x + 11,
          ev.impact.z - 11,
          ev.impact.z + 11,
          match.getHiddenEnemyVoxelSet(),
        );
      }
      syncUiAndMap();
    },
  });
  scene.add(projectiles.group);

  bowSystem = new BowSystem({
    playerRig,
    projectiles,
    soundFX,
    isMenuPointed: () => vrMenu.isPointed,
    onFire: (origin, velocity) => {
      if (match.beginShot(0)) {
        projectiles.fire(origin, velocity, 0);
        syncUiAndMap();
      }
    },
  });
  scene.add(bowSystem.group);

  btnCpu.addEventListener('click', () => {
    soundFX.unlock();
    renderer.domElement.requestPointerLock();
    syncUiAndMap();
  });

  // Desktop placement click on mini-map
  const tmpRayOrigin = new THREE.Vector3();
  const tmpRayDir = new THREE.Vector3();
  const tmpCtrlQuat = new THREE.Quaternion();
  let lastDesktopPlacementHover = { hit: false, worldX: 0, worldZ: 0, valid: false };

  window.addEventListener('mousedown', (ev) => {
    if (ev.button !== 0 || playerRig.isInVr || !playerRig.isPointerLocked) return;
    if (match.canPlayerPlace() && lastDesktopPlacementHover.hit && lastDesktopPlacementHover.valid) {
      soundFX.unlock();
      const placed = match.placePlayerBase(
        lastDesktopPlacementHover.worldX,
        lastDesktopPlacementHover.worldZ,
        placementRotation,
      );
      if (placed.ok) {
        soundFX.playClick();
        applyPatches(
          placed.patches,
          lastDesktopPlacementHover.worldX - 6,
          lastDesktopPlacementHover.worldX + 6,
          lastDesktopPlacementHover.worldZ - 6,
          lastDesktopPlacementHover.worldZ + 6,
        );
        syncUiAndMap();
      }
    }
  });

  // URL test helpers
  if (params.get('bino') === '1') {
    handleAutoPlace();
    binoculars.setActive(true);
  }
  const wantAutoShot = params.get('autoshot') === '1';
  const wantOvershoot = params.get('overshoot') === '1';
  if (wantAutoShot || wantOvershoot) {
    handleAutoPlace();
  }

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
    } else if (ev.code === 'KeyG' && match.canPlayerPlace()) {
      soundFX.unlock();
      handleAutoPlace();
    } else if (ev.code === 'KeyB') {
      binoculars.toggle();
      syncUiAndMap();
    } else if (ev.code === 'KeyZ' && binoculars.isActive) {
      binoculars.toggleZoom();
    } else if (ev.code === 'KeyR' && match.canPlayerPlace()) {
      placementRotation = ((placementRotation + 1) % 4) as 0 | 1 | 2 | 3;
    } else if (ev.code === 'KeyM') {
      miniMap.resetPose();
    } else if (ev.code === 'BracketRight') {
      miniMap.adjustScale(1.15);
    } else if (ev.code === 'BracketLeft') {
      miniMap.adjustScale(0.87);
    } else if (ev.code === 'KeyN') {
      startNewMatch();
    }
  });

  syncUiAndMap();

  let lastTime = performance.now();
  let fpsAccum = 0;
  let fpsFrames = 0;
  let currentFps = 0;
  let testShotFired = false;
  let lastHudSec = -1;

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

    // Match timer & phase updates
    const prevPhase = match.phase;
    const tickRes = match.tick(dt);
    if (tickRes.phaseChanged && match.phase === 'AI_TURN') {
      pendingAiShot = match.planAiShot();
      aiThinkTimer = 1.4;
      const aiPlat = southPlatforms[pendingAiShot.platformIndex];
      if (aiPlat) opponentAvatar.setPlatform(aiPlat);
      syncUiAndMap();
    } else if (tickRes.phaseChanged || prevPhase !== match.phase) {
      syncUiAndMap();
    } else if (match.phase === 'PLAYER_TURN') {
      const sec = Math.ceil(match.turnTimer);
      if (sec !== lastHudSec) {
        lastHudSec = sec;
        vrMenu.setState({ turnTimer: match.turnTimer });
        statusEl.textContent = `Your Turn (${sec}s) • You ${match.playerRemaining}/5 • Enemy ${match.aiRemaining}/5`;
      }
    }

    // Execute AI turn shot
    if (match.phase === 'AI_TURN') {
      if (!pendingAiShot) {
        pendingAiShot = match.planAiShot();
        aiThinkTimer = 1.4;
        const aiPlat = southPlatforms[pendingAiShot.platformIndex];
        if (aiPlat) opponentAvatar.setPlatform(aiPlat);
        syncUiAndMap();
      }
      aiThinkTimer -= dt;
      if (aiThinkTimer <= 0 && pendingAiShot) {
        const shot = pendingAiShot;
        pendingAiShot = null;
        if (match.beginShot(1)) {
          soundFX.playTwang(0.8);
          projectiles.fire(shot.origin, shot.velocity, 1);
          syncUiAndMap();
        }
      }
    }

    // VR Grip Grab/Move/Scale + Menu + Placement raycasting
    let menuOrMapPointed = vrMenu.isPointed;
    const isGrabbingMap = playerRig.isInVr
      ? miniMap.updateGrab(
          playerRig.group,
          playerRig.getLeftController(),
          playerRig.getRightController(),
          playerRig.isGripPressed('left'),
          playerRig.isGripPressed('right'),
        )
      : false;
    const nextKind = match.getNextBaseKind() ?? 'cottage';

    if (playerRig.isInVr) {
      vrMenu.updatePointer(
        playerRig.getRightController(),
        playerRig.isTriggerJustPressed('right'),
      );
      const rc = playerRig.getRightController();
      if (match.canPlayerPlace() && rc && !vrMenu.isPointed && !isGrabbingMap) {
        rc.getWorldPosition(tmpRayOrigin);
        rc.getWorldQuaternion(tmpCtrlQuat);
        tmpRayDir.set(0, 0, -1).applyQuaternion(tmpCtrlQuat).normalize();
        const hover = miniMap.updatePlacementRay(
          tmpRayOrigin,
          tmpRayDir,
          generated.world,
          generated,
          match.playerBases,
          true,
          nextKind,
          placementRotation,
        );
        if (hover.hit) menuOrMapPointed = true;
        if (hover.hit && hover.valid && playerRig.isTriggerJustPressed('right')) {
          const placed = match.placePlayerBase(hover.worldX, hover.worldZ, placementRotation);
          if (placed.ok) {
            soundFX.playClick();
            playerRig.pulseHaptics('right', 0.4, 40);
            applyPatches(
              placed.patches,
              hover.worldX - 6,
              hover.worldX + 6,
              hover.worldZ - 6,
              hover.worldZ + 6,
            );
            syncUiAndMap();
          }
        }
      } else {
        miniMap.updatePlacementRay(
          tmpRayOrigin,
          tmpRayDir,
          generated.world,
          generated,
          match.playerBases,
          false,
        );
      }
    } else if (match.canPlayerPlace() && playerRig.isPointerLocked) {
      camera.getWorldPosition(tmpRayOrigin);
      camera.getWorldDirection(tmpRayDir);
      lastDesktopPlacementHover = miniMap.updatePlacementRay(
        tmpRayOrigin,
        tmpRayDir,
        generated.world,
        generated,
        match.playerBases,
        true,
        nextKind,
        placementRotation,
      );
    } else {
      lastDesktopPlacementHover.hit = false;
      miniMap.updatePlacementRay(
        tmpRayOrigin,
        tmpRayDir,
        generated.world,
        generated,
        match.playerBases,
        false,
      );
    }

    bowSystem.setEnabled(
      match.canPlayerShoot() && !binoculars.isActive && !menuOrMapPointed && !isGrabbingMap,
    );
    bowSystem.update(dt);
    projectiles.update(dt);
    explosionFX.update(dt);
    windFlag.update(now * 0.001);
    baseHealthBars.sync(match.allBases, camera);

    // Automated browser verification shot helpers
    if ((wantAutoShot || wantOvershoot) && !testShotFired && chunkManager.isInitialMeshDone) {
      testShotFired = true;
      if (match.beginShot(0)) {
        if (wantOvershoot) {
          projectiles.fire(
            { x: spawnPlatform.x + 0.5, y: spawnPlatform.eyeY, z: spawnPlatform.z + 2.5 },
            { x: 0, y: 20, z: 58 },
            0,
          );
        } else {
          projectiles.fire(
            { x: spawnPlatform.x + 0.5, y: spawnPlatform.eyeY, z: spawnPlatform.z + 2.5 },
            { x: 0, y: 17, z: 33 },
            0,
          );
        }
        syncUiAndMap();
      }
    }

    // Binoculars secondary RT render (strictly before main render)
    binoculars.renderView(renderer, scene, camera, generated.world, [
      bowSystem.group,
      vrMenu.mesh,
      vrMenu.laserLine,
      miniMap.group,
      vrDebugPanel.mesh,
    ]);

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
      const windSpeed = Math.hypot(match.wind.x, match.wind.z).toFixed(1);
      debugEl.textContent =
        `FPS: ${currentFps}\n` +
        `Draw calls: ${calls}\n` +
        `Triangles: ${triangles.toLocaleString()}\n` +
        `Chunks: ${chunks}/192 (${meshingDone ? 'ready' : 'meshing'})\n` +
        `Phase: ${match.phase} | Bases: ${match.playerRemaining}/${match.aiRemaining}\n` +
        `Seed: ${seed} (gen ${genMs} ms) | Wind: ${windSpeed} m/s`;
    }

    vrDebugPanel.update(now, [
      `FPS: ${currentFps}`,
      `Calls: ${calls}`,
      `Tris: ${triangles.toLocaleString()}`,
      `Phase: ${match.phase}`,
      `Seed: ${seed}`,
    ]);
  });
}

init().catch((err) => {
  console.error('[BombersCanyon] Init failed:', err);
  const statusEl = document.getElementById('status');
  if (statusEl) statusEl.textContent = `Error: ${String(err)}`;
});
