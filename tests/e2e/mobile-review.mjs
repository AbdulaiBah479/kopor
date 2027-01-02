// Production demo, real browser touch events, no cloud data or live payments.
import { strict as assert } from 'node:assert';
import { preview } from 'vite';
import { chromium } from 'playwright-core';

const routes = ['/', '/credit', '/cash', '/stock', '/more', '/groups', '/savings', '/invoices', '/payments', '/reminders',
  '/assistant', '/health', '/report', '/team', '/audit', '/settings', '/help', '/plan', '/money', '/pnl', '/account',
  '/staff', '/watch', '/gst', '/passport', '/wallet', '/agent', '/bills', '/messages', '/layaway'];
const base = 'http://127.0.0.1:4194/';
const server = await preview({ preview: { host: '127.0.0.1', port: 4194, strictPort: true } });
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' });
const issues = [];
try {
  const ctx = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 384, height: 832 } });
  await ctx.route('**/*', route => new URL(route.request().url()).origin === new URL(base).origin ? route.continue() : route.abort());
  const page = await ctx.newPage();
  page.on('pageerror', e => issues.push(e.message));
  page.setDefaultTimeout(15000);
  await page.goto(base);
  await page.getByTestId('demo').tap();
  await page.getByText("Today's profit").first().waitFor();
  await page.locator('.driver-popover').waitFor({ timeout: 3000 }).catch(() => {});
  for (let i = 0; i < 10 && await page.locator('.driver-popover').count(); i++) {
    await page.locator('.driver-popover-next-btn').tap();
    await page.waitForTimeout(250);
  }
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  if (!await page.evaluate(() => !!navigator.serviceWorker.controller)) await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  for (const [width, height] of [[320, 640], [384, 832], [430, 932], [844, 390], [768, 1024]]) {
    await page.setViewportSize({ width, height });
    for (const route of routes) {
      await page.goto(base + '#' + route);
      await page.waitForTimeout(350);
      await page.locator('main.content').first().waitFor();
      const error = await page.evaluate(() => {
        if (!document.querySelector('h1') || /something went wrong/i.test(document.body.innerText)) return 'missing heading or crash';
        const excess = document.documentElement.scrollWidth - innerWidth;
        return excess > 1 ? 'overflow ' + excess : '';
      });
      if (error) issues.push(width + ' ' + route + ' ' + error);
    }
    await page.goto(base + '#/cash');
    await page.getByTestId('new-sale').tap();
    const tile = page.locator('.pos-tile[data-product="Soap bar"]');
    await tile.tap();
    await tile.tap();
    await page.getByTestId('sale-form').getByTestId('method-chips').getByRole('radio', { name: 'Orange Money' }).tap();
    await page.getByRole('button', { name: /Save sale.*24/ }).waitFor();
    await page.locator('[role=dialog]').getByRole('button', { name: 'Close', exact: true }).first().tap();
    await page.getByTestId('sale-form').waitFor({ state: 'hidden' });
    console.log(width, height, routes.length, 'views, touch checkout and cancel');
  }
  await page.setViewportSize({ width: 360, height: 780 });
  for (const lang of ['Krio', 'Français', 'English']) {
    await page.goto(base + '#/settings');
    const pick = page.locator('.lang-pick button').filter({ hasText: lang });
    await pick.tap();
    await page.waitForFunction(label => [...document.querySelectorAll('.lang-pick button')].some(b => b.innerText.includes(label) && b.getAttribute('aria-pressed') === 'true'), lang);
    await page.waitForTimeout(500);
    for (const route of routes) {
      await page.goto(base + '#' + route);
      await page.waitForTimeout(350);
      await page.locator('main.content').first().waitFor();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (overflow > 1) issues.push(lang + ' ' + route + ' overflow ' + overflow);
    }
    console.log(lang, routes.length, 'localized layouts');
  }
  await ctx.setOffline(true);
  for (const route of ['/', '/cash', '/stock', '/credit', '/groups', '/report']) {
    await page.goto(base + '#' + route);
    await page.reload();
    await page.locator('h1').first().waitFor();
  }
  assert.deepEqual(issues, []);
  console.log('150 views, 90 localized layouts, 5 touch checkouts, 6 offline reloads. No page errors.');
} finally {
  await browser.close();
  await server.close();
}
