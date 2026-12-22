// Simulate an existing Android web worker controlling a page across APK replacement.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import { strict as assert } from 'node:assert';
import { chromium } from 'playwright-core';

const retire = readFileSync('android-config/retire-worker.js');
let upgraded = false;
const server = createServer((req, res) => {
  const worker = req.url === '/sw.js';
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', worker ? 'application/javascript' : 'text/html');
  if (worker) res.end(upgraded ? retire : "self.addEventListener('activate', e => e.waitUntil(self.clients.claim()))");
  else res.end(upgraded ? 'new APK' : 'old APK');
});
const browser = await chromium.launch({ channel: 'chrome' });
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  await page.goto('http://127.0.0.1:' + server.address().port + '/');
  await page.evaluate(async () => {
    localStorage.setItem('marker', 'preserved');
    await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
  });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  upgraded = true;
  await page.evaluate(() => { navigator.serviceWorker.ready.then(r => r.update()); });
  await page.getByText('new APK').waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem('marker')), 'preserved');
  assert.equal(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length), 0);
  console.log('APK upgrade loaded new page, retired stale worker and retained local marker.');
} finally {
  await browser.close();
  server.close();
}
