// One campaign play-through as a player: real clicks, pointer lock, keyboard
// and mouse buttons. Debug state is only read (standing in for eyes).
//   node tools/checks/campplay.mjs [shot-prefix] [difficulty] [stages-to-play]
import { chromium } from 'playwright-core';

const prefix = process.argv[2] ?? '';
const difficulty = process.argv[3] ?? 'normal';
const stages = +(process.argv[4] ?? 1);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist', '--mute-audio'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, ...(process.env.VIDEO_DIR ? { recordVideo: { dir: process.env.VIDEO_DIR, size: { width: 1280, height: 720 } } } : {}) });
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text().slice(0, 300)); });
page.on('pageerror', (e) => errors.push(String(e.stack ?? e).slice(0, 400)));
const st = () => page.evaluate(() => {
  const d = window.__dbg, s = d.state(), T = d.comp, P = s.player;
  const lockDist = P && P.lock >= 0 ? Math.hypot(T.x[P.lock] - P.x, T.z[P.lock] - P.z) : -1;
  const arrow = document.getElementById('objective');
  const m = /rotate\(([-\d.e]+)rad\)/.exec(document.getElementById('objective-arrow').style.transform);
  return { ...s, lockDist, locked: document.pointerLockElement !== null, arrow: arrow.classList.contains('hidden') || !m ? null : +m[1] };
});
const shot = async (name) => { if (prefix) await page.screenshot({ path: `${prefix}-${name}.png` }); };
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(3)}s]`, ...a);
const notes = [];

await page.goto('http://localhost:5199/#debug');
await page.waitForFunction(() => window.__dbg, null, { timeout: 30000 });
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForFunction(() => window.__dbg, null, { timeout: 30000 });
await page.waitForTimeout(1200);
await page.click('#btn-start');
await page.waitForTimeout(700);
await page.click(`.diff-btn[data-difficulty="${difficulty}"]`);
if (process.env.SUIT) { await page.click(`.suit-btn[data-suit="${process.env.SUIT}"]`); await page.waitForTimeout(300); }
await page.waitForTimeout(300);
await shot('1-hangar');
await page.click('#btn-campaign');
await page.waitForTimeout(2500);
let s = await st();
log('launched', { state: s.state, mode: s.mode, locked: s.locked, tier: s.tier });
if (!s.locked) notes.push('pointer lock was not granted');
await shot('2-spawn');

const key = { down: new Set() };
const hold = async (k, on) => { if (on && !key.down.has(k)) { key.down.add(k); await page.keyboard.down(k); } else if (!on && key.down.has(k)) { key.down.delete(k); await page.keyboard.up(k); } };
const tap = async (k) => { await page.keyboard.down(k); await page.waitForTimeout(40); await page.keyboard.up(k); };
let firing = false;
const fire = async (on) => { if (on !== firing) { firing = on; if (on) await page.mouse.down(); else await page.mouse.up(); } };
const saber = async () => { await page.mouse.down({ button: 'right' }); await page.mouse.up({ button: 'right' }); };
let mx = 640;
const turn = async (px) => { mx += px; await page.mouse.move(mx, 360); };
const release = async () => { for (const k of [...key.down]) await page.keyboard.up(k); key.down.clear(); await fire(false); };

for (let stage = 0; stage < stages; stage++) {
  let minHp = 1e9, lastPhase = '', lastSaber = 0, lastShot = 0, lastLock = 0, megaUntil = 0, jumpUntil = 0, lastDash = 0, strafe = 'd', strafeUntil = 0, minFps = 999, shots = 0, lastPost = -1;
  const start = Date.now();
  while (Date.now() - start < 9 * 60 * 1000) {
    s = await st();
    if (s.state !== 'playing') break;
    const P = s.player, B = s.boss, C = s.campaign, now = Date.now();
    minHp = Math.min(minHp, P.hp);
    if (s.elapsed > 6) minFps = Math.min(minFps, s.fps);
    if (C.phase !== lastPhase) { lastPhase = C.phase; log(`stage ${stage + 1} phase`, C.phase, 'kills', s.kills, 'hp', `${Math.round(P.hp)}/${s.hpMax}`, 'gear', JSON.stringify(C.gear)); await shot(`s${stage + 1}-${C.phase}`); }
    const taken = C.outposts.filter((o) => o.captured).length;
    if (taken !== lastPost) { lastPost = taken; if (taken) await shot(`s${stage + 1}-post${taken}`); }
    if (s.kills > 40 && shots === 0) { shots = 1; await shot(`s${stage + 1}-crowd`); }
    const hot = P.heat > 84;
    const slot = (id) => String(s.slots.indexOf(id) + 1);

    if (B && !B.dead) {
      // ---- boss: lock, circle at range, read the telegraphs ----
      const dist = Math.hypot(P.x - B.x, P.z - B.z);
      if (P.lock < 0 || now - lastLock > 8000) { await tap('e'); lastLock = now; }
      if (now > strafeUntil) { strafe = Math.random() < 0.75 ? strafe : strafe === 'a' ? 'd' : 'a'; strafeUntil = now + 2500 + Math.random() * 2500; }
      await hold('a', strafe === 'a');
      await hold('d', strafe === 'd');
      const H = B.hints ?? {};
      const prefer = H.prefer ?? 46;
      await hold('w', dist > prefer + 12);
      await hold('s', dist < prefer - 12);
      await hold('Shift', dist > 80 && P.boost > 30);
      const danger = (B.ringRadius > 0 && Math.abs(B.ringRadius - dist) < 14) || /stomp|slam|ring/i.test(String(B.action));
      if ((danger || H.jump) && now > jumpUntil) jumpUntil = now + 900;
      if ((H.dash || (H.deflectIn !== undefined && H.deflectIn < 0.25)) && P.dash >= 1 && now > jumpUntil && now - lastDash > 500) { lastDash = now; await tap(' '); }
      await hold(' ', now < jumpUntil);
      if (hot && now > megaUntil) { await fire(false); await tap('r'); } else if (now > megaUntil) await fire(true);
      if (now - lastShot > 700) {
        lastShot = now;
        const cd = P.cooldowns;
        if (cd.missiles <= 0) await tap(slot('missiles'));
        else if (cd.drones <= 0 && P.drones <= 0) await tap(slot('drones'));
        else if (P.ult >= 100 && P.overload <= 0) await tap(slot('overload'));
        else if (cd.megabeam <= 0 && P.heat < 25 && P.megaCharge < 0 && now > megaUntil) { await fire(false); megaUntil = now + 1900; const k = slot('megabeam'); await page.keyboard.down(k); setTimeout(() => page.keyboard.up(k).catch(() => {}), 1750); }
        else if (dist < 16) await saber();
        else await tap('q');
      }
    } else if (C.phase === 'outposts') {
      // ---- the crowd: lock the nearest, wade in, saber up close, rifle on the way ----
      await hold('a', false); await hold('d', false); await hold('s', false); await hold(' ', false);
      if (P.lock < 0 && now - lastLock > 350) { await tap('e'); lastLock = now; }
      if (P.lock >= 0) {
        await hold('w', s.lockDist > 4.5);
        await hold('Shift', s.lockDist > 45 && P.boost > 30);
        if (s.lockDist < 9 && now - lastSaber > 330) { lastSaber = now; await fire(false); await saber(); }
        else if (s.lockDist >= 9 && !hot) await fire(true);
        else await fire(false);
        if (hot) await tap('r');
        if (now - lastShot > 900) {
          lastShot = now;
          const cd = P.cooldowns;
          if (cd.missiles <= 0 && C.horde.alive > 6) await tap(slot('missiles'));
          else if (cd.drones <= 0 && P.drones <= 0) await tap(slot('drones'));
          else if (P.ult >= 100 && P.overload <= 0) await tap(slot('overload'));
          else if (s.lockDist > 14 && s.lockDist < 60 && P.heat < 50) await tap('q');
        }
        // hurt and mobbed: dash clear
        if (P.hp < s.hpMax * 0.3 && P.dash >= 1 && now - lastDash > 1500) { lastDash = now; await tap(' '); }
      } else if (s.arrow !== null) {
        // nothing in lock range: turn to the objective arrow with the mouse and run
        await fire(false);
        if (Math.abs(s.arrow) > 0.08) await turn(Math.max(-60, Math.min(60, s.arrow * 120)));
        await hold('w', Math.abs(s.arrow) < 0.8);
        await hold('Shift', P.boost > 30);
      }
    } else {
      await release();
    }
    if (P.y < s.groundAtPlayer - 3) notes.push(`player under the ground at ${Math.round((now - t0) / 1000)}s`);
    await page.waitForTimeout(80);
  }
  await release();
  await page.waitForFunction(() => ['stage', 'victory', 'gameover'].includes(window.__dbg.state().state), null, { timeout: 25000 }).catch(() => {});
  const e = await st();
  await shot(`s${stage + 1}-end`);
  log(`STAGE ${stage + 1} END`, { state: e.state, minHp: Math.round(minHp), minFps: Math.round(minFps), kills: s.kills, time: Math.round(s.elapsed), taken: Math.round(s.player?.damageTaken ?? 0), gear: s.campaign?.gear });
  if (e.state === 'stage') {
    log('stage screen:', await page.evaluate(() => document.getElementById('screen-stage').innerText.replace(/\s+/g, ' ')));
    if (stage === stages - 1) {
      // carry on into the next stage for a moment, as a player would
      await page.click('#btn-stage-next');
      await page.waitForTimeout(4000);
      const n = await st();
      log('next stage', { state: n.state, stage: n.campaign?.stage, gear: n.campaign?.gear, hp: `${Math.round(n.player.hp)}/${n.hpMax}`, locked: n.locked });
      await shot('next-stage');
    } else {
      await page.click('#btn-stage-next');
      await page.waitForTimeout(2500);
    }
  } else {
    if (e.state === 'gameover') log('game over:', await page.evaluate(() => document.getElementById('gameover-text').textContent));
    break;
  }
}
console.log('notes:', [...new Set(notes)]);
console.log('console errors:', errors.slice(0, 5));
const cap = (p) => Promise.race([p, new Promise((r) => setTimeout(r, 20000))]);
await cap(ctx.close());
await cap(browser.close());
process.exit(0);
