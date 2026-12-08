// Autopilot through the whole campaign: node camporacle.mjs [difficulty] [speed] [suit] [startStage]
import { open } from './lib.mjs';
const [difficulty = 'normal', speed = '4', suit = 'kestrel', start = '0'] = process.argv.slice(2);
const { page, st, wait, errors, browser } = await open('');
await page.evaluate(([d, s, n]) => { window.__dbg.campaignReset(+n); window.__dbg.start('campaign', d, undefined, s); window.__dbg.bot(true, 0.7); }, [difficulty, suit, start]);
await page.evaluate((sp) => window.__dbg.speed(+sp), speed);
let minHp = 1e9, marks = {}, lastPhase = '', stage = +start, minFps = 999;
const t0 = Date.now();
for (;;) {
  await wait(250);
  const s = await st();
  if (s.state === 'playing' && s.player) {
    minHp = Math.min(minHp, s.player.hp);
    if (s.elapsed > 5) minFps = Math.min(minFps, s.fps);
    const ph = s.campaign?.phase;
    if (ph && ph !== lastPhase) { marks[ph] = Math.round(s.elapsed); lastPhase = ph; }
    globalThis.last = s;
  }
  if (s.state === 'stage' || s.state === 'victory' || s.state === 'gameover') {
    const L = globalThis.last;
    console.log(`stage ${stage + 1} ${suit}/${difficulty}: ${s.state} t=${Math.round(L.elapsed)}s boss@${marks.boss ?? '-'} kills=${L.kills} taken=${Math.round(L.player.damageTaken)} minHp=${Math.round(minHp)}/${L.hpMax} gear=${JSON.stringify(L.campaign.gear)} bossHp=${L.boss ? Math.round(L.boss.hp) : '-'} minFps=${Math.round(minFps / +speed)}x${speed}`);
    if (s.state !== 'stage') break;
    stage += 1; minHp = 1e9; marks = {}; lastPhase = ''; minFps = 999;
    await page.evaluate(() => { window.__dbg.nextStage(); window.__dbg.bot(true, 0.7); });
  }
  if (Date.now() - t0 > 540000) { console.log('timeout', JSON.stringify(marks)); break; }
}
console.log('errors', errors.slice(0, 5));
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 8000))]);
process.exit(0);
