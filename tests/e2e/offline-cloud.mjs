// A fresh installation may have the core app cached but no optional cloud bundle.
import { strict as assert } from 'node:assert';
import { preview } from 'vite';
import { chromium } from 'playwright-core';

const base = 'http://127.0.0.1:4191/';
const server = await preview({ preview: { host: '127.0.0.1', port: 4191, strictPort: true } });
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  if (!await page.evaluate(() => !!navigator.serviceWorker.controller)) await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await ctx.setOffline(true);
  await page.reload();
  await page.getByTestId('demo').click();
  await page.getByText("Today's profit").first().waitFor();
  await page.waitForTimeout(1400);
  assert.deepEqual(errors, []);
  await page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('kopor2');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('meta', 'readwrite');
      tx.objectStore('meta').put({ key: 'cloud', value: { url: location.origin, anonKey: 'fixture' } });
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => reject(tx.error);
    };
  }));
  page.on('requestfailed', req => {
    if (req.url().includes('/assets/cloud-')) errors.push('Offline cloud import');
  });
  await page.goto(base + '#/cash');
  await page.reload();
  await page.getByTestId('new-sale').waitFor();
  await page.waitForTimeout(5500);
  assert.deepEqual(errors, []);
  const loaded = page.waitForResponse(r => r.url().includes('/assets/cloud-') && r.ok(), { timeout: 10000 });
  await ctx.setOffline(false);
  await loaded;
  assert.deepEqual(errors, []);
  console.log('Cash reopened offline with cloud configured. Cloud module loaded on reconnect.');
} finally {
  await browser.close();
  await server.close();
}
