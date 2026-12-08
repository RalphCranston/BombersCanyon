import alea from 'alea';
import { createNoise2D, type NoiseFunction2D } from 'simplex-noise';

export interface SeededNoise {
  rng: () => number;
  noise2D: NoiseFunction2D;
}

export function createSeededNoise(seed: number | string): SeededNoise {
  const rng = alea(String(seed));
  const noise2D = createNoise2D(rng);
  return { rng, noise2D };
}

export function fbm2D(
  noise: NoiseFunction2D,
  x: number,
  y: number,
  octaves = 4,
  lacunarity = 2.0,
  gain = 0.5,
): number {
  let sum = 0;
  let amp = 1;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise(x * freq, y * freq);
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return sum / norm;
}

export function ridged2D(
  noise: NoiseFunction2D,
  x: number,
  y: number,
  octaves = 3,
  lacunarity = 2.0,
  gain = 0.5,
): number {
  let sum = 0;
  let amp = 1;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const v = 1 - Math.abs(noise(x * freq, y * freq));
    sum += amp * v * v;
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return sum / norm;
}

export function hash2i(x: number, z: number, seed: number): number {
  let h = (x * 374761393 + z * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}
