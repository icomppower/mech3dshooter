// Compiled-in defaults. public/assets/manifest.json (written from these by
// scripts/setup.mjs) is deep-merged over them at boot, so numbers can be tuned
// by editing the manifest and reloading, without recompiling.

export interface EnemyStats {
  hp: number;
  speed: number;
  detect: number;
  score: number;
  prefer?: number;
  fireInterval?: number;
  damage?: number;
  projSpeed?: number;
  splash?: number;
  melee?: number;
  meleeRange?: number;
  meleeInterval?: number;
  retreat?: number;
}

export interface GameConstants {
  arena: { size: number; wallHeight: number };
  player: {
    hp: number;
    shield: number;
    shieldRegen: number;
    shieldDelay: number;
    speed: number;
    /** Speed multiplier while holding boost walk. */
    runMult: number;
    boostMax: number;
    /** Gauge per second while boost-walking. */
    boostWalkDrain: number;
    boostRegen: number;
    boostRegenDelay: number;
    dashCharges: number;
    dashRecharge: number;
    dashTime: number;
    dashMult: number;
    iframeTime: number;
    /** Hold the dash key this long to start a boost-jump. */
    hoverHold: number;
    hoverDrain: number;
    hoverRise: number;
    hoverMaxHeight: number;
  };
  heat: { max: number; ventAmount: number; ventTime: number; overheatLock: number; coolRate: number };
  weapons: {
    rifle: { damage: number; speed: number; range: number; heat: number; cooldown: number };
    bazooka: { damage: number; speed: number; range: number; heat: number; splash: number; cooldown: number };
    saber: { damage: number; range: number; arcDeg: number; swing: number; comboWindow: number; combo: number[] };
  };
  specials: {
    missiles: { count: number; damage: number; speed: number; turn: number; splash: number; cooldown: number };
    drones: { count: number; duration: number; cooldown: number; damage: number; fireInterval: number; range: number };
    megabeam: { charge: number; damage: number; heat: number; width: number; range: number; cooldown: number };
    shield: { hold: number; perfect: number; block: number; reflectMult: number; cooldown: number };
    overload: { duration: number; gainPerDamage: number; speedMult: number; cooldown: number };
  };
  lockRange: number;
  enemies: Record<'zaku' | 'dom' | 'gelgoog' | 'char' | 'drone', EnemyStats>;
  boss: { typhon: TyphonStats };
}

export interface DifficultyStats {
  /** Multiplier on boss damage. */
  bossDamage: number;
  /** Multiplier on player damage. */
  playerDamage: number;
  /** Multiplier on telegraph durations. */
  telegraph: number;
}

export interface TyphonStats {
  hp: number;
  /** Phase 2 (barrier) and phase 3 (exposed core) start at these HP fractions. */
  phase2: number;
  phase3: number;
  walkSpeed: number;
  /** Phase 3 speeds up toward this as HP runs out. */
  walkSpeedMax: number;
  turnRate: number;
  /** Turn-rate multiplier while the barrier is up (gives you time to get behind it). */
  barrierTurnMult: number;
  /** Distance to the player it tries to hold. */
  preferDist: number;
  /** Damage multipliers by where the hit lands. */
  mult: { hull: number; coreExposed: number; coreShelled: number; partToBoss: number; explosiveVsPlate: number };
  turret: { hp: number; interval: number; intervalMin: number; burst: number; damage: number; speed: number; breakDamage: number };
  knee: { hp: number; toKnockdown: number; knockdownTime: number };
  generator: { hp: number; staggerTime: number };
  sweep: {
    interval: number; telegraph: number; duration: number; arcDeg: number; damage: number;
    width: number; length: number; exposeTime: number; jumpHeight: number;
  };
  stomp: { interval: number; telegraph: number; damage: number; speed: number; range: number; safeHeight: number };
  charged: { interval: number; telegraph: number; damage: number; deflectDamage: number };
  drones: { count: number };
  difficulty: Record<'easy' | 'normal' | 'hard', DifficultyStats>;
}

export const CONST: GameConstants = {
  arena: { size: 400, wallHeight: 60 },
  player: {
    hp: 400,
    shield: 100,
    shieldRegen: 6,
    shieldDelay: 4.5,
    speed: 14,
    runMult: 1.7,
    boostMax: 100,
    boostWalkDrain: 9,
    boostRegen: 22,
    boostRegenDelay: 0.7,
    dashCharges: 3,
    dashRecharge: 2.5,
    dashTime: 0.26,
    dashMult: 3.6,
    iframeTime: 0.2, // 12 frames at 60 fps
    hoverHold: 0.16,
    hoverDrain: 26,
    hoverRise: 10,
    hoverMaxHeight: 22,
  },
  heat: { max: 100, ventAmount: 60, ventTime: 2, overheatLock: 3, coolRate: 9 },
  weapons: {
    rifle: { damage: 40, speed: 170, range: 280, heat: 20, cooldown: 0.25 },
    bazooka: { damage: 110, speed: 70, range: 260, heat: 40, splash: 7, cooldown: 1.2 },
    saber: { damage: 90, range: 7, arcDeg: 120, swing: 0.36, comboWindow: 0.6, combo: [1, 1.15, 1.7] },
  },
  specials: {
    missiles: { count: 8, damage: 45, speed: 60, turn: 3.6, splash: 3, cooldown: 10 },
    drones: { count: 4, duration: 8, cooldown: 25, damage: 14, fireInterval: 0.4, range: 150 },
    megabeam: { charge: 1.5, damage: 620, heat: 70, width: 2.6, range: 320, cooldown: 4 },
    shield: { hold: 0.7, perfect: 0.25, block: 0.7, reflectMult: 3, cooldown: 2 },
    overload: { duration: 10, gainPerDamage: 0.03, speedMult: 1.25, cooldown: 1 },
  },
  lockRange: 220,
  enemies: {
    zaku: { hp: 120, speed: 5, detect: 60, prefer: 25, fireInterval: 3, damage: 25, projSpeed: 30, splash: 4, score: 100 },
    dom: { hp: 90, speed: 12, detect: 55, melee: 20, meleeRange: 3, meleeInterval: 1.2, score: 100 },
    gelgoog: { hp: 80, speed: 8, detect: 70, retreat: 10, fireInterval: 2, damage: 15, projSpeed: 60, score: 100 },
    char: { hp: 360, speed: 9, detect: 999, prefer: 22, fireInterval: 1.2, damage: 30, projSpeed: 36, splash: 5, score: 500 },
    drone: { hp: 70, speed: 11, detect: 999, prefer: 26, fireInterval: 2.2, damage: 7, projSpeed: 70, score: 50 },
  },
  boss: {
    typhon: {
      hp: 45000,
      phase2: 0.65,
      phase3: 0.3,
      walkSpeed: 3.4,
      walkSpeedMax: 7.5,
      turnRate: 0.4,
      barrierTurnMult: 0.3,
      preferDist: 62,
      mult: { hull: 0.6, coreExposed: 2, coreShelled: 0.35, partToBoss: 0.5, explosiveVsPlate: 2 },
      turret: { hp: 300, interval: 2.3, intervalMin: 1.3, burst: 3, damage: 26, speed: 80, breakDamage: 250 },
      knee: { hp: 420, toKnockdown: 2, knockdownTime: 5 },
      generator: { hp: 520, staggerTime: 3 },
      sweep: { interval: 20, telegraph: 2, duration: 2.6, arcDeg: 100, damage: 130, width: 7, length: 250, exposeTime: 4, jumpHeight: 7 },
      stomp: { interval: 9, telegraph: 1.2, damage: 85, speed: 38, range: 95, safeHeight: 2.6 },
      charged: { interval: 25, telegraph: 3, damage: 240, deflectDamage: 1500 },
      drones: { count: 6 },
      // Hard is the fight as designed
      difficulty: {
        easy: { bossDamage: 0.5, playerDamage: 1.4, telegraph: 1.4 },
        normal: { bossDamage: 0.7, playerDamage: 1.2, telegraph: 1 },
        hard: { bossDamage: 1, playerDamage: 1, telegraph: 1 },
      },
    },
  },
};

const KIND_KEYS = ['zaku', 'dom', 'gelgoog', 'char', 'drone'] as const;

export function enemyStats(kind: number): EnemyStats {
  return CONST.enemies[KIND_KEYS[kind]];
}

export function applyManifest(m: unknown): void {
  if (!m || typeof m !== 'object') return;
  deepMerge(CONST as unknown as Record<string, unknown>, m as Record<string, unknown>);
}

function deepMerge(target: Record<string, unknown>, src: Record<string, unknown>): void {
  for (const key of Object.keys(src)) {
    const sv = src[key];
    const tv = target[key];
    if (sv !== null && typeof sv === 'object' && !Array.isArray(sv) && tv !== null && typeof tv === 'object') {
      deepMerge(tv as Record<string, unknown>, sv as Record<string, unknown>);
    } else if (key in target) {
      target[key] = sv;
    }
  }
}
