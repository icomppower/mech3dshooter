// Campaign check: soldiers, pickups and gear, outposts and captains, stage
// boss, stage-to-stage carry-over, retry, save/continue, and the phone layout.
//   node tools/checks/campaign.mjs [shot-prefix]
import { chromium } from 'playwright-core';
import { open } from './lib.mjs';

const prefix = process.argv[2] ?? '';
const { page, check: libCheck, st, wait, errors, browser } = await open('');
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { if (ok) pass++; else fail++; libCheck(name, ok, detail); };
const dbg = (fn, ...a) => page.evaluate(([fn, a]) => window.__dbg[fn](...a), [fn, a]);
const until = (fn, timeout = 20000) => page.waitForFunction(fn, null, { timeout }).then(() => true).catch(() => false);
const near = (a, b, tol = 0.011) => Math.abs(a - b) < tol;
// a boss can be untouchable for a moment (underground, shielded): keep hitting until it drops
const killBoss = async () => {
  for (let i = 0; i < 80; i++) {
    const dead = await page.evaluate(() => {
      const d = window.__dbg; const s = d.state();
      if (!s.boss || s.boss.dead || s.state !== 'playing') return true;
      d.setHp(s.hpMax); d.bossHp(0.0001);
      for (const p of s.boss.parts) d.hitPart(p.kind, p.index, 99999, 0);
      return false;
    });
    if (dead) return;
    await wait(400);
  }
};

// ---- hangar -> campaign by a real click ----
await page.click('#btn-start'); await wait(300);
const btn = await page.evaluate(() => { const e = document.getElementById('btn-campaign'); const r = e.getBoundingClientRect(); const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { hit: top === e, text: e.textContent, fresh: document.getElementById('btn-campaign-new').classList.contains('hidden') }; });
check('hangar: CAMPAIGN button on top and clickable', btn.hit, JSON.stringify(btn));
check('hangar: no NEW CAMPAIGN button without a save', btn.fresh && btn.text === 'CAMPAIGN');
await page.click('#btn-campaign'); await wait(1500);
let s = await st();
check('campaign starts at stage 1', s.state === 'playing' && s.mode === 'campaign' && s.campaign?.stage === 0, `${s.state} ${s.mode}`);
check('stage 1 has two outposts', s.campaign.outposts.length === 2);
check('soldiers on the field', s.campaign.horde.alive >= 25, `alive ${s.campaign.horde.alive}`);
check('every soldier is drawn', Math.abs(s.campaign.horde.drawn.reduce((a, b) => a + b, 0) - s.campaign.horde.alive) <= 3, JSON.stringify(s.campaign.horde));
const hud = await page.evaluate(() => ({ top: document.getElementById('wave-text').textContent, sub: document.getElementById('enemy-text').textContent, panel: !document.getElementById('campaign-panel').classList.contains('hidden'), arrow: !document.getElementById('objective').classList.contains('hidden') }));
check('HUD shows stage, outposts, K.O. panel and objective arrow', hud.top.includes('STAGE 1') && hud.sub.includes('0/2') && hud.panel && hud.arrow, JSON.stringify(hud));
if (prefix) await page.screenshot({ path: `${prefix}-start.png` });

// ---- they come for the player and hurt it ----
await wait(9000);
s = await st();
check('standing still: soldiers reach the player and hit it', s.player.damageTaken > 0, `taken ${s.player.damageTaken.toFixed(0)}`);

// ---- fighting kills them ----
await dbg('bot', true, 0.7); await wait(7000);
s = await st();
check('fighting back racks up K.O.s', s.kills >= 10, `kills ${s.kills}`);
const koText = await page.evaluate(() => +document.getElementById('ko-num').textContent);
check('K.O. counter follows', Math.abs(koText - s.kills) <= 6, `${koText} vs ${s.kills}`);
check('frame rate holds with a crowd', s.fps >= 50, `fps ${s.fps.toFixed(0)} alive ${s.campaign.horde.alive}`);
if (prefix) await page.screenshot({ path: `${prefix}-fight.png` });
await dbg('bot', false);

// ---- pickups and gear (soldiers cleared out of the way first) ----
const take = async (type, n = 1) => { for (let i = 0; i < n; i++) { await dbg('give', type); await wait(1300); } return st(); };
const before = await st();
s = await take('armor');
check('armor plate: level up, more health, less damage taken', s.campaign.gear.armor === before.campaign.gear.armor + 1 && near(s.hpMax, before.hpMax + 25, 0.5) && s.upgrades.armor < before.upgrades.armor, `${s.campaign.gear.armor} hpMax ${s.hpMax} mult ${s.upgrades.armor.toFixed(3)}`);
const r0 = s.campaign.gear.rifle;
s = await take('rifle', 4 - Math.min(4, r0));
check('rifle cores: damage up, burst fire at level 4', s.campaign.gear.rifle >= 4 && near(s.upgrades.rifleDmg, 1 + s.campaign.gear.rifle * 0.15) && s.upgrades.burst === true, `Lv ${s.campaign.gear.rifle} x${s.upgrades.rifleDmg}`);
const c0 = s.campaign.gear.cannon, b0 = s.campaign.gear.saber;
s = await take('cannon'); s = await take('saber');
check('cannon and saber cores level their weapons', s.campaign.gear.cannon === c0 + 1 && s.campaign.gear.saber === b0 + 1 && s.upgrades.bazookaDmg > 1 && s.upgrades.saberDmg > 1 && s.upgrades.saberRange > 1);
await dbg('setHp', 100); await wait(100);
s = await take('repair');
check('repair kit heals', s.player.hp > 150, `hp ${s.player.hp.toFixed(0)}`);
await dbg('setHp', 9999); await page.evaluate(() => { const d = window.__dbg; d.setHp(d.state().hpMax); });
const pk0 = (await st()).campaign.pickups.length;
await dbg('give', 'repair'); await wait(1500);
s = await st();
check('repair kit is left on the ground at full health', s.campaign.pickups.filter((p) => p.type === 'repair').length >= 1, `pickups ${pk0} -> ${s.campaign.pickups.length}`);
await dbg('set', { ult: 10, overload: 0 });
s = await take('energy');
check('energy cell charges Overload', s.player.ult >= 40, `ult ${s.player.ult.toFixed(0)}`);
s = await take('fury');
check('Fury doubles damage for a while', s.upgrades.power === 2 && s.campaign.fury > 15);
const feed = await page.evaluate(() => document.getElementById('gear-text').textContent);
check('gear levels shown on the HUD', /ARMOR \d/.test(feed) && /RIFLE \d/.test(feed), feed);

// ---- outposts: guard -> captain -> capture ----
await dbg('skip', 'captain'); await wait(600);
s = await st();
check('captains come out when the guard is cut down', s.enemies === 2 && s.campaign.outposts.every((o) => o.captain >= 0), `enemies ${s.enemies}`);
check('captain health on the boss bar', await page.evaluate(() => !document.getElementById('boss-bar').classList.contains('hidden') && document.getElementById('boss-name').textContent === 'CAPTAIN'));
await dbg('nearEnemy', 5); await dbg('setEnemyHp', 60);
await page.evaluate(() => { const d = window.__dbg; d.bot(true, 0.7); });
const captured = await until(() => window.__dbg.state().campaign.outposts.every((o) => o.captured), 40000);
check('beating the captains takes the outposts', captured);
s = await st();
check('area secured: the survivors rout', s.campaign.phase === 'secured' || s.campaign.phase === 'boss', s.campaign.phase);
check('boss arrives after the outposts fall', await until(() => document.getElementById('boss-name').textContent === 'LEVIATHAN', 15000));
if (prefix) { await wait(2500); await page.screenshot({ path: `${prefix}-boss.png` }); }
const gearEnd = (await st()).campaign.gear;

// ---- stage clear, save, next stage carries the gear ----
await dbg('bot', false);
await killBoss();
check('boss down -> STAGE CLEARED screen', await until(() => window.__dbg.state().state === 'stage', 30000));
const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('gundam-arena.campaign')));
check('progress saved: next stage and gear', saved?.stage === 1 && saved.gear.rifle === gearEnd.rifle && saved.gear.armor === gearEnd.armor, JSON.stringify(saved));
const stageScreen = await page.evaluate(() => ({ title: document.getElementById('stage-title').textContent, next: document.getElementById('stage-next').textContent, stats: document.getElementById('stage-stats').textContent }));
check('stage screen names the next stage and lists gear', stageScreen.title.includes('STAGE 1') && stageScreen.next.includes('BROKEN SKYLINE') && stageScreen.stats.includes('K.O.'), JSON.stringify(stageScreen).slice(0, 160));
if (prefix) await page.screenshot({ path: `${prefix}-stage.png` });
await page.click('#btn-stage-next'); await wait(1500);
s = await st();
check('stage 2: three outposts, gear carried, health topped up', s.state === 'playing' && s.campaign.stage === 1 && s.campaign.outposts.length === 3 && s.campaign.gear.rifle === gearEnd.rifle && near(s.player.hp, s.hpMax, 1) && near(s.hpMax, 400 + 25 * gearEnd.armor, 1), `stage ${s.campaign.stage} hp ${s.player.hp}/${s.hpMax}`);
check('stage 2 fields brutes too', await until(() => window.__dbg.state().campaign.horde.kinds[2] > 0, 15000));

// ---- death -> retry the stage with the gear it began with ----
await take('saber');
await dbg('setHp', 0);
check('destroyed -> game over naming the stage', (await until(() => window.__dbg.state().state === 'gameover', 8000)) && (await page.evaluate(() => document.getElementById('gameover-text').textContent)).includes('Stage 2'));
await page.click('#btn-again-lose'); await wait(1500);
s = await st();
check('retry restarts stage 2 with the saved gear', s.state === 'playing' && s.campaign.stage === 1 && s.campaign.gear.saber === gearEnd.saber, JSON.stringify(s.campaign.gear));

// ---- continue / new campaign from the hangar ----
await page.keyboard.press('Escape'); await wait(400);
if ((await st()).state !== 'paused') await page.evaluate(() => document.exitPointerLock?.());
await wait(300);
await page.evaluate(() => document.getElementById('btn-quit').click()); await wait(400);
const cont = await page.evaluate(() => ({ text: document.getElementById('btn-campaign').textContent, fresh: !document.getElementById('btn-campaign-new').classList.contains('hidden') }));
check('hangar offers CONTINUE at stage 2 and NEW CAMPAIGN', cont.text.includes('STAGE 2') && cont.fresh, JSON.stringify(cont));
await page.click('#btn-campaign-new'); await wait(1500);
s = await st();
check('NEW CAMPAIGN starts over with bare gear', s.campaign.stage === 0 && s.campaign.gear.rifle === 0 && s.campaign.gear.armor === 0 && s.hpMax === 400);

// ---- last stage ends the campaign ----
await dbg('campaignReset', 3); await dbg('start', 'campaign', 'normal'); await wait(1200);
s = await st();
check('stage 4: four outposts, TYPHON waiting', s.campaign.stage === 3 && s.campaign.outposts.length === 4);
await dbg('skip', 'boss');
check('final boss is TYPHON', await until(() => document.getElementById('boss-name').textContent === 'TYPHON', 15000));
await wait(500);
await killBoss();
check('campaign complete screen', (await until(() => window.__dbg.state().state === 'victory', 30000)) && (await page.evaluate(() => document.getElementById('score-text').textContent)).includes('CAMPAIGN COMPLETE'));
check('finished campaign clears the save', (await page.evaluate(() => localStorage.getItem('gundam-arena.campaign'))) === null);

// ---- the other modes are untouched ----
await dbg('start', 'boss', 'normal', 'typhon', 'kestrel'); await wait(1200);
s = await st();
check('boss mode: no campaign HUD, plain gear', s.mode === 'boss' && s.campaign === null && s.upgrades.rifleDmg === 1 && s.upgrades.armor === 1 && (await page.evaluate(() => document.getElementById('campaign-panel').classList.contains('hidden'))));

// ---- translation ----
await page.goto('http://localhost:5199/?lang=ja#debug'); await page.waitForFunction(() => window.__dbg);
await dbg('campaignReset', 0); await dbg('start', 'campaign', 'normal'); await wait(1200);
const ja = await page.evaluate(() => document.getElementById('wave-text').textContent + '|' + document.getElementById('gear-text').textContent);
check('Japanese: stage line and gear translated', ja.includes('ステージ') && ja.includes('装甲'), ja);
check('no console errors (desktop)', errors.length === 0, errors.slice(0, 3).join(' | '));
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 8000))]);

// ---- phone: startable by touch, campaign HUD clear of the controls ----
const b2 = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--ignore-gpu-blocklist', '--mute-audio'] });
for (const [label, w, h] of [['portrait', 390, 844], ['landscape', 844, 390]]) {
  const ctx = await b2.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  await p.goto('http://localhost:5199/#debug'); await p.waitForFunction(() => window.__dbg);
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForFunction(() => window.__dbg);
  const hit = (sel) => p.evaluate((sel) => { const e = document.querySelector(sel); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); const x = r.x + r.width / 2, y = r.y + r.height / 2; const top = document.elementFromPoint(x, y); return { ok: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && (top === e || e.contains(top)), x, y }; }, sel);
  let q = await hit('#btn-start'); await p.touchscreen.tap(q.x, q.y); await p.waitForTimeout(400);
  q = await hit('#btn-campaign');
  check(`[${label}] CAMPAIGN reachable by a finger`, q.ok, JSON.stringify(q));
  await p.touchscreen.tap(q.x, q.y); await p.waitForTimeout(3000);
  let ps = await p.evaluate(() => window.__dbg.state());
  check(`[${label}] campaign starts from a tap`, ps.state === 'playing' && ps.mode === 'campaign', ps.state);
  await p.evaluate(() => { window.__dbg.give('armor'); window.__dbg.give('rifle'); window.__dbg.skip('captain'); }); await p.waitForTimeout(1200);
  const overlaps = await p.evaluate(() => {
    const rect = (sel) => { const e = document.querySelector(sel); if (!e || e.classList.contains('hidden')) return null; const r = e.getBoundingClientRect(); return r.width && r.height ? r : null; };
    const mine = ['#ko-count', '#gear-text', '#pickup-feed', '#objective', '#wave-text', '#enemy-text'];
    const others = ['#tbtn-pause', '#tbtn-fire', '#tbtn-dash', '#tbtn-saber', '#tbtn-bazooka', '#tbtn-lock', '#tbtn-vent', '#slots', '#vitals', '#boss-bar', '#touch-stick', ...mine];
    const bad = [];
    for (const a of mine) for (const b of others) {
      if (a === b) continue;
      const ra = rect(a), rb = rect(b);
      if (!ra || !rb) continue;
      if (ra.left < rb.right - 1 && rb.left < ra.right - 1 && ra.top < rb.bottom - 1 && rb.top < ra.bottom - 1) bad.push(`${a} x ${b} [${Math.round(ra.top)}-${Math.round(ra.bottom)} vs ${Math.round(rb.top)}-${Math.round(rb.bottom)}]`);
      if (ra.left < -1 || ra.right > innerWidth + 1) bad.push(`${a} off screen`);
    }
    return [...new Set(bad)];
  });
  check(`[${label}] campaign HUD overlaps nothing`, overlaps.length === 0, overlaps.join(', '));
  await p.evaluate(() => window.__dbg.bot(true, 0.7)); await p.waitForTimeout(6000);
  ps = await p.evaluate(() => window.__dbg.state());
  check(`[${label}] playable frame rate with the crowd`, ps.fps >= 28 && ps.kills > 3, `fps ${ps.fps.toFixed(0)} kills ${ps.kills} tier ${ps.tier}`);
  if (prefix) await p.screenshot({ path: `${prefix}-phone-${label}.png` });
  check(`[${label}] no page errors`, errs.length === 0, errs.join(' | '));
  await ctx.close();
}
await Promise.race([b2.close(), new Promise((r) => setTimeout(r, 8000))]);
console.log(fail === 0 ? `ALL ${pass} PASS` : `${fail} FAILED of ${pass + fail}`);
process.exit(fail ? 1 : 0);
