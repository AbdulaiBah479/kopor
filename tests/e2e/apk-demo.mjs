// Exercise packaged Android web assets without a device or external requests.
// Usage: node tests/e2e/apk-demo.mjs path/to/kopor.apk
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import assert from 'node:assert/strict';
import { unzipSync } from 'fflate';
import { chromium } from 'playwright-core';

const prefix = 'assets/public/';
const files = unzipSync(readFileSync(process.argv[2]), { filter: f => f.name.startsWith(prefix) });
assert.ok(files[prefix + 'index.html']);
const routes = ['/', '/credit', '/cash', '/stock', '/more', '/groups', '/savings', '/invoices', '/payments', '/reminders',
  '/assistant', '/health', '/report', '/team', '/audit', '/settings', '/help', '/plan', '/money', '/pnl', '/account',
  '/staff', '/watch', '/gst', '/passport', '/wallet', '/agent', '/bills', '/messages', '/layaway'];
const redirects = new Map([
  ['/payments', '/money?tab=setup'], ['/passport', '/health?tab=passport'], ['/wallet', '/money?tab=wallet'],
]);
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.wasm': 'application/wasm' };
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' });
try {
  const ctx = await browser.newContext({ serviceWorkers: 'block', hasTouch: true, isMobile: true, viewport: { width: 384, height: 832 } });
  const problems = new Set();
  await ctx.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== 'https://localhost') return route.abort();
    const name = url.pathname.slice(1) || 'index.html';
    const file = files[prefix + name];
    if (!file) {
      problems.add(name);
      return route.fulfill({ status: 404 });
    }
    return route.fulfill({ body: Buffer.from(file), contentType: mime[extname(name)] || 'application/octet-stream' });
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', error => problems.add(error.message));
  await page.goto('https://localhost/');
  await page.getByTestId('demo').tap();
  await page.getByText("Today's profit").first().waitFor();
  await page.locator('.driver-popover').waitFor({ timeout: 3000 }).catch(() => {});
  for (let i = 0; i < 10 && await page.locator('.driver-popover').count(); i++) {
    await page.locator('.driver-popover-next-btn').tap();
    await page.waitForTimeout(250);
  }
  for (const [index, lang] of ['en', 'kri', 'fr'].entries()) {
    await page.goto('https://localhost/#/settings');
    await page.locator('.lang-pick button').nth(index).tap();
    await page.locator('.lang-pick button.on').and(page.locator('.lang-pick button').nth(index)).waitFor();
    await page.reload();
    await page.locator('.lang-pick button.on').and(page.locator('.lang-pick button').nth(index)).waitFor();
    const headings = new Set();
    for (const route of routes) {
      await page.goto('https://localhost/#' + route);
      await page.waitForURL('https://localhost/#' + (redirects.get(route) || route));
      await page.waitForTimeout(350);
      const title = await page.locator('h1').first().innerText();
      headings.add(title);
      if (!title.trim() || await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) problems.add(lang + route);
    }
    console.log(lang, routes.length, 'routes,', headings.size, 'distinct headings');
    assert.equal(headings.size, routes.length - redirects.size);
  }
  assert.deepEqual([...problems], []);
} finally {
  await browser.close();
}
