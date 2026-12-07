// Alert text must not pile up over the aim point or other HUD.  node tools/checks/hudtext.mjs [shot-prefix]
import { open } from './lib.mjs';
const prefix = process.argv[2] ?? '';
let fails = 0;
for (const [name, query, size] of [['desktop', '', [1280, 720]], ['phone landscape', '?touch=1', [844, 390]], ['phone portrait', '?touch=1', [390, 844]], ['desktop ja', '?lang=ja', [1280, 720]]]) {
  const { page, check, browser, wait } = await open(query, { size });
  await page.evaluate(() => { document.querySelector('#btn-start').click(); });
  await wait(300);
  await page.evaluate(() => { document.querySelector('#btn-launch').click(); });
  await wait(2500);
  const r = await page.evaluate(() => {
    const show = (id, text) => { const e = document.getElementById(id); e.classList.remove('hidden'); e.style.display = ''; if (text) e.textContent = text; return e; };
    show('warning-text', document.body.dataset.lang === 'ja' ? '警告: 主砲チャージ中 — 遮蔽物へ' : 'WARNING: MAIN CANNON CHARGING — TAKE COVER');
    show('taunt', '"Barrier detected, beam weapons ineffective!"');
    show('overheat-overlay'); show('boss-bar');
    const textRect = (id) => { const g = document.createRange(); g.selectNodeContents(document.getElementById(id)); const b = g.getBoundingClientRect(); return { id, l: b.left, t: b.top, r: b.right, b: b.bottom }; };
    const box = (id) => { const b = document.getElementById(id).getBoundingClientRect(); return { id, l: b.left, t: b.top, r: b.right, b: b.bottom }; };
    const cx = innerWidth / 2, cy = innerHeight / 2;
    return { rects: [textRect('warning-text'), textRect('taunt'), textRect('overheat-overlay'), box('boss-bar'), box('slots'), { id: 'aim', l: cx - 60, t: cy - 60, r: cx + 60, b: cy + 60 }], w: innerWidth, h: innerHeight };
  });
  const hit = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
  for (let i = 0; i < r.rects.length; i++) for (let j = i + 1; j < r.rects.length; j++) {
    const a = r.rects[i], b = r.rects[j];
    check(`${name}: ${a.id} clear of ${b.id}`, !hit(a, b), hit(a, b) ? JSON.stringify([a, b].map((x) => [x.l, x.t, x.r, x.b].map(Math.round))) : '');
  }
  for (const a of r.rects.slice(0, 3)) check(`${name}: ${a.id} on screen`, a.l >= 0 && a.r <= r.w && a.t >= 0 && a.b <= r.h, [a.l, a.r].map(Math.round).join('..'));
  if (prefix) await page.screenshot({ path: `${prefix}-${name.replace(/ /g, '-')}.png` });
  await browser.close();
}
process.exit(0);
