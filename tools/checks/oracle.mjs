// Balance oracle: the autopilot plays full TYPHON fights fast-forwarded.
// usage: node oracle.mjs <difficulty> [skill] [speed] [runs] [boss] [suit]
import { open } from './lib.mjs';
const [difficulty = 'normal', skill = '0.7', speed = '8', runs = '1', boss = 'typhon', suit = 'kestrel'] = process.argv.slice(2);
const { page, st, wait, errors, browser } = await open('?q=lowest', { novsync: true, size: [800, 450] });
for (let r = 0; r < Number(runs); r++) {
  await page.evaluate(([d, k, sp, b, su]) => { window.__dbg.start('boss', d, b, su); window.__dbg.bot(true, Number(k)); window.__dbg.speed(Number(sp)); }, [difficulty, skill, speed, boss, suit]);
  const marks = {};
  let s, minHp = 1e9;
  const t0 = Date.now();
  for (;;) {
    await wait(200);
    s = await st();
    if (s.boss) {
      if (s.boss.phase >= 2 && !marks.p2) marks.p2 = s.elapsed;
      if (s.boss.phase >= 3 && !marks.p3) marks.p3 = s.elapsed;
      if (s.boss.phase === 2 && !s.boss.barrierUp && !marks.barrierDown) marks.barrierDown = s.elapsed;
    }
    if (s.player) minHp = Math.min(minHp, s.player.hp);
    if (process.env.TRACE && s.boss && s.elapsed > (marks.next ?? 0)) {
      marks.next = s.elapsed + 30;
      const b = s.boss, p = s.player;
      console.log(`  t=${s.elapsed.toFixed(0)} boss=${(b.hp / b.hpMax * 100).toFixed(0)}% ph${b.phase} ${b.action} barrier=${b.barrierUp} gens=${b.gens} knees=${b.knees} tur=${b.turrets} | hp=${p.hp.toFixed(0)} sh=${p.shield.toFixed(0)} heat=${p.heat.toFixed(0)} dist=${Math.hypot(p.x - b.x, p.z - b.z).toFixed(0)} y=${p.y.toFixed(1)} enemies=${s.enemies} dealt=${p.damageDealt.toFixed(0)}`);
    }
    if (errors.length) { console.log('ERROR at t=' + s.elapsed.toFixed(0), errors[0]); break; }
    if (s.state !== 'playing' || s.elapsed > 900 || Date.now() - t0 > 150000) break;
  }
  const f = (v) => (v === undefined ? '-' : v.toFixed(0));
  console.log(`${boss}/${suit} ${difficulty} skill=${skill}: ${s.state} t=${s.elapsed.toFixed(0)}s (p2@${f(marks.p2)} barrierDown@${f(marks.barrierDown)} p3@${f(marks.p3)}) taken=${s.player.damageTaken.toFixed(0)} minHp=${minHp.toFixed(0)} dealt=${s.player.damageDealt.toFixed(0)} bossHp=${s.boss ? s.boss.hp.toFixed(0) : '?'} real=${((Date.now() - t0) / 1000).toFixed(0)}s`);
}
if (errors.length) console.log('ERRORS', errors.slice(0, 4).join('\n'));
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 5000))]);
process.exit(0);
