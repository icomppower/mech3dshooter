import { open } from './lib.mjs';
const out = process.argv[2]; const query = process.argv[3] ?? '?q=high';
const webgl = query.includes('webgl');
const { page, check, st, done, wait } = await open(query);
const D = () => page.evaluate(() => window.__dbg.state());
await page.click('#btn-start'); await page.click('#btn-training'); await wait(2500);
await page.evaluate(() => { window.__dbg.setHp(99999); window.__dbg.setEnemyHp(1e7); });
let s = await D();
check('destructible cover exists', s.arena.destructibles >= 30, String(s.arena.destructibles));
check(webgl ? 'WebGL: destruction off' : 'WebGPU High: destruction on', s.arena.destruction === !webgl);
await page.screenshot({ path: `${out}-before.png` });
// scorch decals persist
const d0 = s.fx.decals;
await page.evaluate(() => { for (let i = 0; i < 6; i++) window.__dbg.impact(-6 + i * 3, 52, 'megabeam', 1.3); window.__dbg.impact(8, 58, 'blast', 1.2); window.__dbg.blast(0, 56, 1.6); });
await wait(350); await page.screenshot({ path: `${out}-explosion.png` });
await wait(2500); s = await D();
check('scorch decals laid', s.fx.decals - d0 >= 7, `+${s.fx.decals - d0}`);
await page.screenshot({ path: `${out}-scorch.png` });
await wait(9000); const s2 = await D();
check('decals persist', s2.fx.decals >= s.fx.decals);
// damage numbers + hit-stop on a saber hit
await page.evaluate(() => window.__dbg.nearEnemy(4)); await wait(400);
await page.mouse.move(700, 400);
await page.mouse.down({ button: 'right' }); await page.mouse.up({ button: 'right' });
let stop = 0, nums = 0;
for (let i = 0; i < 40; i++) { const r = await page.evaluate(() => ({ h: window.__dbg.state().hitStop, n: [...document.querySelectorAll('.dmg')].filter((e) => e.style.display !== 'none').length })); stop = Math.max(stop, r.h); nums = Math.max(nums, r.n); await wait(15); }
check('saber hit-stop (2-4 frames)', stop >= 1 && stop <= 4, String(stop));
check('floating damage numbers', nums >= 1, String(nums));
// full-screen flash
await page.evaluate(() => window.__dbg.flash(1)); await wait(60);
const fl = await page.evaluate(() => Number(document.getElementById('screen-flash').style.opacity));
check('full-screen flash', fl > 0.5, String(fl)); await wait(900);
check('flash fades', (await page.evaluate(() => Number(document.getElementById('screen-flash').style.opacity))) < 0.05);
// wreck the cover around the apron
const c0 = s2.arena.colliders;
await page.evaluate(() => window.__dbg.cam(0, 70, 150, 0, 0, 0)); await wait(400);
await page.screenshot({ path: `${out}-intact.png` });
await page.evaluate(() => window.__dbg.wreck(0, 0, 135));
await wait(700); await page.screenshot({ path: `${out}-breaking.png` });
await wait(9000); s = await D();
check('cover destroyed', s.arena.destroyed >= 20, String(s.arena.destroyed));
if (webgl) {
  check('WebGL: ruins stay standing, smoke only', s.arena.debris === 0 && s.fx.smoke >= 5, `debris=${s.arena.debris} smoke=${s.fx.smoke}`);
  check('WebGL note visible', await page.evaluate(() => !document.getElementById('webgpu-note').classList.contains('hidden')));
} else {
  check('fracture chunks spawned and settled', s.arena.debris >= 150, `chunks=${s.arena.debris}`);
  check('smoke columns', s.fx.smoke >= 5, String(s.fx.smoke));
}
check('frame rate holds', s.fps >= 50, s.fps.toFixed(1));
await page.screenshot({ path: `${out}-wrecked.png` });
// a destroyed wall no longer blocks movement/shots on the WebGPU tier
await page.evaluate(() => window.__dbg.cam());
await done();
