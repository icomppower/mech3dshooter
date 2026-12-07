// Quick look at a boss: node tools/checks/look.mjs <boss> <shot-prefix> [suit] [seconds...]
import { open } from './lib.mjs';
const [boss, prefix, suit = 'kestrel', ...times] = process.argv.slice(2);
const { page, errors, browser, wait } = await open('', { size: [1280, 720] });
await page.evaluate(([b, s]) => { window.__dbg.start('boss', 'normal', b, s); window.__dbg.setHp(99999); }, [boss, suit]);
if (process.env.HP) { await wait(500); await page.evaluate((f) => window.__dbg.bossHp(Number(f)), process.env.HP); }
let at = 0;
for (const t of (times.length ? times : ['3', '8']).map(Number)) {
  await wait((t - at) * 1000); at = t;
  await page.screenshot({ path: `${prefix}-${boss}-${t}.png` });
  const s = await page.evaluate(() => { const b = window.__dbg.state().boss; return { a: b.action, hp: Math.round(b.hp), ph: b.phase, x: Math.round(b.x), z: Math.round(b.z), parts: b.parts.length }; });
  console.log(t, JSON.stringify(s));
}
console.log('errors', errors.slice(0, 4));
await browser.close(); process.exit(0);
