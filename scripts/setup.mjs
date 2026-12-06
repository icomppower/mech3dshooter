// Asset pipeline for Gundam Arena.
//   1. writes public/assets/manifest.json from the defaults in src/game/constants.ts
//      (edit the manifest and reload the browser to rebalance without recompiling)
//   2. rebuilds the Blender models in public/assets/models when Blender is installed
// Needs Node 23+ (imports the TypeScript constants directly).
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONST } from '../src/game/constants.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const assetsDir = resolve(root, 'public/assets');
mkdirSync(resolve(assetsDir, 'models'), { recursive: true });
writeFileSync(resolve(assetsDir, 'manifest.json'), JSON.stringify(CONST, null, 2) + '\n');
console.log(`manifest.json written (${Object.keys(CONST).length} sections)`);

const blenderDir = resolve(root, 'tools/blender');
const hasBlender = spawnSync('blender', ['--version']).status === 0;
if (!hasBlender) {
  console.log('Blender not found: keeping the committed .glb models');
} else {
  for (const file of readdirSync(blenderDir).filter((f) => f.startsWith('build_') && f.endsWith('.py'))) {
    const r = spawnSync('blender', ['-b', '-P', resolve(blenderDir, file)], { encoding: 'utf8' });
    const line = r.stdout.split('\n').find((l) => l.startsWith('exported'));
    console.log(line ?? `FAILED ${file}`);
  }
}
