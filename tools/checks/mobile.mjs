// Phone check: the game must be startable and playable by touch alone.
//   node tools/checks/mobile.mjs [shot-prefix] [base-url]
// Runs portrait 390x844 and landscape 844x390, each with and without the
// Pointer Lock API (iOS Safari has none). Real touch events via CDP.
import { chromium } from 'playwright-core';

const prefix = process.argv[2] ?? '';
const base = process.argv[3] ?? 'http://localhost:5199/';
const results = [];
const check = (name, ok, detail = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); };

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--ignore-gpu-blocklist', '--mute-audio'] });

async function run(label, w, h, noPointerLock) {
  const video = process.env.VIDEO_DIR && label === 'landscape' ? { recordVideo: { dir: process.env.VIDEO_DIR, size: { width: w, height: h } } } : {};
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: video.recordVideo ? 1 : 3, isMobile: true, hasTouch: true, ...video });
  if (noPointerLock) await ctx.addInitScript(() => { delete Element.prototype.requestPointerLock; delete Document.prototype.exitPointerLock; });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text().slice(0, 200)); });
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  const c = (name, ok, detail = '') => check(`[${label}] ${name}`, ok, detail);
  const st = () => page.evaluate(() => window.__dbg.state());
  const wait = (ms) => page.waitForTimeout(ms);
  // element centre is on screen and is what a finger would actually hit
  const hit = (sel) => page.evaluate((sel) => {
    const e = document.querySelector(sel);
    if (!e) return { ok: false, why: 'missing' };
    e.scrollIntoView({ block: 'center' });
    const r = e.getBoundingClientRect();
    const x = r.x + r.width / 2, y = r.y + r.height / 2;
    const inside = r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
    const top = document.elementFromPoint(x, y);
    return { ok: inside && (top === e || e.contains(top)), x, y, w: Math.round(r.width), h: Math.round(r.height), top: top?.id || top?.className };
  }, sel);
  const touches = new Map();
  const send = (type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...touches.entries()].map(([id, p]) => ({ id, x: p.x, y: p.y })) });
  const down = async (id, x, y) => { touches.set(id, { x, y }); await send('touchStart'); };
  const move = async (id, x, y, steps = 6) => {
    const a = touches.get(id);
    for (let i = 1; i <= steps; i++) { touches.set(id, { x: a.x + ((x - a.x) * i) / steps, y: a.y + ((y - a.y) * i) / steps }); await send('touchMove'); await wait(16); }
  };
  const up = async (id) => { touches.delete(id); await send(touches.size ? 'touchMove' : 'touchEnd'); if (touches.size === 0) return; };
  const tapSel = async (sel) => { const p = await hit(sel); await page.touchscreen.tap(p.x, p.y); return p; };

  await page.goto(base + '#debug');
  await page.waitForFunction(() => window.__dbg, null, { timeout: 30000 });
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => window.__dbg, null, { timeout: 30000 });

  c('touch mode detected', await page.evaluate(() => document.body.classList.contains('touch')));
  let p = await hit('#btn-start');
  c('SORTIE reachable', p.ok, JSON.stringify(p));
  c('title has no keyboard-only note', !(await page.evaluate(() => document.getElementById('screen-title').textContent.includes('needs a keyboard'))));
  if (prefix) await page.screenshot({ path: `${prefix}-${label}-title.png` });
  await page.touchscreen.tap(p.x, p.y);
  await wait(500);
  c('hangar opens', (await st()).state === 'hangar');
  for (const sel of ['.boss-card[data-boss="eclipse"]', '.suit-btn[data-suit="wisp"]', '.diff-btn[data-difficulty="easy"]', '#btn-training', '#btn-hangar-loadout', '#btn-campaign', '#btn-launch']) {
    p = await hit(sel);
    c(`${sel} reachable`, p.ok, JSON.stringify(p));
  }
  if (prefix) await page.screenshot({ path: `${prefix}-${label}-hangar.png` });
  c('no sideways overflow', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.touchscreen.tap(p.x, p.y);
  await wait(3500);
  let s = await st();
  c('fight starts from a tap', s.state === 'playing' && s.boss && s.boss.hpMax > 0, `state ${s.state}`);
  c('starts at a phone tier', s.tier === 'low' || s.tier === 'lowest', s.tier);

  const controls = ['#tbtn-fire', '#tbtn-dash', '#tbtn-saber', '#tbtn-bazooka', '#tbtn-lock', '#tbtn-vent', '#tbtn-pause', ...[1, 2, 3, 4, 5].map((i) => `#slots .slot:nth-child(${i})`)];
  const pos = {};
  for (const sel of controls) {
    p = await hit(sel);
    pos[sel] = p;
    c(`${sel} hit-testable`, p.ok && p.w >= 44 && p.h >= 40, JSON.stringify(p));
  }
  // controls must not sit on top of each other
  const rects = await page.evaluate((sels) => sels.map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }), controls);
  let overlap = '';
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
    const [a, b] = [rects[i], rects[j]];
    if (a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]) overlap += `${controls[i]}x${controls[j]} `;
  }
  c('controls do not overlap', overlap === '', overlap);
  if (prefix) await page.screenshot({ path: `${prefix}-${label}-play.png` });

  // look first (before the auto lock-on starts steering the camera)
  await page.evaluate(() => { window.__dbg.game.player.lock = -1; });
  const yaw0 = (await st()).camYaw;
  await down(2, w * 0.7, h * 0.45);
  await move(2, w * 0.7 - 90, h * 0.45, 4);
  const yaw1 = (await st()).camYaw;
  await up(2);
  c('right-thumb drag turns the camera', Math.abs(yaw1 - yaw0) > 0.15, `Δyaw ${(yaw1 - yaw0).toFixed(2)}`);

  // move
  const a = (await st()).player;
  await down(1, 70, h - 110);
  await move(1, 70, h - 110 - 50);
  await wait(1500);
  s = await st();
  c('stick reads forward', s.touch && s.touch.y < -0.8, JSON.stringify(s.touch));
  c('left stick moves the suit', Math.hypot(s.player.x - a.x, s.player.z - a.z) > 3, `moved ${Math.hypot(s.player.x - a.x, s.player.z - a.z).toFixed(1)} u`);
  const walk = Math.hypot(s.player.x - a.x, s.player.z - a.z) / 1.6;
  // drag far: boost
  await move(1, 70, h - 110 - 100);
  const b0 = (await st()).player;
  await wait(1000);
  s = await st();
  c('far drag boosts', s.touch.boost && s.player.boost < b0.boost, `boost ${b0.boost.toFixed(0)} -> ${s.player.boost.toFixed(0)}`);

  // fire with the other thumb while still moving (two fingers at once)
  await down(3, pos['#tbtn-fire'].x, pos['#tbtn-fire'].y);
  await wait(1200);
  s = await st();
  c('FIRE works while moving', s.player.heat > 5 && s.touch.y < -0.8, `heat ${s.player.heat.toFixed(0)}`);
  await up(3);
  await up(1);
  await wait(200);
  s = await st();
  c('stick releases', s.touch.x === 0 && s.touch.y === 0 && !s.touch.boost);
  c('auto lock-on picked a target', s.player.lock >= 0, `lock ${s.player.lock}`);

  const d0 = s.player.dash;
  await page.touchscreen.tap(pos['#tbtn-dash'].x, pos['#tbtn-dash'].y);
  await wait(150);
  s = await st();
  c('DASH spends a charge', s.player.dash < d0, `${d0.toFixed(2)} -> ${s.player.dash.toFixed(2)}`);

  await page.touchscreen.tap(pos['#slots .slot:nth-child(1)'].x, pos['#slots .slot:nth-child(1)'].y);
  await wait(300);
  s = await st();
  c('special slot fires', s.player.cooldowns[s.slots[0]] > 0, `${s.slots[0]} cd ${s.player.cooldowns[s.slots[0]]?.toFixed(1)}`);

  const lock0 = s.player.lock;
  await page.touchscreen.tap(pos['#tbtn-lock'].x, pos['#tbtn-lock'].y);
  await wait(200);
  s = await st();
  c('LOCK cycles the target', s.player.lock !== lock0 && s.player.lock >= 0, `${lock0} -> ${s.player.lock}`);

  // hold the mega-beam slot to charge it
  const mi = s.slots.indexOf('megabeam') + 1;
  const mp = pos[`#slots .slot:nth-child(${mi})`];
  await down(4, mp.x, mp.y);
  await wait(600);
  s = await st();
  c('holding MEGA charges it', s.player.megaCharge > 0.2, `charge ${s.player.megaCharge.toFixed(2)}`);
  await up(4);

  // pause / resume
  await page.touchscreen.tap(pos['#tbtn-pause'].x, pos['#tbtn-pause'].y);
  await wait(300);
  s = await st();
  c('pause button pauses', s.state === 'paused');
  c('controls hide in menus', await page.evaluate(() => document.getElementById('touch').classList.contains('hidden')));
  if (prefix) await page.screenshot({ path: `${prefix}-${label}-pause.png` });
  for (const sel of ['#btn-quit', '.quality-btn[data-quality="lowest"]', '#btn-pause-loadout', '#btn-resume']) {
    p = await hit(sel);
    c(`${sel} reachable`, p.ok, JSON.stringify(p));
  }
  await page.touchscreen.tap(p.x, p.y);
  await wait(300);
  c('resume by tap', (await st()).state === 'playing');

  // a minute of the real fight on autopilot: must keep running on this viewport
  await page.evaluate(() => { window.__dbg.bot(true, 0.7); });
  await wait(20000);
  s = await st();
  c('fight runs on (20 s autopilot)', (s.state === 'playing' || s.state === 'gameover') && s.boss.hp < s.boss.hpMax, `state ${s.state} boss ${Math.round(s.boss.hp)} fps ${s.fps.toFixed(0)}`);
  if (prefix) await page.screenshot({ path: `${prefix}-${label}-fight.png` });
  await page.evaluate(() => { window.__dbg.bot(false); });

  // end screens
  await page.evaluate(() => { window.__dbg.setHp(0); });
  await page.waitForFunction(() => window.__dbg.state().state === 'gameover', null, { timeout: 15000 }).catch(() => {});
  c('game over shows', (await st()).state === 'gameover');
  for (const sel of ['#btn-lose-hangar', '#btn-again-lose']) {
    p = await hit(sel);
    c(`${sel} reachable`, p.ok, JSON.stringify(p));
  }
  await page.touchscreen.tap(p.x, p.y);
  await wait(2500);
  c('PLAY AGAIN restarts by tap', (await st()).state === 'playing');
  c('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await ctx.close();
}

await run('portrait', 390, 844, true);
await run('landscape', 844, 390, true);
await run('landscape-android', 844, 390, false);
await browser.close();
const fails = results.filter((r) => !r).length;
console.log(fails === 0 ? `ALL ${results.length} PASS` : `${fails} FAILED of ${results.length}`);
process.exit(fails ? 1 : 0);
