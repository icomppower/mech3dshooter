// Procedurally baked textures: no binary assets, everything is generated at boot.
import * as THREE from 'three/webgpu';

function periodicHash(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let h = Math.imul(x + seed * 131, 374761393) ^ Math.imul(y + seed * 17, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function periodicNoise(x: number, y: number, period: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = periodicHash(ix, iy, period, seed);
  const b = periodicHash(ix + 1, iy, period, seed);
  const c = periodicHash(ix, iy + 1, period, seed);
  const d = periodicHash(ix + 1, iy + 1, period, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function periodicFbm(u: number, v: number, basePeriod: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let period = basePeriod;
  for (let i = 0; i < octaves; i++) {
    sum += periodicNoise(u * period, v * period, period, seed + i) * amp;
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return sum / norm;
}

let noiseTex: THREE.DataTexture | null = null;

/**
 * Tileable 256² noise atlas.
 * R: soft low-frequency fbm · G: fine grain · B: wind ripples · A: cloud fbm
 */
export function getNoiseTexture(): THREE.DataTexture {
  if (noiseTex) return noiseTex;
  const N = 256;
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const u = x / N;
      const v = y / N;
      const low = periodicFbm(u, v, 4, 4, 1);
      const grain = periodicFbm(u, v, 32, 3, 7);
      const warp = periodicFbm(u, v, 4, 3, 13);
      const ripple = 0.5 + 0.5 * Math.sin(Math.PI * 2 * (u * 14 + warp * 2.4 + v * 2));
      const cloud = periodicFbm(u, v, 3, 5, 23);
      const i = (y * N + x) * 4;
      data[i] = Math.round(low * 255);
      data[i + 1] = Math.round(grain * 255);
      data[i + 2] = Math.round((ripple * 0.75 + grain * 0.25) * 255);
      data[i + 3] = Math.round(cloud * 255);
    }
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  noiseTex = tex;
  return tex;
}

export const LUT_SIZE = 32;
let lutTex: THREE.Data3DTexture | null = null;

/**
 * Dusk colour-grade lookup table (display space in, display space out):
 * teal shadows, warm highlights, a gentle contrast curve.
 */
export function getGradeLut(): THREE.Data3DTexture {
  if (lutTex) return lutTex;
  const S = LUT_SIZE;
  const data = new Uint8Array(S * S * S * 4);
  const teal = [0.0, 0.055, 0.075];
  const warm = [0.07, 0.025, -0.05];
  let i = 0;
  for (let b = 0; b < S; b++) {
    for (let g = 0; g < S; g++) {
      for (let r = 0; r < S; r++) {
        const c = [r / (S - 1), g / (S - 1), b / (S - 1)];
        const luma = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
        const shadow = (1 - luma) * (1 - luma);
        const high = luma * luma;
        for (let k = 0; k < 3; k++) {
          // mild saturation lift, then split-tone, then S-curve
          let v = luma + (c[k] - luma) * 1.08;
          v += teal[k] * shadow * (0.35 + 0.65 * Math.min(1, luma * 4)) + warm[k] * high;
          v = Math.min(1, Math.max(0, v));
          const s = v * v * (3 - 2 * v);
          v = v + (s - v) * 0.22;
          data[i + k] = Math.round(Math.min(1, Math.max(0, v)) * 255);
        }
        data[i + 3] = 255;
        i += 4;
      }
    }
  }
  const tex = new THREE.Data3DTexture(data, S, S, S);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  lutTex = tex;
  return tex;
}
