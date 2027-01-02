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
    if (speech && calls.length === 4) return route.fulfill({ json: {
      text: 'A sɛl tu bag rɛs fɔ 1700 Orange Money', alt: 'A sel tu bag rice fo 500 yunz orani moni'
    } });
    if (speech && calls.length >= 3) return route.fulfill({ json: { text: 'A sɔl tu bag rɛs fɔ 1700, orange, moni.' } });
    if (speech && calls.length > 1) return route.fulfill({ json: {
      text: 'Isatu tu bag rice 500 yunz orani moni', alt: 'A sɛl tu bag rice 500 leones Orange Money'
    } });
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
  await mic.click();
  await page.getByText(/Listening/).waitFor();
  await page.waitForTimeout(1800);
  await mic.click();
  const customer = page.getByTestId('voice-customer');
  await customer.waitFor();
  assert.equal(await customer.inputValue(), '');
  assert.match(await page.locator('#voice-text').inputValue(), /500 leones Orange Money/);
  assert.equal(await page.getByTestId('voice-qty').inputValue(), '2');
  assert.equal(await page.getByTestId('voice-method').inputValue(), 'orange');
  await customer.selectOption({ index: 1 });
  assert.ok(await customer.inputValue());
  await customer.selectOption('');
  assert.deepEqual(calls, ['speech', 'speech']);
  console.log('A17 sale has no automatic customer and no follow-up requests.');
  await mic.click();
  await page.getByText(/Listening/).waitFor();
  await page.waitForTimeout(1800);
  await mic.click();
  const total = page.locator('[name=voice-total]');
  await total.waitFor();
  assert.equal(await total.inputValue(), '1700');
  const check = page.getByTestId('check-voice-total');
  const save = page.getByTestId('voice-confirm');
  assert.equal(await save.isDisabled(), true);
  await check.check();
  await total.fill('500');
  assert.equal(await check.isChecked(), false);
  assert.equal(await save.isDisabled(), true);
  await check.check();
  assert.equal(await save.isEnabled(), true);
  assert.match(await page.getByTestId('ai-preview').innerText(), /500/);
  console.log('A17 amount correction requires fresh confirmation. No extra requests.');
  // Replay the actual A17 mishearing. Selecting a category must never write a record.
  const countSales = () => page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('kopor2');
    req.onsuccess = () => {
      const db = req.result;
      const q = db.transaction('transactions').objectStore('transactions').count();
      q.onsuccess = () => { db.close(); resolve(q.result); };
      q.onerror = () => reject(q.error);
    };
  }));
  const before = await countSales();
  const input = page.locator('#voice-text');
  const enter = async (text) => {
    await input.fill(text);
    await page.getByRole('button', { name: 'Understand', exact: true }).click();
    await page.getByTestId('ai-preview').waitFor();
  };
  await enter('A sɛl su bag rɛs fɔ 500 lewɔn, a rayn moni.');
  const qty = page.getByTestId('voice-qty');
  const confirm = page.getByTestId('voice-confirm');
  assert.equal(await page.getByTestId('voice-method').inputValue(), 'orange');
  assert.equal(await qty.inputValue(), '');
  assert.equal(await confirm.isDisabled(), true);
  await qty.fill('2');
  assert.equal(await confirm.isEnabled(), true);
  await page.getByTestId('ai-save').click();
  assert.equal(await confirm.isVisible(), true);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  const panel = page.getByTestId('voice-words');
  await panel.locator('summary').click();
  await panel.locator('input').fill('raisi');
  await panel.getByRole('button', { name: 'Remember this correction' }).click();
  await panel.getByText(/raisi → Rice/).waitFor();
  await enter('A sel tu bag raisi 500 Orange Money');
  assert.equal(await qty.inputValue(), '2');
  assert.equal(await page.getByTestId('voice-product').inputValue(), 'Rice 50kg bag');
  await panel.getByRole('button', { name: 'Delete' }).click();
  await panel.getByText(/raisi → Rice/).waitFor({ state: 'hidden' });
  await page.getByTestId('ai-preview').getByRole('button', { name: 'Cancel' }).click();
  await page.getByTestId('voice-form').waitFor({ state: 'hidden' });
  assert.deepEqual(calls, ['speech', 'speech', 'speech']);
  assert.equal(await countSales(), before);
  console.log('A17 quantity review, local words, cancel and no extra AI calls passed.');
  // Save only in this isolated Playwright demo and inspect the persisted minor units.
  const transactions = () => page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('kopor2');
    req.onsuccess = () => {
      const db = req.result;
      const rows = db.transaction('transactions').objectStore('transactions').getAll();
      rows.onsuccess = () => { db.close(); resolve(rows.result); };
      rows.onerror = () => reject(rows.error);
    };
  }));
  const existing = new Set((await transactions()).map(row => row.id));
  await page.getByRole('button', { name: 'Speak' }).click();
  await mic.click();
  await page.getByText(/Listening/).waitFor();
  await page.waitForTimeout(1800);
  await mic.click();
  await total.waitFor();
  await page.getByTestId('voice-need-total').waitFor();
  assert.equal(await total.inputValue(), '');
  assert.equal(await check.isDisabled(), true);
  assert.equal(await save.isDisabled(), true);
  assert.equal(await page.getByTestId('from-price').count(), 0);
  assert.equal(await page.getByTestId('voice-method').inputValue(), 'orange');
  console.log('Disputed Le 500 and Le 1,700 totals require a new amount. Stock price was not used.');
  await total.fill('500');
  await check.check();
  await save.click();
  await page.getByTestId('voice-form').waitFor({ state: 'hidden' });
  const added = (await transactions()).filter(row => !existing.has(row.id));
  assert.equal(added.length, 1);
  assert.equal(added[0].amount, 50000);
  assert.equal(added[0].method, 'orange');
  assert.equal(added[0].contact_id, null);
  assert.equal(added[0].items[0].qty, 2);
  assert.equal(added[0].items[0].price, 25000);
  assert.deepEqual(calls, ['speech', 'speech', 'speech', 'speech']);
  console.log('Isolated demo persisted one corrected Le 500 Orange Money sale, two bags at Le 250.');
} finally {
  await browser.close();
  await server.close();
}
