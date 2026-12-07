// Quality tiers. The tier is auto-picked by sampling FPS over the first
// seconds of a fight unless the player pinned one in Settings.

import { t } from '../i18n';

export type TierName = 'lowest' | 'low' | 'medium' | 'high';
export type QualityMode = TierName | 'auto';

export interface Tier {
  name: TierName;
  label: string;
  /** Multiplier on the device pixel ratio (after the cap). */
  pixelScale: number;
  maxDpr: number;
  /** Sun shadow map size, 0 = shadows off. */
  shadowMap: number;
  bloom: boolean;
  grade: boolean;
  chromatic: boolean;
  grassDensity: number;
  sandDensity: number;
  /** Ground detail beyond this distance from the camera is hidden. */
  detailRange: number;
  /** Destruction (M4) additionally requires the WebGPU backend. */
  destruction: boolean;
}

export const TIER_ORDER: TierName[] = ['lowest', 'low', 'medium', 'high'];

export const TIERS: Record<TierName, Tier> = {
  lowest: {
    name: 'lowest', label: 'Lowest', pixelScale: 0.5, maxDpr: 2, shadowMap: 0,
    bloom: false, grade: false, chromatic: false,
    grassDensity: 0.15, sandDensity: 0.2, detailRange: 150, destruction: false,
  },
  low: {
    name: 'low', label: 'Low', pixelScale: 0.75, maxDpr: 1.5, shadowMap: 0,
    bloom: true, grade: true, chromatic: false,
    grassDensity: 0.4, sandDensity: 0.5, detailRange: 220, destruction: false,
  },
  medium: {
    name: 'medium', label: 'Medium', pixelScale: 1, maxDpr: 1.5, shadowMap: 2048,
    bloom: true, grade: true, chromatic: false,
    grassDensity: 0.7, sandDensity: 0.75, detailRange: 300, destruction: false,
  },
  high: {
    name: 'high', label: 'High', pixelScale: 1, maxDpr: 2, shadowMap: 4096,
    bloom: true, grade: true, chromatic: true,
    grassDensity: 1, sandDensity: 1, detailRange: 420, destruction: true,
  },
};

const STORAGE_KEY = 'gundam-arena.quality';
const FIRST_WINDOW = 5; // seconds, per spec
const WARMUP = 1; // ignore shader-compile hitches at the start of a window
const RETRY_WINDOW = 3;

function isMode(v: unknown): v is QualityMode {
  return v === 'auto' || TIER_ORDER.includes(v as TierName);
}

export class Quality {
  mode: QualityMode = 'auto';
  tier: Tier = TIERS.high;
  /** True once auto mode has settled (or a tier is pinned). */
  settled = false;
  /** Average FPS of the last completed sample window. */
  lastFps = 0;
  onChange: ((tier: Tier) => void) | null = null;

  private t = 0;
  private dts: number[] = [];
  private window = FIRST_WINDOW;
  /** Where auto mode starts measuring from; it only ever steps down. */
  private autoStart: Tier = TIERS.high;

  constructor(touch = false) {
    // a phone starts low: the top tiers can stall it before the first sample lands
    if (touch) this.autoStart = TIERS.low;
    this.tier = this.autoStart;
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(STORAGE_KEY);
    } catch {
      // storage unavailable: stay on auto
    }
    const forced = new URLSearchParams(location.search).get('q');
    const mode = isMode(forced) ? forced : isMode(stored) ? stored : 'auto';
    this.mode = mode;
    if (mode !== 'auto') {
      this.tier = TIERS[mode];
      this.settled = true;
    }
  }

  /** Pin a tier from Settings, or go back to auto (re-samples next fight). */
  setMode(mode: QualityMode): void {
    this.mode = mode;
    try {
      localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      // ignore
    }
    if (mode === 'auto') {
      this.settled = false;
      this.restartSampling(FIRST_WINDOW);
      this.apply(this.autoStart);
    } else {
      this.settled = true;
      this.apply(TIERS[mode]);
    }
  }

  /** Call when a fight starts so auto mode samples from a clean window. */
  beginFight(): void {
    if (this.mode === 'auto' && !this.settled) this.restartSampling(FIRST_WINDOW);
  }

  /** Call once per rendered frame while the fight is running. */
  sample(dt: number): void {
    if (this.settled) return;
    this.t += dt;
    if (this.t < WARMUP) return;
    this.dts.push(dt);
    if (this.t < this.window) return;
    // median frame time: shader-compile hitches must not drag the tier down
    this.dts.sort((a, b) => a - b);
    const fps = 1 / this.dts[this.dts.length >> 1];
    this.lastFps = fps;
    const idx = TIER_ORDER.indexOf(this.tier.name);
    if (fps >= 45 || idx === 0) {
      this.settled = true;
      return;
    }
    // too slow: step down (two tiers when far off) and measure again
    const next = Math.max(0, idx - (fps < 24 ? 2 : 1));
    this.apply(TIERS[TIER_ORDER[next]]);
    this.restartSampling(RETRY_WINDOW);
  }

  hudText(): string {
    const suffix = this.mode === 'auto' && !this.settled ? t(' (measuring…)') : '';
    return t('Quality: {tier}{suffix} — change in Settings (ESC)', { tier: t(this.tier.label), suffix });
  }

  /** Short form for the pause menu on touch devices. */
  shortText(): string {
    return t('Quality: {tier}', { tier: t(this.tier.label) + (this.mode === 'auto' ? t(' (auto)') : '') });
  }

  private restartSampling(window: number): void {
    this.t = 0;
    this.dts = [];
    this.window = window;
  }

  private apply(tier: Tier): void {
    if (tier === this.tier) return;
    this.tier = tier;
    this.onChange?.(tier);
  }
}
