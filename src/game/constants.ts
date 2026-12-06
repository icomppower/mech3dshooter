// Compiled-in defaults. public/assets/manifest.json (written by scripts/setup.mjs)
// is deep-merged over these at boot so stats can be tweaked without recompiling.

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
    runMult: number;
    boostMax: number;
    boostCost: number;
    boostRegen: number;
    dashTime: number;
    dashMult: number;
    iframeTime: number;
  };
  heat: { max: number; ventAmount: number; ventTime: number; overheatLock: number };
  weapons: {
    rifle: { damage: number; speed: number; range: number; heat: number; cooldown: number };
    bazooka: { damage: number; speed: number; range: number; heat: number; splash: number; charge: number };
    saber: { damage: number; range: number; arcDeg: number; swing: number };
  };
  lockRange: number;
  enemies: Record<'zaku' | 'dom' | 'gelgoog' | 'char', EnemyStats>;
}

export const CONST: GameConstants = {
  arena: { size: 400, wallHeight: 60 },
  player: {
    hp: 300,
    shield: 100,
    shieldRegen: 8,
    shieldDelay: 3,
    speed: 14,
    runMult: 1.6,
    boostMax: 100,
    boostCost: 30,
    boostRegen: 15,
    dashTime: 0.4,
    dashMult: 3,
    iframeTime: 0.2,
  },
  heat: { max: 100, ventAmount: 60, ventTime: 2, overheatLock: 3 },
  weapons: {
    rifle: { damage: 40, speed: 80, range: 150, heat: 20, cooldown: 0.25 },
    bazooka: { damage: 90, speed: 40, range: 150, heat: 40, splash: 6, charge: 0.8 },
    saber: { damage: 80, range: 6, arcDeg: 100, swing: 0.5 },
  },
  lockRange: 60,
  enemies: {
    zaku: { hp: 120, speed: 5, detect: 40, prefer: 25, fireInterval: 3, damage: 25, projSpeed: 25, splash: 4, score: 100 },
    dom: { hp: 90, speed: 12, detect: 35, melee: 20, meleeRange: 3, meleeInterval: 1.2, score: 100 },
    gelgoog: { hp: 80, speed: 8, detect: 50, retreat: 10, fireInterval: 2, damage: 15, projSpeed: 50, score: 100 },
    char: { hp: 360, speed: 9, detect: 999, prefer: 22, fireInterval: 1.2, damage: 30, projSpeed: 30, splash: 5, score: 500 },
  },
};

const KIND_KEYS = ['zaku', 'dom', 'gelgoog', 'char'] as const;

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
    if (sv !== null && typeof sv === 'object' && tv !== null && typeof tv === 'object') {
      deepMerge(tv as Record<string, unknown>, sv as Record<string, unknown>);
    } else if (key in target) {
      target[key] = sv;
    }
  }
}
