import { open } from './lib.mjs';
const out = process.argv[2];
const { page, check, st, done, wait } = await open('?q=high');
await page.screenshot({ path: `${out}-title.png` });
await page.click('#btn-start');
await page.screenshot({ path: `${out}-hangar.png` });
await page.click('#btn-training');
await wait(2500);
let s = await st();
check('training run started', s.state === 'playing' && s.mode === 'training' && s.enemies === 3, `${s.state} ${s.mode}`);
const keep = () => page.evaluate(() => { window.__dbg.setHp(99999); window.__dbg.setEnemyHp(1e7); });
await keep();
await page.screenshot({ path: `${out}-spawn.png` });

// quick dash: a charge is spent, i-frames granted, charges come back
await page.keyboard.down('KeyW'); await page.keyboard.press('Space'); await wait(60);
s = await st();
check('dash spends a charge + i-frames', s.player.dash < 2.2 && s.player.iframes > 0, `dash=${s.player.dash.toFixed(2)} iframes=${s.player.iframes.toFixed(2)}`);
const z0 = s.player.z; await wait(400); await page.keyboard.up('KeyW');
s = await st();
check('dash moved the suit', Math.abs(s.player.z - z0) > 6, `dz=${(s.player.z - z0).toFixed(1)}`);
await wait(2700); s = await st();
check('dash charge recharges (~2.5 s)', s.player.dash > 2.95, s.player.dash.toFixed(2));

// boost-jump: hold dash
await page.keyboard.down('Space'); await wait(1300);
s = await st();
const alt = s.player.y - s.groundAtPlayer;
check('hold = boost-jump', alt > 6 && s.player.thrusting && !s.player.grounded && s.player.boost < 80, `alt=${alt.toFixed(1)} boost=${s.player.boost.toFixed(0)}`);
await page.screenshot({ path: `${out}-hover.png` });
await page.keyboard.up('Space'); await wait(2200);
s = await st();
check('lands again', s.player.grounded && s.player.y - s.groundAtPlayer < 2.2, `alt=${(s.player.y - s.groundAtPlayer).toFixed(2)}`);

// lock + rifle
await page.keyboard.press('KeyE'); await wait(100);
s = await st();
check('lock-on acquires', s.player.lock >= 0);
let d0 = s.player.damageDealt;
await page.mouse.move(700, 400); await page.mouse.down(); await wait(900); await page.mouse.up(); await wait(900);
s = await st();
check('rifle: heat + damage', s.player.heat > 20 && s.player.damageDealt > d0, `heat=${s.player.heat.toFixed(0)} dealt=${(s.player.damageDealt - d0).toFixed(0)}`);

// bazooka
d0 = s.player.damageDealt; await page.keyboard.press('KeyQ'); await wait(2500); s = await st();
check('bazooka damage', s.player.damageDealt - d0 >= 100, (s.player.damageDealt - d0).toFixed(0));

// saber combo next to a target
await keep();
await page.evaluate(() => { const g = window.__dbg.game; const s = window.__dbg.state(); /* stand 4 u from the locked enemy */
  const t = s.player.lock; const C = window.__dbg; C.teleport(0, 0); });
await page.evaluate(() => window.__dbg.set({ heat: 0, overheat: 0 }));
const near = await page.evaluate(() => window.__dbg.nearEnemy(4));
await wait(500);
d0 = (await st()).player.damageDealt;
const combos = [];
for (let i = 0; i < 3; i++) { await page.mouse.down({ button: 'right' }); await page.mouse.up({ button: 'right' }); await wait(120); combos.push((await st()).player.saberCombo); await wait(470); }
s = await st();
check('saber 3-hit combo', combos.join() === '0,1,2' && s.player.damageDealt - d0 > 200, `combo=${combos} dealt=${(s.player.damageDealt - d0).toFixed(0)} near=${near}`);
await page.screenshot({ path: `${out}-saber.png` });

// specials 1-5
await keep();
await page.evaluate(() => { window.__dbg.nearEnemy(40); window.__dbg.set({ heat: 0, overheat: 0 }); });
await wait(300);
d0 = (await st()).player.damageDealt;
await page.keyboard.press('Digit1'); await wait(3500); s = await st();
check('1 missiles: cooldown + homing hits', s.player.cooldowns.missiles > 5 && s.player.damageDealt - d0 >= 180, `cd=${s.player.cooldowns.missiles.toFixed(1)} dealt=${(s.player.damageDealt - d0).toFixed(0)}`);
d0 = s.player.damageDealt;
await page.keyboard.press('Digit2'); await wait(2500); s = await st();
check('2 drones: active + firing', s.player.drones > 4 && s.player.damageDealt - d0 > 40, `time=${s.player.drones.toFixed(1)} dealt=${(s.player.damageDealt - d0).toFixed(0)}`);
await page.screenshot({ path: `${out}-drones.png` });
await page.evaluate(() => window.__dbg.set({ heat: 0, overheat: 0 }));
d0 = s.player.damageDealt;
await page.keyboard.down('Digit3'); await wait(700); s = await st();
check('3 mega-beam charges while held', s.player.megaCharge > 0.4, s.player.megaCharge.toFixed(2));
await wait(1100); await page.keyboard.up('Digit3'); await wait(150); s = await st();
check('3 mega-beam fires: heat +70, big damage', s.player.heat >= 55 && s.player.damageDealt - d0 >= 500, `heat=${s.player.heat.toFixed(0)} dealt=${(s.player.damageDealt - d0).toFixed(0)}`);
await page.screenshot({ path: `${out}-mega.png` });
await page.keyboard.press('Digit4'); await wait(80); s = await st();
check('4 shield raised', s.player.shieldUp > 0.4, s.player.shieldUp.toFixed(2));
await page.keyboard.press('Digit5'); await wait(80); s = await st();
check('5 overload needs a full meter', s.player.overload <= 0, `ult=${s.player.ult.toFixed(0)}`);
await page.evaluate(() => window.__dbg.set({ ult: 100, heat: 0, overheat: 0 }));
await wait(1100);
await page.keyboard.press('Digit5'); await wait(80);
await page.mouse.down(); await wait(1500); await page.mouse.up(); s = await st();
check('5 overload: 10 s without heat', s.player.overload > 7 && s.player.heat < 5, `left=${s.player.overload.toFixed(1)} heat=${s.player.heat.toFixed(0)}`);

// loadout: swap slots 1 and 3, rebind bazooka to F
await page.keyboard.press('Tab'); await wait(300); s = await st();
check('Tab opens loadout', s.state === 'loadout', s.state);
await page.click('#loadout-slots [data-slot="0"]'); await page.click('#loadout-slots [data-slot="2"]');
await page.click('.key-btn[data-action="bazooka"]'); await page.keyboard.press('KeyF'); await wait(200);
await page.screenshot({ path: `${out}-loadout.png` });
s = await st();
const keyText = await page.textContent('.key-btn[data-action="bazooka"]');
check('slots swapped + key rebound', s.slots[0] === 'megabeam' && s.slots[2] === 'missiles' && keyText === 'F', `${s.slots.slice(0, 3)} key=${keyText}`);
await page.click('#btn-loadout-close'); await page.click('#btn-resume'); await wait(400);
await keep(); await page.evaluate(() => window.__dbg.set({ heat: 0, overheat: 0, bazookaCooldown: 0 }));
d0 = (await st()).player.damageDealt;
await page.keyboard.press('KeyF'); await wait(2500); s = await st();
check('rebound key fires the bazooka', s.player.damageDealt - d0 >= 100 && s.state === 'playing', (s.player.damageDealt - d0).toFixed(0));
const stored = await page.evaluate(() => localStorage.getItem('gundam-arena.controls'));
check('controls persisted', !!stored && stored.includes('KeyF'));
await done();
