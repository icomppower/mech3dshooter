// Look at the campaign: node camplook.mjs <prefix> [stage] [speed] [seconds...]
import { open } from './lib.mjs';
const [prefix = '/tmp/camp', stage = '0', speed = '1', ...times] = process.argv.slice(2);
const { page, st, wait, errors, browser } = await open('', process.env.PHONE ? { size: [844, 390] } : {});
await page.evaluate(([s]) => { window.__dbg.campaignReset(+s); window.__dbg.start('campaign', 'normal', undefined, process?.env?.SUIT); }, [stage]).catch(async () => {
  await page.evaluate(([s]) => { window.__dbg.campaignReset(+s); window.__dbg.start('campaign', 'normal'); }, [stage]);
});
await page.evaluate(([sp]) => { window.__dbg.bot(true, 0.7); window.__dbg.speed(+sp); }, [speed]);
let last = 0;
for (const tm of (times.length ? times : ['4', '12', '25']).map(Number)) {
  await wait((tm - last) * 1000);
  last = tm;
  const s = await st();
  console.log(tm, JSON.stringify({ state: s.state, t: Math.round(s.elapsed), fps: Math.round(s.fps), kills: s.kills, hp: Math.round(s.player?.hp), hpMax: s.hpMax, taken: Math.round(s.player?.damageTaken), draw: s.drawCalls, tris: s.triangles, c: s.campaign && { phase: s.campaign.phase, gear: s.campaign.gear, horde: s.campaign.horde, posts: s.campaign.outposts.map((o) => `${o.kills}${o.captured ? 'X' : o.captain >= 0 ? 'C' : ''}`), pk: s.campaign.pickups.length }, boss: s.boss && Math.round(s.boss.hp) }));
  await page.screenshot({ path: `${prefix}-${tm}.png` });
}
console.log('errors', errors.slice(0, 5));
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 8000))]);
process.exit(0);
