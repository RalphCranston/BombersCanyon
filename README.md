# Bombers' Canyon

A turn-based multiplayer VR artillery game for Meta Quest 3S (WebXR + Three.js).

## Quick Start

```bash
npm install
npm run assets
npm run dev
```

Open `https://localhost:5173` on desktop (WASD/QE + click for pointer-lock fly camera, `F3` for debug stats).
For local desktop or automation testing over plain HTTP, run `npm run dev:http` and open `http://localhost:5174`.

## Testing on Meta Quest 3S

### Option A: USB (`adb reverse`)
1. Connect your Quest 3S via USB with Developer Mode enabled.
2. Run:
   ```bash
   adb reverse tcp:5173 tcp:5173
   ```
3. Open **Meta Quest Browser** on the headset and go to:
   `https://localhost:5173/?seed=42`
4. Accept the self-signed certificate warning (Advanced → Proceed), then click **Enter VR**.

### Option B: Home Network (Wi-Fi LAN)
1. Ensure your Mac and Quest 3S are on the same Wi-Fi network.
2. Open **Meta Quest Browser** on the headset and go to:
   `https://10.0.0.20:5173/?seed=42` (replace with your Mac's current LAN IP if changed).
3. Accept the self-signed certificate warning, then click **Enter VR**.

### In-VR Controls (M0/M1)
- **Left thumbstick click:** Toggle the floating FPS / draw-call debug panel.

## Scripts
- `npm run dev` — Starts Vite HTTPS dev server (`:5173`) and Node WebSocket server (`:8787`, proxied at `/ws`).
- `npm run build` — Builds `shared`, `client`, and `server`.
- `npm run start` — Serves the production `client/dist` and `/ws` over HTTPS (`:8443`).
- `npm test` — Runs unit tests in `shared/`.
- `npm run typecheck` — Runs `tsc -b` across all workspaces.
- `npm run assets` — Generates block textures and renders the Blender sky panorama.
