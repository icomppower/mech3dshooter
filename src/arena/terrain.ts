// Height function for the desert arena. One source of truth shared by the
// visual mesh, the Rapier heightfield and the ground-detail scatter.

export const PLAY_SIZE = 400;
export const PLAY_HALF = PLAY_SIZE / 2;
/** Radius of the flat concrete apron at the arena centre (boss floor). */
export const APRON_RADIUS = 52;

/** Cell size shared by the visual terrain mesh and the physics heightfield. */
export const GRID = 5;

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(ix: number, iz: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise in [0,1]. */
export function valueNoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function fbm(x: number, z: number, octaves = 3): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise(x, z) * amp;
    norm += amp;
    x = x * 2.03 + 17.1;
    z = z * 2.03 - 9.4;
    amp *= 0.5;
  }
  return sum / norm;
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export function terrainHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  // low rolling dunes inside the play area
  let d =
    2.2 * Math.sin(x * 0.021 + 1.3 * Math.sin(z * 0.013)) +
    1.4 * Math.sin(z * 0.034 + x * 0.011 + 2.0) +
    (fbm(x * 0.045, z * 0.045) - 0.5) * 2.6;
  // flat apron in the middle, dunes fade in around it
  const k = smoothstep(APRON_RADIUS, APRON_RADIUS + 60, r);
  // beyond the play area the dunes swell into the ridges that form the horizon
  const e = smoothstep(PLAY_HALF + 10, 620, r);
  d *= (0.08 + 0.92 * k) * (1 + 3.5 * e);
  const ridge = 0.55 + 0.45 * Math.sin(x * 0.006 + 0.7) * Math.cos(z * 0.0052 - 0.4);
  return d + e * e * 58 * ridge;
}

/**
 * Height of the faceted surface that is actually drawn and collided with
 * (the height function sampled on the GRID lattice). Use this to sit things
 * on the ground; `terrainHeight` can differ by ~0.2 u on dune crests.
 */
export function gridHeight(x: number, z: number): number {
  const gx = Math.floor(x / GRID);
  const gz = Math.floor(z / GRID);
  const fx = x / GRID - gx;
  const fz = z / GRID - gz;
  const h00 = terrainHeight(gx * GRID, gz * GRID);
  const h10 = terrainHeight((gx + 1) * GRID, gz * GRID);
  const h01 = terrainHeight(gx * GRID, (gz + 1) * GRID);
  const h11 = terrainHeight((gx + 1) * GRID, (gz + 1) * GRID);
  return h00 * (1 - fx) * (1 - fz) + h10 * fx * (1 - fz) + h01 * (1 - fx) * fz + h11 * fx * fz;
}
