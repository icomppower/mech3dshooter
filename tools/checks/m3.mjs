import { open } from './lib.mjs';
const out = process.argv[2];
const { page, check, st, done, wait } = await open('?q=high');
const D = () => page.evaluate(() => window.__dbg.state());
const until = async (fn, ms = 40000, step = 100) => { const t0 = Date.now(); for (;;) { const s = await D(); if (fn(s)) return s; if (Date.now() - t0 > ms) return null; await wait(step); } };
const safe = () => page.evaluate(() => window.__dbg.setHp(99999));
await page.click('#btn-start');
await page.click('.diff-btn[data-difficulty="hard"]');
await page.click('#btn-launch'); await wait(2500);
let s = await D();
const kinds = (s) => s.boss.parts.reduce((m, p) => (m[p.kind] = (m[p.kind] ?? 0) + 1, m), {});
check('boss fight starts', s.state === 'playing' && s.mode === 'boss' && s.boss.phase === 1 && s.difficulty.id === 'hard');
check('weak points present', JSON.stringify(kinds(s)) === JSON.stringify({ core: 1, hull: 1, turret: 6, knee: 4, gen: 2 }), JSON.stringify(kinds(s)));
check('boss bar on HUD', await page.evaluate(() => !document.getElementById('boss-bar').classList.contains('hidden') && document.getElementById('boss-name').textContent === 'TYPHON'));
await safe();
// lock cycles weak points: core first, then turrets
await page.keyboard.press('KeyE'); await wait(120); const l1 = await page.textContent('#lock-label');
await page.keyboard.press('KeyE'); await wait(120); const l2 = await page.textContent('#lock-label');
check('lock-on cycles weak points', l1.startsWith('CORE') && l2.startsWith('TURRET'), `${l1} -> ${l2}`);
// it walks: feet step, body advances
const z0 = s.boss.z; s = await until((s) => s.boss.feet.some((f) => f.stepping), 15000);
check('legs step', !!s);
// damage multipliers on the core: shelled vs exposed
let d = await page.evaluate(() => window.__dbg.hitPart('core', 0, 100, 0));
check('shelled core resists (x0.35)', Math.abs(d - 35) < 0.01, String(d));
d = await page.evaluate(() => window.__dbg.hitPart('hull', 0, 100, 0));
check('hull x0.6', Math.abs(d - 60) < 0.01, String(d));
// mega-beam sweep: telegraph, then the beam; standing in it hurts; core exposed after
s = await until((s) => s.boss.action === 'sweepWarn', 30000);
check('sweep telegraph starts', !!s);
await page.screenshot({ path: `${out}-warn.png` });
const tWarn = s ? s.elapsed : 0;
s = await until((s) => s.boss.action === 'sweep', 6000, 30);
check('telegraph lasts ~2 s', !!s && s.elapsed - tWarn > 1.6 && s.elapsed - tWarn < 2.6, s ? (s.elapsed - tWarn).toFixed(2) : '');
check('boss advanced', Math.abs(s.boss.z - z0) > 3, (s.boss.z - z0).toFixed(1));
const taken0 = s.player.damageTaken;
// put the player in the middle of the sweep arc on the ground
await page.evaluate(() => { const b = window.__dbg.state().boss; window.__dbg.teleport(b.x + Math.sin(b.yaw) * 70, b.z + Math.cos(b.yaw) * 70); });
s = await until((s) => s.boss.action === 'idle', 6000);
check('sweep hits a grounded player (130 + stray turret fire)', s && s.player.damageTaken - taken0 >= 130 && s.player.damageTaken - taken0 < 520, s ? (s.player.damageTaken - taken0).toFixed(0) : '');
await wait(1200); s = await D();
check('core exposed after the sweep', s && s.boss.exposed && s.boss.shellOpen > 0.4, s ? s.boss.shellOpen.toFixed(2) : '');
d = await page.evaluate(() => window.__dbg.hitPart('core', 0, 100, 0));
check('exposed core x2', Math.abs(d - 200) < 0.01, String(d));
await wait(1500); await page.screenshot({ path: `${out}-exposed.png` });
// knee plates: explosive x2, two broken = knockdown, then they come back
d = await page.evaluate(() => window.__dbg.hitPart('knee', 0, 100, 1));
check('explosive vs plate x2', Math.abs(d - 200) < 0.01, String(d));
await page.evaluate(() => { window.__dbg.hitPart('knee', 0, 400, 1); window.__dbg.hitPart('knee', 1, 400, 1); });
await wait(1500); s = await D();
check('two knees down = knockdown', s.boss.action === 'knockdown' && s.boss.knees === 2 && s.boss.exposed && s.boss.height < 24, `${s.boss.action} h=${s.boss.height.toFixed(1)}`);
await page.screenshot({ path: `${out}-knockdown.png` });
s = await until((s) => s.boss.action !== 'knockdown', 9000);
await wait(600); s = await D();
check('gets back up with fresh plates', s.boss.knees === 4 && s.boss.kneesBroken === 0, `knees=${s.boss.knees}`);
// turret can be destroyed
await page.evaluate(() => window.__dbg.hitPart('turret', 0, 400, 0)); s = await D();
check('turret destroyed', s.boss.turrets === 5);
// phase 2: barrier, drones, beams do nothing, explosives do
await page.evaluate(() => window.__dbg.bossHp(0.64)); await wait(400); s = await D(); await safe();
check('phase 2: barrier up + 6 drones', s.boss.phase === 2 && s.boss.barrierUp && s.enemies === 6, `ph=${s.boss.phase} drones=${s.enemies}`);
d = await page.evaluate(() => window.__dbg.hitPart('hull', 0, 100, 0));
const d2 = await page.evaluate(() => window.__dbg.hitPart('hull', 0, 100, 1));
check('barrier: beams 0, explosives pass', d === 0 && d2 === 60, `${d} / ${d2}`);
await wait(1200); await page.screenshot({ path: `${out}-barrier.png` });
s = await until((s) => s.boss.ringRadius >= 0, 25000, 50);
check('stomp shockwave ring', !!s);
await page.evaluate(() => { window.__dbg.hitPart('gen', 0, 600, 1); window.__dbg.hitPart('gen', 1, 600, 1); });
await wait(300); s = await D();
check('both generators down = barrier down + stagger', !s.boss.barrierUp && s.boss.gens === 0 && s.boss.action === 'stagger', s.boss.action);
// phase 3: shell open, charged shot; cover and perfect deflect both stop it
await page.evaluate(() => { window.__dbg.killEnemies(); window.__dbg.bossHp(0.29); }); await wait(2500); s = await D(); await safe();
check('phase 3: core exposed, shell opening', s.boss.phase === 3 && s.boss.exposed && s.boss.shellOpen > 0.5, s.boss.shellOpen.toFixed(2));
await page.screenshot({ path: `${out}-phase3.png` });
s = await until((s) => s.boss.action === 'chargeWarn', 30000);
check('charged shot telegraph', !!s);
let t0 = s.player.damageTaken;
s = await until((s) => s.boss.action !== 'chargeWarn', 8000, 30);
await wait(200); s = await D();
check('charged shot hits in the open (240 + stray fire)', s.player.damageTaken - t0 >= 235 && s.player.damageTaken - t0 < 600, (s.player.damageTaken - t0).toFixed(0));
await page.screenshot({ path: `${out}-charged.png` });
// cover: stand behind the control tower
s = await until((s) => s.boss.action === 'chargeWarn', 40000);
await page.evaluate(() => { const b = window.__dbg.state().boss; const tx = 82, tz = -62; const dx = tx - b.x, dz = tz - b.z, l = Math.hypot(dx, dz); window.__dbg.teleport(tx + dx / l * 9, tz + dz / l * 9); });
t0 = (await D()).player.damageTaken;
await until((s) => s.boss.action !== 'chargeWarn', 8000, 30); await wait(200); s = await D();
check('ruins block the charged shot', s.player.damageTaken - t0 < 60, (s.player.damageTaken - t0).toFixed(0));
// perfect deflect returns it
s = await until((s) => s.boss.action === 'chargeWarn', 40000);
await page.evaluate(() => { const b = window.__dbg.state().boss; window.__dbg.teleport(b.x + Math.sin(b.yaw) * 60, b.z + Math.cos(b.yaw) * 60); });
await wait(1500);
const hp0 = (await D()).boss.hp; t0 = (await D()).player.damageTaken;
await page.evaluate(() => window.__dbg.set({ shieldPerfect: 4, shieldUp: 4 }));
await until((s) => s.boss.action !== 'chargeWarn', 8000, 30); await wait(200); s = await D();
check('perfect deflect: no damage, boss takes 1500', s.player.damageTaken - t0 < 60 && hp0 - s.boss.hp >= 1500, `taken=${(s.player.damageTaken - t0).toFixed(0)} boss=-${(hp0 - s.boss.hp).toFixed(0)}`);
// kill -> result screen with a grade and best time
await page.evaluate(() => { window.__dbg.bossHp(0.0005); window.__dbg.hitPart('core', 0, 500, 0); });
s = await D(); check('boss dies', s.boss.dead);
await wait(2600); await page.screenshot({ path: `${out}-death.png` });
s = await until((s) => s.state === 'result', 8000);
check('result screen', !!s);
const grade = await page.textContent('#result-grade'); const stats = await page.textContent('#result-stats');
check('grade + stats shown', 'SABC'.includes(grade) && stats.includes('HARD') && stats.includes('NEW BEST'), `${grade} | ${stats.slice(0, 80)}`);
await page.screenshot({ path: `${out}-result.png` });
await page.click('#btn-result-hangar');
const best = await page.textContent('#best-time');
check("best time on the hangar card", /BEST TIME \(HARD\): \d+:\d\d/.test(best), best);
// difficulty multipliers
await page.click('.diff-btn[data-difficulty="easy"]'); await page.click('#btn-launch'); await wait(2000); s = await D();
check('easy: boss -50%, player +40%, longer telegraphs', s.difficulty.bossDamage === 0.5 && s.difficulty.playerDamage === 1.4 && s.difficulty.telegraph === 1.4);
d = await page.evaluate(() => window.__dbg.hitPart('hull', 0, 100, 0));
check('easy damage applied', Math.abs(d - 84) < 0.01, String(d));
await done();
