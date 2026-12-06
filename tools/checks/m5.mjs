import { open } from './lib.mjs';
const out = process.argv[2];
const { page, check, st, done, wait } = await open('?q=high');
const D = () => page.evaluate(() => window.__dbg.state());
await page.screenshot({ path: `${out}-title.png` });
await page.click('#btn-start'); await wait(300);
let s = await D();
check('title -> hangar', s.state === 'hangar');
const cards = await page.evaluate(() => [...document.querySelectorAll('.boss-card')].map((c) => ({ name: c.querySelector('.card-title').textContent, locked: c.classList.contains('locked'), disabled: c.disabled })));
check('TYPHON open + 3 CLASSIFIED locked', cards.length === 4 && cards[0].name === 'TYPHON' && !cards[0].locked && cards.slice(1).every((c) => c.name === 'CLASSIFIED' && c.locked && c.disabled), JSON.stringify(cards.map((c) => c.name)));
check('three difficulties', (await page.locator('.diff-btn').count()) === 3);
await page.click('.diff-btn[data-difficulty="easy"]');
check('difficulty selectable', await page.evaluate(() => document.querySelector('.diff-btn[data-difficulty="easy"]').classList.contains('active')));
await page.screenshot({ path: `${out}-hangar.png` });
// locked card cannot be launched: clicking does nothing
await page.locator('.boss-card.locked').first().click({ force: true }).catch(() => {});
check('locked card stays locked', (await D()).state === 'hangar');
// boss run -> result -> best time saved per difficulty
await page.click('#btn-launch'); await wait(2200);
s = await D(); check('launch starts the boss fight on Easy', s.mode === 'boss' && s.difficulty.id === 'easy');
// trailer mode: F9 frees the camera and hides the HUD, F10 slows time
const cam0 = await page.evaluate(() => window.__dbg.game.scene.camera.position.toArray());
await page.keyboard.press('F9'); await wait(200);
check('F9 hides the HUD', await page.evaluate(() => document.getElementById('hud').classList.contains('hidden')));
await page.keyboard.down('KeyW'); await wait(900); await page.keyboard.up('KeyW');
const cam1 = await page.evaluate(() => window.__dbg.game.scene.camera.position.toArray());
const p1 = (await D()).player;
check('F9 free camera flies, suit stays put', Math.hypot(cam1[0] - cam0[0], cam1[2] - cam0[2]) > 8 && Math.hypot(p1.x, p1.z - 70) < 3, `cam moved ${Math.hypot(cam1[0] - cam0[0], cam1[2] - cam0[2]).toFixed(1)}`);
const e0 = (await D()).elapsed; await wait(1000); const e1 = (await D()).elapsed;
await page.keyboard.press('F10'); await wait(100);
const e2 = (await D()).elapsed; await wait(1000); const e3 = (await D()).elapsed;
check('F10 slow motion', (e3 - e2) < (e1 - e0) * 0.4 && e3 > e2, `${(e1 - e0).toFixed(2)}s/s -> ${(e3 - e2).toFixed(2)}s/s`);
await page.screenshot({ path: `${out}-trailer.png` });
await page.keyboard.press('F10'); await page.keyboard.press('F9'); await wait(200);
check('HUD back after F9', await page.evaluate(() => !document.getElementById('hud').classList.contains('hidden')));
await page.evaluate(() => { window.__dbg.setHp(99999); window.__dbg.bossHp(0.0005); window.__dbg.hitPart('core', 0, 500, 0); });
for (let i = 0; i < 80; i++) { s = await D(); if (s.state === 'result') break; await wait(100); }
check('result screen after the kill', s.state === 'result');
const stats = await page.textContent('#result-stats');
check('result: time, damage taken, grade, best', /TIME\d+:\d\d/.test(stats) && stats.includes('DAMAGE TAKEN') && stats.includes('BEST TIME') && 'SABC'.includes(await page.textContent('#result-grade')), stats.slice(0, 90));
await page.screenshot({ path: `${out}-result.png` });
await page.click('#btn-result-hangar'); await wait(200);
const easyBest = await page.textContent('.diff-btn[data-difficulty="easy"]');
const hardBest = await page.textContent('.diff-btn[data-difficulty="hard"]');
check('best time is per difficulty', /best \d+:\d\d/.test(easyBest) && hardBest.includes('best —'), `${easyBest} | ${hardBest}`);
const saved = await page.evaluate(() => localStorage.getItem('gundam-arena.best'));
check('best time in localStorage', !!saved && saved.includes('typhon') && saved.includes('easy'), saved);
// training keeps v1's wave mode
await page.click('#btn-training'); await wait(2200); s = await D();
check('Training = wave mode', s.mode === 'training' && s.enemies === 3 && (await page.textContent('#wave-text')) === 'WAVE 1/5');
await page.evaluate(() => document.exitPointerLock()); await wait(400);
check('pause on lock loss', (await D()).state === 'paused');
await page.click('#btn-quit'); await wait(200);
check('quit returns to the hangar', (await D()).state === 'hangar');
await page.screenshot({ path: `${out}-hangar2.png` });
await done();
