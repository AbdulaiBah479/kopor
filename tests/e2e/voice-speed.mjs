// Run after npm run build with no production env. All speech replies are synthetic.
import { strict as assert } from 'node:assert';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';
import { chromium } from 'playwright-core';

const server = await preview({ preview: { port: 4189, strictPort: true, host: '127.0.0.1' } });
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + fileURLToPath(new URL('../fixtures/sale.wav', import.meta.url))] });
try {
  const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 360, height: 800 } });
  page.setDefaultTimeout(12000);
  const calls = [];
  await page.route('**/*', async (route) => {
    const req = route.request();
    if (!new URL(req.url()).pathname.endsWith('/functions/v1/ai')) return req.url().startsWith('http://127.0.0.1:4189/') ? route.continue() : route.abort();
    const speech = req.headers()['content-type']?.includes('multipart');
    calls.push(speech ? 'speech' : 'interpretation');
    return route.fulfill({ json: { text: 'Mohamed dɔn pe tri tawzin.', alt: 'Mohamed don pay 3000' } });
  });
  await page.goto('http://127.0.0.1:4189/');
  await page.getByTestId('demo').click();
  await page.getByText("Today's profit").first().waitFor();
  await page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('kopor2');
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('meta', 'readwrite');
      tx.objectStore('meta').put({ key: 'cloud', value: { url: location.origin, anonKey: 'fixture' } });
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  }));
  await page.reload();
  await page.getByText("Today's profit").first().waitFor();
  await page.locator('.driver-popover').waitFor({timeout: 2000}).catch(() => {});
  for (let i = 0; i < 8 && await page.locator('.driver-popover').count(); i++) {
    await page.locator('.driver-popover-next-btn').click();
    await page.waitForTimeout(200);
  }
  await page.getByRole('button', { name: 'Speak' }).click();
  const mic = page.getByTestId('mic');
  await mic.click();
  await page.getByText(/Listening/).waitFor();
  await page.waitForTimeout(6000);
  await mic.click();
  await page.getByTestId('ai-preview').waitFor().catch(async (e) => { console.log(calls, await page.getByTestId('voice-form').innerText()); throw e; });
  assert.deepEqual(calls, ['speech']);
  assert.match(await page.getByTestId('ai-preview').innerText(), /Mohamed Bangura/);
  assert.match(await page.getByTestId('ai-preview').innerText(), /3,000/);
  assert.match(await page.getByTestId('ai-suggestion').innerText(), /Payment received/);
  assert.equal(await page.getByTestId('ai-save').getAttribute('data-action'), 'payment_received');
  console.log('Payment preview passed. One speech request, no extra AI requests.');
} finally {
  await browser.close();
  await server.close();
}
