import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import alea from 'alea';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '../client/public/assets/blocks');
fs.mkdirSync(outDir, { recursive: true });

// Must match shared/src/blocks.ts TILE_NAMES order!
const TILE_NAMES = [
  'bedrock',
  'stone',
  'rock_orange',
  'rock_tan',
  'rock_red',
  'dirt',
  'grass_top',
  'grass_side',
  'sand',
  'gravel',
  'water',
  'log_oak_top',
  'log_oak_side',
  'leaves_oak',
  'log_spruce_top',
  'log_spruce_side',
  'leaves_spruce',
  'plank',
  'cobble',
  'roof_tile',
  'charred',
];

const SIZE = 16;

function clampByte(n) {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function makePng(name, pixelFn) {
  const png = new PNG({ width: SIZE, height: SIZE });
  const rng = alea(`tile:${name}`);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const [r, g, b, a = 255] = pixelFn(x, y, rng);
      const idx = (y * SIZE + x) * 4;
      png.data[idx] = clampByte(r);
      png.data[idx + 1] = clampByte(g);
      png.data[idx + 2] = clampByte(b);
      png.data[idx + 3] = clampByte(a);
    }
  }
  const buf = PNG.sync.write(png);
  fs.writeFileSync(path.join(outDir, `${name}.png`), buf);
}

function jitter(base, amount, rng) {
  const d = (rng() - 0.5) * 2 * amount;
  return [base[0] + d, base[1] + d, base[2] + d, 255];
}

function rockStrata(baseA, baseB, accent, x, y, rng) {
  // Horizontal streaks with subtle vertical noise
  const band = (y + Math.floor((x % 5 === 0 ? 1 : 0) + (rng() - 0.5) * 0.8)) % 4;
  const col = band === 0 ? baseB : band === 2 ? accent : baseA;
  const grain = (rng() - 0.5) * 18;
  const streak = Math.sin(y * 1.4 + x * 0.25) * 7;
  return [col[0] + grain + streak, col[1] + grain + streak * 0.8, col[2] + grain + streak * 0.6, 255];
}

const generators = {
  bedrock: (x, y, rng) => {
    const v = rng() < 0.2 ? 36 : rng() < 0.5 ? 54 : 74;
    const d = (rng() - 0.5) * 14;
    return [v + d, v + d, v + d, 255];
  },
  stone: (x, y, rng) => rockStrata([124, 121, 117], [112, 110, 108], [138, 134, 128], x, y, rng),
  rock_orange: (x, y, rng) => rockStrata([189, 118, 72], [171, 102, 60], [204, 136, 86], x, y, rng),
  rock_tan: (x, y, rng) => rockStrata([176, 146, 112], [160, 130, 98], [192, 164, 128], x, y, rng),
  rock_red: (x, y, rng) => rockStrata([162, 86, 62], [142, 72, 52], [178, 102, 74], x, y, rng),
  dirt: (x, y, rng) => {
    const speck = rng() < 0.14 ? -18 : rng() > 0.88 ? 14 : 0;
    return jitter([122, 84, 54], 12, rng).map((c, i) => (i < 3 ? c + speck : c));
  },
  grass_top: (x, y, rng) => {
    const r = rng();
    const base = r < 0.22 ? [82, 138, 52] : r > 0.82 ? [116, 174, 72] : [96, 156, 62];
    return jitter(base, 9, rng);
  },
  grass_side: (x, y, rng) => {
    const fringe = 3 + ((x * 7 + (x % 3)) % 3); // 3..5 px green overhang
    if (y < fringe) {
      const dark = y === fringe - 1 ? -14 : 0;
      const g = jitter([96, 156, 62], 10, rng);
      return [g[0] + dark, g[1] + dark, g[2] + dark, 255];
    }
    const speck = rng() < 0.12 ? -16 : 0;
    const d = jitter([122, 84, 54], 12, rng);
    return [d[0] + speck, d[1] + speck, d[2] + speck, 255];
  },
  sand: (x, y, rng) => jitter([214, 198, 150], 10, rng),
  gravel: (x, y, rng) => {
    const r = rng();
    const base = r < 0.25 ? [102, 99, 96] : r > 0.78 ? [154, 150, 144] : [128, 124, 118];
    return jitter(base, 8, rng);
  },
  water: (x, y, rng) => {
    const wave = Math.sin((x + y * 0.5) * 0.6) * 8;
    const foam = rng() > 0.93 ? 28 : 0;
    return [42 + wave + foam, 114 + wave + foam, 168 + wave + foam, 200];
  },
  log_oak_top: (x, y, rng) => {
    const dx = x - 7.5;
    const dy = y - 7.5;
    const dist = Math.hypot(dx, dy);
    if (dist > 6.5) return jitter([92, 66, 40], 8, rng);
    const ring = Math.floor(dist * 1.4) % 2 === 0;
    return jitter(ring ? [168, 134, 88] : [142, 108, 68], 8, rng);
  },
  log_oak_side: (x, y, rng) => {
    const furrow = (x % 4 === 0 || (x + 1) % 7 === 0) ? -16 : 0;
    const v = jitter([104, 74, 44], 10, rng);
    return [v[0] + furrow, v[1] + furrow * 0.8, v[2] + furrow * 0.6, 255];
  },
  leaves_oak: (x, y, rng) => {
    const hole = ((x * 5 + y * 3) % 11 === 0 && rng() < 0.55) || rng() < 0.14;
    if (hole) return [36, 72, 28, 0];
    const cluster = ((x >> 1) + (y >> 1)) % 2 === 0;
    return jitter(cluster ? [58, 116, 42] : [44, 92, 32], 12, rng);
  },
  log_spruce_top: (x, y, rng) => {
    const dist = Math.hypot(x - 7.5, y - 7.5);
    if (dist > 6.5) return jitter([66, 46, 30], 7, rng);
    const ring = Math.floor(dist * 1.5) % 2 === 0;
    return jitter(ring ? [146, 112, 76] : [118, 88, 58], 7, rng);
  },
  log_spruce_side: (x, y, rng) => {
    const furrow = x % 3 === 0 ? -14 : 0;
    const v = jitter([72, 50, 32], 9, rng);
    return [v[0] + furrow, v[1] + furrow, v[2] + furrow, 255];
  },
  leaves_spruce: (x, y, rng) => {
    const hole = rng() < 0.12;
    if (hole) return [24, 54, 34, 0];
    const dark = (x + y) % 3 === 0;
    return jitter(dark ? [34, 72, 46] : [46, 94, 58], 10, rng);
  },
  plank: (x, y, rng) => {
    const seamY = y % 4 === 0;
    const seamX = ((y >> 2) % 2 === 0 ? x === 0 : x === 8);
    if (seamY || seamX) return jitter([116, 82, 46], 6, rng);
    const grain = (rng() - 0.5) * 12;
    return [168 + grain, 126 + grain * 0.8, 76 + grain * 0.6, 255];
  },
  cobble: (x, y, rng) => {
    const mortar = (x % 5 === 0 && (y >> 2) % 2 === 0) || (y % 4 === 0) || ((x + 3) % 6 === 0 && (y >> 2) % 2 === 1);
    if (mortar) return jitter([82, 80, 78], 6, rng);
    const stoneTone = ((x >> 2) + (y >> 2) * 3) % 3;
    const base = stoneTone === 0 ? [126, 124, 120] : stoneTone === 1 ? [142, 138, 132] : [110, 108, 106];
    return jitter(base, 9, rng);
  },
  roof_tile: (x, y, rng) => {
    const row = y % 4 === 0;
    const col = ((y >> 2) % 2 === 0 ? x % 4 === 0 : (x + 2) % 4 === 0);
    if (row) return jitter([108, 48, 36], 6, rng);
    const shade = col ? -12 : 0;
    const base = jitter([154, 72, 52], 10, rng);
    return [base[0] + shade, base[1] + shade, base[2] + shade, 255];
  },
  charred: (x, y, rng) => {
    const ember = rng() > 0.94;
    if (ember) return [196, 86, 24, 255];
    return jitter([38, 34, 34], 10, rng);
  },
};

for (const name of TILE_NAMES) {
  makePng(name, generators[name]);
}

fs.writeFileSync(
  path.join(outDir, 'manifest.json'),
  JSON.stringify({ size: SIZE, tiles: TILE_NAMES }, null, 2),
);

console.log(`[gen-atlas] wrote ${TILE_NAMES.length} tiles (${SIZE}x${SIZE}) to ${outDir}`);
