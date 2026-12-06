import { chromium } from 'playwright-core';
export async function open(query = '', { novsync = false, size = [1440, 810] } = {}) {
  const args = ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist', '--mute-audio'];
  if (novsync) args.push('--disable-frame-rate-limit', '--disable-gpu-vsync');
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args });
  const page = await browser.newPage({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errors.push(String(e.stack ?? e).slice(0, 600)));
  await page.goto(`http://localhost:5199/${query}#debug`);
  await page.waitForFunction(() => window.__dbg, null, { timeout: 20000 });
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => window.__dbg, null, { timeout: 20000 });
  const results = [];
  const check = (name, ok, detail = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); };
  const st = () => page.evaluate(() => window.__dbg.state());
  const done = async () => {
    check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
    await browser.close();
    const fails = results.filter((r) => !r).length;
    console.log(fails === 0 ? `ALL ${results.length} PASS` : `${fails} FAILED of ${results.length}`);
    process.exit(fails ? 1 : 0);
  };
  return { browser, page, check, st, done, errors, wait: (ms) => page.waitForTimeout(ms) };
}
