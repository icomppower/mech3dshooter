// M1 gate: numeric asserts over a sustained session. usage: node gate.mjs <outPrefix> [query] [--novsync]
import { chromium } from 'playwright-core';
const [out, query = ''] = process.argv.slice(2);
const novsync = process.argv.includes('--novsync');
const args = ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist', '--mute-audio'];
if (novsync) args.push('--disable-frame-rate-limit', '--disable-gpu-vsync');
const browser = await chromium.launch({ channel: 'chrome', headless: true, args });
const page = await browser.newPage({ viewport: { width: 1440, height: 810 }, deviceScaleFactor: 1 });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text().slice(0, 300)); });
page.on('pageerror', (e) => errors.push(String(e).slice(0, 400)));
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); };
const st = () => page.evaluate(() => window.__dbg.state());

await page.goto(`http://localhost:5199/${query}#debug`);
await page.waitForFunction(() => window.__dbg, null, { timeout: 20000 });
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForFunction(() => window.__dbg, null, { timeout: 20000 });
await page.click('#btn-start');
await page.click('#btn-training');
await page.waitForTimeout(7500); // auto-pick window: 5 s
let s = await st();
const wantBackend = query.includes('webgl') ? 'webgl2' : 'webgpu';
check('backend', s.backend === wantBackend, s.backend);
check('auto quality settled', s.settled === true && s.qualityMode === 'auto', `tier=${s.tier} sampled=${s.sampledFps.toFixed(1)} fps=${s.fps.toFixed(1)}`);
check('hud quality line', (await page.textContent('#quality-text')).startsWith('Quality: '), await page.textContent('#quality-text'));
const noteHidden = await page.evaluate(() => document.getElementById('webgpu-note').classList.contains('hidden'));
check('no-WebGPU note only on fallback', noteHidden === (wantBackend === 'webgpu'), `hidden=${noteHidden}`);
check('heightfield matches terrain', (await page.evaluate(() => window.__dbg.groundError(600))) < 0.15);
check('player stands on ground', Math.abs(s.player.y - s.groundAtPlayer - 1.8) < 0.15, `y=${s.player.y.toFixed(2)} ground=${s.groundAtPlayer.toFixed(2)}`);
check('ruin colliders', s.arena.colliders > 80, String(s.arena.colliders));

// walk and dash across the dunes for a while: stays on the surface, never falls through
await page.evaluate(() => { window.__dbg.setHp(99999); window.__dbg.setEnemyHp(1e7); });
let minGap = 9, maxGap = -9, moved = 0;
const p0 = s.player;
for (const key of ['KeyW', 'KeyA', 'KeyW', 'KeyD']) {
  await page.keyboard.down(key); await page.keyboard.down('ShiftLeft');
  for (let i = 0; i < 6; i++) {
    await page.waitForTimeout(400);
    if (i === 2) await page.keyboard.press('Space');
    s = await st();
    const gap = s.player.y - s.groundAtPlayer;
    minGap = Math.min(minGap, gap); maxGap = Math.max(maxGap, gap);
  }
  await page.keyboard.up(key); await page.keyboard.up('ShiftLeft');
}
moved = Math.hypot(s.player.x - p0.x, s.player.z - p0.z);
check('moves across terrain', moved > 30, `moved=${moved.toFixed(1)}`);
check('stays on surface while moving', minGap > 1.2 && maxGap < 4.5, `gap ${minGap.toFixed(2)}..${maxGap.toFixed(2)}`);

// tiers: each one changes the things it should
const tiers = {};
for (const t of ['lowest', 'low', 'medium', 'high']) {
  await page.evaluate((t) => window.__dbg.setQuality(t), t);
  await page.waitForTimeout(4200);
  tiers[t] = await st();
  await page.screenshot({ path: `${out}-tier-${t}.png` });
  console.log(`      ${t}: fps=${tiers[t].fps.toFixed(1)} px=${tiers[t].pixelRatio} draws=${tiers[t].drawCalls} tris=${tiers[t].triangles} grass=${tiers[t].arena.grass} sand=${tiers[t].arena.sand} shadows=${tiers[t].arena.shadows}`);
}
check('lowest: half res, no shadows', tiers.lowest.pixelRatio === 0.5 && tiers.lowest.arena.shadows === false);
check('high: full res, shadows', tiers.high.pixelRatio === 1 && tiers.high.arena.shadows === true);
check('grass density scales', tiers.lowest.arena.grass < tiers.low.arena.grass && tiers.low.arena.grass < tiers.medium.arena.grass && tiers.medium.arena.grass < tiers.high.arena.grass,
  `${tiers.lowest.arena.grass} < ${tiers.low.arena.grass} < ${tiers.medium.arena.grass} < ${tiers.high.arena.grass}`);
check('lowest fps >= 30', tiers.lowest.fps >= 30, tiers.lowest.fps.toFixed(1));
check('fps target', tiers.high.fps >= (novsync ? 60 : 55), `high=${tiers.high.fps.toFixed(1)} lowest=${tiers.lowest.fps.toFixed(1)}`);
check('setting persisted', (await page.evaluate(() => localStorage.getItem('gundam-arena.quality'))) === 'high');

// blast wave + pause/settings through real clicks (hit-tested)
await page.evaluate(() => { const p = window.__dbg.state().player; window.__dbg.blast(p.x, p.z - 12, 1.5); });
await page.waitForTimeout(250);
await page.screenshot({ path: `${out}-blast.png` });
// the browser's own Esc handling releases pointer lock; emulate that
await page.evaluate(() => document.exitPointerLock());
await page.waitForTimeout(400);
s = await st();
if (s.state === 'paused') {
  await page.click('.quality-btn[data-quality="medium"]');
  await page.waitForTimeout(600);
  s = await st();
  check('settings button switches tier', s.tier === 'medium' && s.qualityMode === 'medium', s.tier);
  await page.screenshot({ path: `${out}-pause.png` });
  await page.click('.quality-btn[data-quality="auto"]');
  await page.click('#btn-resume');
} else {
  check('pause reachable', false, s.state);
}
await page.waitForTimeout(500);

// restart twice: arena disposes and rebuilds cleanly
await page.evaluate(() => document.exitPointerLock());
await page.waitForTimeout(400);
await page.click('#btn-quit');
await page.click('#btn-training');
await page.waitForTimeout(2500);
s = await st();
check('restart rebuilds arena', s.state === 'playing' && s.arena.colliders > 80 && s.enemies === 3, `${s.state} enemies=${s.enemies}`);
check('no console errors', errors.length === 0, errors.slice(0, 4).join(' | '));
await page.screenshot({ path: `${out}-final.png` });
await browser.close();
const fails = results.filter((r) => !r).length;
console.log(fails === 0 ? `ALL ${results.length} PASS` : `${fails} FAILED`);
process.exit(fails ? 1 : 0);
