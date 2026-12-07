// New bosses and suits.  node tools/checks/v3.mjs [shot-prefix]
import { open } from './lib.mjs';
const prefix = process.argv[2] ?? '';
const { page, check, st, done, wait } = await open('', { size: [1280, 720] });
const B = async () => (await st()).boss;
const until = async (fn, ms = 20000) => { const t0 = Date.now(); for (;;) { const b = await B(); if (b && fn(b)) return b; if (Date.now() - t0 > ms) return null; await wait(100); } };
const start = (boss, suit = 'kestrel') => page.evaluate(([b, s]) => { window.__dbg.start('boss', 'normal', b, s); window.__dbg.setHp(1e7); window.__dbg.speed(3); }, [boss, suit]);

// ---- hangar ----
await page.click('#btn-start'); await wait(300);
const cards = await page.evaluate(() => [...document.querySelectorAll('.boss-card')].map((c) => ({ name: c.querySelector('.card-title').textContent, locked: c.classList.contains('locked') })));
check('four bosses open', cards.length === 4 && cards.every((c) => !c.locked), cards.map((c) => c.name).join(','));
check('three suits offered', (await page.locator('.suit-btn').count()) === 3);
await page.click('.suit-btn[data-suit="wisp"]'); await wait(200);
check('suit pick shows its description', /four fast dashes/.test(await page.textContent('#suit-desc')));
if (prefix) await page.screenshot({ path: `${prefix}-hangar.png` });
await page.reload(); await page.waitForFunction(() => window.__dbg); await page.click('#btn-start'); await wait(300);
check('suit choice survives a reload', await page.evaluate(() => document.querySelector('.suit-btn.active')?.dataset.suit === 'wisp'));
await page.click('.boss-card[data-boss="seraph"]'); await wait(150); await page.click('#btn-launch'); await wait(1500);
let s = await st();
check('launch starts the picked boss in the picked suit', s.boss && s.boss.hpMax === 48000 && Math.round(s.player.hp) === 272 && Math.round(s.player.dash) === 4, `${s.boss?.hpMax} hp=${s.player.hp} dash=${s.player.dash}`);
check('pilot name follows the suit', (await page.textContent('#pilot-name')) === 'WISP');

// ---- suits change the numbers ----
await page.evaluate(() => window.__dbg.start('boss', 'normal', 'typhon', 'bastion')); await wait(600); s = await st();
check('BASTION: 600 hp, 2 dashes', Math.round(s.player.hp) === 600 && Math.round(s.player.dash) === 2, `${s.player.hp} ${s.player.dash}`);
await page.evaluate(() => window.__dbg.start('boss', 'normal', 'typhon', 'kestrel')); await wait(600); s = await st();
check('KESTREL unchanged: 400 hp, 3 dashes', Math.round(s.player.hp) === 400 && Math.round(s.player.dash) === 3, `${s.player.hp} ${s.player.dash}`);
check('TYPHON still loads', s.boss && s.boss.hpMax === 45000);

// ---- SERAPH ----
await start('seraph'); await wait(1200);
let b = await B();
check('SERAPH: flying, 4 wings + core, lock picked up', b.height > 15 && b.wings === 4 && b.parts.length === 5 && (await st()).player.lock >= 0, `h=${b.height?.toFixed(0)}`);
check('SERAPH: core barely scratched under the halo field', (await page.evaluate(() => window.__dbg.hitPart('core', 0, 1000, 0))) < 500);
await page.evaluate(() => { window.__dbg.hitPart('wing', 0, 5000, 1); window.__dbg.hitPart('wing', 1, 5000, 1); });
b = await until((x) => x.action === 'crash' && x.height < 8);
check('SERAPH: two wings broken brings it down, core exposed', !!b && b.exposed && b.wings === 2, b ? `h=${b.height.toFixed(1)}` : 'never crashed');
check('SERAPH: exposed core takes more than the hit', (await page.evaluate(() => window.__dbg.hitPart('core', 0, 1000, 0))) > 1500);
if (prefix) await page.screenshot({ path: `${prefix}-seraph-down.png` });
b = await until((x) => x.action === 'idle' && x.wings === 4);
check('SERAPH: regrows wings and takes off', !!b);
await page.evaluate(() => window.__dbg.bossHp(0.6));
b = await until((x) => x.action === 'wheel');
check('SERAPH: phase 2 spins the wheel', !!b && b.phase === 2);
if (prefix) await page.screenshot({ path: `${prefix}-seraph-wheel.png` });
await page.evaluate(() => window.__dbg.bossHp(0.25));
b = await until((x) => x.action === 'grounded', 40000);
check('SERAPH: phase 3 dive ends stunned on the ground', !!b && b.phase === 3 && b.shock >= 0, b ? `shock=${b.shock}` : 'never dived');

// ---- LEVIATHAN ----
await start('leviathan');
b = await until((x) => x.action === 'breachWarn');
check('LEVIATHAN: tunnels to the player and marks a breach', !!b);
b = await until((x) => x.action === 'breach' && x.headY > 8);
check('LEVIATHAN: breaches high out of the sand', !!b, b ? `headY=${b.headY.toFixed(0)}` : '');
if (prefix) await page.screenshot({ path: `${prefix}-leviathan-breach.png` });
const reactorHidden = (x) => x.parts.find((p) => p.kind === 'reactor').hidden;
check('LEVIATHAN: reactor buried during the hunt', reactorHidden(await B()));
await page.evaluate(() => window.__dbg.hitPart('maw', 0, 5000, 1));
b = await until((x) => x.action === 'stunned' && x.tailUp > 0.8);
check('LEVIATHAN: broken maw stuns it and raises the reactor', !!b && !reactorHidden(b));
if (prefix) await page.screenshot({ path: `${prefix}-leviathan-stunned.png` });
b = await until((x) => x.action === 'burrow' && x.parts.some((p) => p.kind === 'maw'), 30000);
check('LEVIATHAN: recovers with a new maw', !!b);
await page.evaluate(() => window.__dbg.bossHp(0.55));
b = await until((x) => x.action === 'surface' && x.mortars > 0, 60000);
check('LEVIATHAN: phase 2 surfaces and lobs mortars', !!b && b.phase === 2);
if (prefix) await page.screenshot({ path: `${prefix}-leviathan-surface.png` });

// ---- ECLIPSE ----
await start('eclipse');
b = await until((x) => x.action === 'lungeWarn');
check('ECLIPSE: telegraphs a lunge', !!b && b.hints.deflectIn > 0);
const hp0 = (await B()).hp;
await page.evaluate(() => window.__dbg.set({ shieldPerfect: 999 }));
b = await until((x) => x.action === 'stagger', 40000);
check('ECLIPSE: a perfect deflect staggers it and hurts', !!b && b.hp < hp0 - 500, b ? `-${Math.round(hp0 - b.hp)}` : 'never staggered');
await page.evaluate(() => window.__dbg.set({ shieldPerfect: 0 }));
await page.evaluate(() => window.__dbg.bossHp(0.3));
b = await until((x) => x.decoys === 2, 40000);
check('ECLIPSE: phase 3 splits into two decoys', !!b && b.phase === 3 && b.parts.length === 3);
if (prefix) await page.screenshot({ path: `${prefix}-eclipse-mirror.png` });
const hp1 = (await B()).hp;
await page.evaluate(() => window.__dbg.hitPart('decoy', 0, 5000, 0)); await wait(200);
b = await B();
check('ECLIPSE: a popped decoy costs the real one nothing', b.decoys === 1 && Math.abs(b.hp - hp1) < 1, `${b.decoys} ${Math.round(hp1 - b.hp)}`);

// ---- kill, result, best time under the boss's own id ----
await page.evaluate(() => { window.__dbg.bossHp(0.0001); window.__dbg.hitPart('body', 0, 99999, 0); });
await page.waitForFunction(() => window.__dbg.state().state === 'result', null, { timeout: 30000 }).catch(() => {});
check('ECLIPSE: destroyed, result screen', (await st()).state === 'result' && /ECLIPSE/.test(await page.textContent('#result-title')));
const best = await page.evaluate(() => Object.entries(localStorage).filter(([k]) => /best/i.test(k)).map(([, v]) => v).join(''));
check('best time filed under eclipse', /eclipse/.test(best), best.slice(0, 80));

// ---- translated ----
await page.goto('http://localhost:5199/?lang=ja#debug'); await page.waitForFunction(() => window.__dbg); await page.click('#btn-start'); await wait(300);
const ja = await page.textContent('#boss-cards');
check('boss cards and suits translated', /サンドワーム/.test(ja) && /ライバル/.test(ja) && /迎撃型/.test(await page.textContent('#suit-cards')));
await done();
