// One play-through as a player: real mouse clicks, real pointer lock, real
// keyboard and mouse buttons — no debug hooks drive the game, they are only
// read to decide what to press (standing in for looking at the screen).
//   node tools/checks/playthrough.mjs [shot-prefix] [easy|normal|hard] [base-url]
import { chromium } from 'playwright-core';

const prefix = process.argv[2] ?? '';
const difficulty = process.argv[3] ?? 'normal';
const base = process.argv[4] ?? 'http://localhost:5199/';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist', '--mute-audio'] });
const ctx = await browser.newContext({
  viewport: { width: 1280, height: 720 },
  deviceScaleFactor: 1,
  ...(process.env.VIDEO_DIR ? { recordVideo: { dir: process.env.VIDEO_DIR, size: { width: 1280, height: 720 } } } : {}),
});
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text().slice(0, 300)); });
page.on('pageerror', (e) => errors.push(String(e.stack ?? e).slice(0, 400)));
const st = () => page.evaluate(() => { const s = window.__dbg.state(); return { ...s, locked: document.pointerLockElement !== null, hint: getComputedStyle(document.getElementById('aim-hint')).display }; });
const shot = async (name) => { if (prefix) await page.screenshot({ path: `${prefix}-${name}.png` }); };
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(3)}s]`, ...a);
const t0 = Date.now();
const notes = [];
let lastDash = 0;

await page.goto(base + '#debug');
await page.waitForFunction(() => window.__dbg, null, { timeout: 30000 });
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForFunction(() => window.__dbg, null, { timeout: 30000 });
await page.waitForTimeout(1500);
await shot('1-title');
await page.click('#btn-start');
await page.waitForTimeout(800);
await page.click(`.diff-btn[data-difficulty="${difficulty}"]`);
await page.waitForTimeout(300);
if (process.env.BOSS) { await page.click(`.boss-card[data-boss="${process.env.BOSS}"]`); await page.waitForTimeout(300); }
if (process.env.SUIT) { await page.click(`.suit-btn[data-suit="${process.env.SUIT}"]`); await page.waitForTimeout(300); }
await shot('2-hangar');
await page.click('#btn-launch');
await page.waitForTimeout(2500);
let s = await st();
log('launched', { state: s.state, backend: s.backend, locked: s.locked, hint: s.hint, tier: s.tier });
if (!s.locked) notes.push('pointer lock was not granted after LAUNCH');
await shot('3-spawn');

// look around with the mouse before locking on
const yaw0 = s.camYaw;
await page.mouse.move(600, 360);
for (let i = 0; i < 10; i++) { await page.mouse.move(600 + i * 30, 360); await page.waitForTimeout(16); }
s = await st();
log('mouse look Δyaw', (s.camYaw - yaw0).toFixed(2));
if (Math.abs(s.camYaw - yaw0) < 0.2) notes.push('mouse look did not turn the camera');

// pause with a lost pointer lock, then resume by clicking
await page.evaluate(() => document.exitPointerLock());
await page.waitForTimeout(400);
s = await st();
log('pause', s.state);
if (s.state !== 'paused') notes.push('losing pointer lock did not pause');
await shot('4-pause');
await page.click('#btn-resume');
await page.waitForTimeout(500);
s = await st();
if (s.state !== 'playing' || !s.locked) notes.push(`resume: state ${s.state} locked ${s.locked}`);

const key = { down: new Set() };
const hold = async (k, on) => { if (on && !key.down.has(k)) { key.down.add(k); await page.keyboard.down(k); } else if (!on && key.down.has(k)) { key.down.delete(k); await page.keyboard.up(k); } };
const tap = async (k) => { await page.keyboard.down(k); await page.waitForTimeout(40); await page.keyboard.up(k); };
let firing = false;
const fire = async (on) => { if (on !== firing) { firing = on; if (on) await page.mouse.down(); else await page.mouse.up(); } };

let phase = 1, strafe = 'd', strafeUntil = 0, megaUntil = 0, jumpUntil = 0, lastLockCycle = 0, lastShot = 0, minHp = 1e9, lastBossHp = -1, stallSince = Date.now();
const limit = 9 * 60 * 1000;
while (Date.now() - t0 < limit) {
  s = await st();
  if (s.state !== 'playing' && s.state !== 'cleared') break;
  const P = s.player, B = s.boss, now = Date.now();
  minHp = Math.min(minHp, P.hp);
  if (B.phase !== phase) { phase = B.phase; log('phase', phase, 'boss', Math.round(B.hp), 'hp', Math.round(P.hp)); await shot(`5-phase${phase}`); }
  if (B.hp !== lastBossHp) { lastBossHp = B.hp; stallSince = now; }
  const dist = Math.hypot(P.x - B.x, P.z - B.z);

  // lock on; cycle now and then so the current weak point gets picked up
  if (P.lock < 0 || now - lastLockCycle > (now - stallSince > 6000 ? 1500 : 9000)) { await tap('e'); lastLockCycle = now; }

  // keep a mid range and circle the boss
  if (now > strafeUntil) { strafe = Math.random() < 0.75 ? strafe : strafe === 'a' ? 'd' : 'a'; strafeUntil = now + 2500 + Math.random() * 2500; }
  await hold('a', strafe === 'a');
  await hold('d', strafe === 'd');
  const H = B.hints ?? {};
  const prefer = H.prefer ?? 46;
  await hold('w', dist > prefer + 12);
  await hold('s', dist < prefer - 12);
  await hold('Shift', dist > 80 && P.boost > 30);

  // jump the shockwave / leave the stomp, dash sideways when the sweep is close
  const danger = (B.stompIn !== undefined && B.stompIn < 0.5) || (B.ringRadius > 0 && Math.abs(B.ringRadius - dist) < 14) || /stomp|slam|ring/i.test(String(B.action));
  if ((danger || H.jump) && now > jumpUntil) jumpUntil = now + 900;
  if ((H.dash || (H.deflectIn !== undefined && H.deflectIn < 0.25)) && P.dash >= 1 && now > jumpUntil && now - lastDash > 500) { lastDash = now; await tap(' '); }
  await hold(' ', now < jumpUntil);
  if (B.sweepIn !== undefined && B.sweepIn < 0.35 && P.dash >= 1 && now > jumpUntil) await tap(' ');

  // weapons
  const hot = P.heat > 86;
  if (hot && now > megaUntil) { await fire(false); await tap('r'); }
  else if (now > megaUntil) await fire(true);
  if (now - lastShot > 700) {
    lastShot = now;
    const cd = P.cooldowns;
    const slot = (id) => String(s.slots.indexOf(id) + 1);
    if (cd.missiles <= 0) await tap(slot('missiles'));
    else if (cd.drones <= 0 && P.drones <= 0) await tap(slot('drones'));
    else if (P.ult >= 100 && P.overload <= 0) await tap(slot('overload'));
    else if (cd.megabeam <= 0 && P.heat < 25 && P.megaCharge < 0 && now > megaUntil) { await fire(false); megaUntil = now + 1900; await page.keyboard.down(slot('megabeam')); setTimeout(() => page.keyboard.up(slot('megabeam')).catch(() => {}), 1750); }
    else if (dist < 16) { await page.mouse.down({ button: 'right' }); await page.mouse.up({ button: 'right' }); }
    else await tap('q');
  }
  if (P.y < s.groundAtPlayer - 3) notes.push(`player under the ground at ${Math.round((now - t0) / 1000)}s`);
  await page.waitForTimeout(90);
}
for (const k of [...key.down]) await page.keyboard.up(k);
await fire(false);
await page.waitForTimeout(3000);
s = await st();
await page.waitForFunction(() => ['result', 'gameover'].includes(window.__dbg.state().state), null, { timeout: 20000 }).catch(() => {});
s = await st();
await shot('6-end');
log('END', { state: s.state, elapsed: Math.round(s.elapsed), bossHp: s.boss ? Math.round(s.boss.hp) : null, phase, minHp: Math.round(minHp), dealt: Math.round(s.player?.damageDealt ?? 0), taken: Math.round(s.player?.damageTaken ?? 0), fps: Math.round(s.fps), tier: s.tier });
if (s.state === 'result') {
  log('result screen:', await page.evaluate(() => document.getElementById('screen-result').innerText.replace(/\s+/g, ' ')));
  await page.click('#btn-result-hangar');
  await page.waitForTimeout(600);
  log('back in', (await st()).state, 'best line:', await page.evaluate(() => document.getElementById('best-time').textContent));
} else if (s.state === 'gameover') {
  log('game over text:', await page.evaluate(() => document.getElementById('gameover-text').textContent));
}
console.log('notes:', [...new Set(notes)]);
console.log('console errors:', errors.slice(0, 5));
// closing can hang after a long recording; the video is on disk once the context closes
const cap = (p) => Promise.race([p, new Promise((r) => setTimeout(r, 20000))]);
await cap(ctx.close());
await cap(browser.close());
process.exit(0);
