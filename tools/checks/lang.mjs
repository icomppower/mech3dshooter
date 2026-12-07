// Languages and key binding.  node tools/checks/lang.mjs [shot-prefix]
import { open } from './lib.mjs';
const prefix = process.argv[2] ?? '';
const { page, check, st, done, wait } = await open();
const text = (sel) => page.evaluate((s) => document.querySelector(s)?.textContent ?? null, sel);
// any data-i18n element still showing its English source text
const untranslated = () => page.evaluate(() => [...document.querySelectorAll('[data-i18n]')].filter((e) => e.textContent === e.dataset.i18n && /[A-Za-z]{3}/.test(e.textContent)).map((e) => e.textContent.trim()));

check('starts in English', (await text('#btn-start')) === 'SORTIE');
check('three language buttons on the title', (await page.locator('#screen-title .lang-btn').count()) === 3);
for (const [id, sortie] of [['zh', '出擊'], ['ja', '出撃']]) {
  await page.click(`#screen-title .lang-btn[data-lang="${id}"]`);
  await wait(150);
  check(`${id}: title switches`, (await text('#btn-start')) === sortie, await text('#btn-start'));
  const left = await untranslated();
  check(`${id}: no static text left in English`, left.length === 0, left.join(' | '));
  check(`${id}: controls list translated`, !/[A-Za-z]{4}/.test((await text('#title-controls .ctrl-desc')) ?? 'xxxx'), await text('#title-controls .ctrl-desc'));
  if (prefix) await page.screenshot({ path: `${prefix}-${id}-title.png` });
}
await page.reload();
await page.waitForFunction(() => window.__dbg);
check('language survives a reload', (await text('#btn-start')) === '出撃');

// key binding from the title screen
await page.click('#btn-title-controls');
await wait(200);
check('CONTROLS opens the binding screen', (await st()).state === 'loadout');
if (prefix) await page.screenshot({ path: `${prefix}-ja-loadout.png` });
check('binding rows are translated', !/[A-Za-z]{4}/.test((await text('#loadout-keys .key-row span')) ?? 'xxxx'), await text('#loadout-keys .key-row span'));
await page.click('.key-btn[data-action="bazooka"]');
await page.keyboard.press('f');
await wait(150);
check('bazooka rebound to F', (await text('.key-btn[data-action="bazooka"]')) === 'F', await text('.key-btn[data-action="bazooka"]'));
await page.click('#btn-loadout-close');
await wait(150);
const grid = await text('#title-controls');
check('title controls list shows the new key', (await st()).state === 'title' && /F\S*バズーカ/.test(grid), grid);
await page.reload();
await page.waitForFunction(() => window.__dbg);
check('binding survives a reload', /F\S*バズーカ/.test(await text('#title-controls')));

// the rebound key works in a fight, and combat text is translated
await page.click('#btn-start');
await wait(300);
if (prefix) await page.screenshot({ path: `${prefix}-ja-hangar.png` });
check('hangar translated', (await text('#btn-launch')) === '発進' && /歩く要塞/.test(await text('#boss-cards')));
await page.click('#btn-launch');
await wait(4500);
let s = await st();
check('fight starts', s.state === 'playing');
check('boss status translated', /フェーズ/.test(await text('#boss-status')), await text('#boss-status'));
await page.keyboard.press('e');
await wait(200);
check('lock label translated', /[^\x00-\x7f]/.test(await text('#lock-label')), await text('#lock-label'));
await page.keyboard.press('f');
await wait(250);
s = await st();
check('F fires the bazooka', s.player.heat > 0, `heat ${s.player.heat.toFixed(0)}`);
if (prefix) await page.screenshot({ path: `${prefix}-ja-fight.png` });

// switch language from the pause menu, mid-fight
await page.evaluate(() => document.exitPointerLock());
await wait(400);
check('paused', (await st()).state === 'paused' && (await text('#btn-resume')) === '再開');
await page.click('#screen-pause .lang-btn[data-lang="en"]');
await wait(150);
check('pause menu switches back to English', (await text('#btn-resume')) === 'RESUME');
check('fight survives the switch', (await st()).state === 'paused' && (await st()).boss.hp > 0);
await page.click('#btn-resume');
await wait(600);
check('HUD back in English', /PHASE/.test(await text('#boss-status')), await text('#boss-status'));
await done();
