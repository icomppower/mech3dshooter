// Asset pipeline for Gundam Arena.
// The game is 100% Three.js primitives + procedural audio, so there are no
// binary assets to download. This script prepares public/assets/ and writes a
// tweakable JSON manifest of all gameplay constants. The game loads this
// manifest at boot (if present) and overrides its compiled-in defaults, so
// stats can be tuned without recompiling.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const assetsDir = resolve(root, 'public/assets');

const manifest = {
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

mkdirSync(assetsDir, { recursive: true });
writeFileSync(resolve(assetsDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

console.log('Gundam Arena setup complete');
console.log('---------------------------');
console.log(`  [x] public/assets/ directory ready`);
console.log(`  [x] manifest.json written (${Object.keys(manifest).length} sections)`);
console.log('  [x] no external models/textures/audio needed — all procedural');
console.log('');
console.log('Tweak public/assets/manifest.json to rebalance the game, then just');
console.log('reload the browser. Run "npm run dev" to play.');
