# Bombers' Canyon — Game Design Document

*Turn-based mortar game × Minecraft × Battleship, first-person VR on Meta Quest 3S.*

## Core Decisions (Locked)
- **Engine:** WebXR with Three.js + TypeScript, running in the Meta Quest Browser.
- **Art Pipeline:** Procedural pixel-art block textures + headless Blender 5.3 for sky panorama and later 3D props (GLB with baked vertex AO).
- **Multiplayer:** Home network (LAN) authoritative Node.js + WebSocket server to start.
- **Terrain:** Each side of the canyon is generated independently from its own sub-seed.
- **Wind:** Included per turn (horizontal acceleration 0–4 m/s²).
- **Opponent:** Computer AI opponent included; voice chat deferred to a later version; opponents rendered as generic avatar forms.
- **Weapons:** Bomb-arrows only for v1.

## Match Loop
1. **Lobby:** Create or join a LAN room (or play vs Computer).
2. **Map Generation:** Both clients and server generate the identical voxel canyon from a shared seed.
3. **Placement:** Each player places 5 bases on their own side using the tabletop 3D mini-map.
4. **Turns:** Active player selects West, Centre, or East platform, scouts (free view or binoculars), and fires one bomb-arrow.
5. **Explosion & Reveal:** Impact carves a voxel crater, updates the live mini-map, and reveals any damaged enemy base with its HP bar.
6. **Victory:** First player to destroy all 5 enemy bases wins; rematch generates a new seed.

## World & Scale
- **Voxel size:** 1 m cubes.
- **Dimensions:** `256` (East–West, X) × `192` (North–South, Z) × `64` (Height, Y).
- **Canyon:** Meandering east–west valley, ~90–130 m rim-to-rim, ~45 m deep, river at bottom (`y ≈ 9–10`).
- **Sides:** North plateau (low Z) = Player 0; South plateau (high Z) = Player 1.
- **Platforms:** 3 per side at `X = 48, 128, 208` on the canyon rim.

## Bases
- 5 per player (~5×5×6 voxel structures: cottage, watchtower, barn, windmill, bunker).
- 100 HP each. Hidden from opponent until damaged (> 0 damage).
- Placement rules: own side only, reasonably flat solid ground, min 15 m spacing, ledges below the rim allowed.

## Bow, Ballistics & Binoculars
- Physical two-handed VR bow: draw length (0.05–0.6 m) maps linearly to launch speed (up to 60 m/s).
- Fixed-timestep ballistics (`1/120 s`), gravity `9.81 m/s²`, per-turn wind `0–4 m/s²`.
- No trajectory preview by default (optional practice toggle).
- 60 s turn timer.
- Binoculars: 4× / 8× zoom with live rangefinder (`"8× ZOOM • 340 m"`).

## Quest 3S Performance Budget
- 72 Hz stable frame rate, fixed foveation level 1.
- < 150 draw calls, < 400k visible triangles.
- Baked vertex AO + sun/sky lighting; no real-time shadow maps.
- WebGL2 `DataArrayTexture` for block tiles; worker-threaded chunk meshing.

## Milestones
- **M0:** Repo scaffold, HTTPS/WSS dev & LAN pipeline, desktop fly cam + WebXR entry.
- **M1:** Procedural voxel canyon, Blender sky + fog, block textures, chunk mesher, 6 platform pads.
- **M2:** Bow & bomb-arrow ballistics, craters, debris, smoke, haptics, Web Audio.
- **M3:** Voxel bases, mini-map table, placement phase, reveal rules.
- **M4:** Full offline match loop, binoculars, wind, platforms teleport, AI opponent.
- **M5:** Authoritative LAN multiplayer server, room codes, generic avatars.
- **M6:** Fire, collapsing bases, falling unsupported voxels, menus, comfort options.
- **M7:** LAN release build and 2-headset playtest tuning.
