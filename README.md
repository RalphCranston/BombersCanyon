# Bombers' Canyon

A turn-based multiplayer VR artillery game for Meta Quest 3S (WebXR + Three.js).

## Playing on Meta Quest 3S (No Developer Account Required)

Like `RoboWarMR`, Bombers' Canyon builds a static PWA bundle into `docs/` that you can host on **GitHub Pages** with trusted HTTPS:

1. Build the GitHub Pages output:
   ```bash
   npm run build:pages
   ```
2. Commit and push the repository to GitHub (for example via **GitHub Desktop → Publish repository**).
3. On GitHub, open **Settings → Pages**, set **Source** to **Deploy from a branch**, pick branch `main` and folder `/docs`, then save.
4. On your Quest 3S, open **Meta Quest Browser** and visit:
   `https://<your-github-username>.github.io/<repo-name>/?seed=42`
5. Tap **Enter VR** (and optionally add it to your Quest library/home via the browser's Install/PWA option). No Meta developer account, USB cable, or certificate warning is needed.

### In-VR Controls (M0/M1)
- **Left thumbstick click:** Toggle the floating FPS / draw-call debug panel.

---

## Local Development

```bash
npm install
npm run assets
npm run dev
```

Open `https://localhost:5173` on desktop (WASD/QE + click for pointer-lock fly camera, `F3` for debug stats).
For local desktop or automation testing over plain HTTP, run `npm run dev:http` and open `http://localhost:5174`.

### Optional Local Quest Testing (LAN / USB)
- **Wi-Fi (LAN):** Open `https://10.0.0.20:5173/?seed=42` in Meta Quest Browser (replace with your Mac's LAN IP if changed) and accept the self-signed certificate warning (**Advanced → Proceed**).
- **USB (`adb reverse`):** With Developer Mode enabled, run `adb reverse tcp:5173 tcp:5173` and open `https://localhost:5173/?seed=42`.

## Scripts
- `npm run dev` — Starts Vite HTTPS dev server (`:5173`) and Node WebSocket server (`:8787`, proxied at `/ws`).
- `npm run build` — Builds `shared`, `client`, and `server`.
- `npm run build:pages` — Builds the static PWA bundle into `docs/` for GitHub Pages.
- `npm run start` — Serves the production `client/dist` and `/ws` over HTTPS (`:8443`).
- `npm test` — Runs unit tests in `shared/`.
- `npm run typecheck` — Runs `tsc -b` across all workspaces.
- `npm run assets` — Generates block textures and renders the Blender sky panorama.
