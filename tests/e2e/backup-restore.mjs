// Run after npm run build. Both businesses are disposable browser demos.
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { preview } from 'vite';
import { chromium } from 'playwright-core';

const base = 'http://127.0.0.1:4196/';
const server = await preview({ preview: { host: '127.0.0.1', port: 4196, strictPort: true } });
const browser = await chromium.launch({ channel: 'chrome' });
const secret = randomUUID();

async function demo() {
  const page = await browser.newPage({ serviceWorkers: 'block' });
  page.setDefaultTimeout(30000);
  page.on('pageerror', e => { throw e; });
  await page.route('**/*', route => new URL(route.request().url()).origin === new URL(base).origin ? route.continue() : route.abort());
  await page.goto(base);
  await page.getByTestId('demo').click();
  await page.getByText("Today's profit").first().waitFor();
  await page.locator('.driver-popover').waitFor({ timeout: 3000 }).catch(() => {});
  for (let i = 0; i < 10 && await page.locator('.driver-popover').count(); i++) {
    await page.locator('.driver-popover-next-btn').click();
    await page.waitForTimeout(200);
  }
  await page.goto(base + '#/settings');
  await page.getByRole('button', { name: 'Download backup' }).waitFor();
  return page;
}

function snapshot(page, orgId) {
  return page.evaluate(async org => {
    const read = req => new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const db = await read(indexedDB.open('kopor2'));
    try {
      const tables = ['transactions', 'stock_moves', 'products', 'contacts', 'ledger', 'groups'];
      const id = org || (await read(db.transaction('orgs').objectStore('orgs').getAllKeys()))[0];
      const rows = {};
      for (const t of tables) {
        const records = await read(db.transaction(t).objectStore(t).index('org_id').getAll(id));
        rows[t] = records.map(row => { delete row.dirty; return row; });
      }
      return { id, rows };
    } finally { db.close(); }
  }, orgId);
}

try {
  const source = await demo();
  const original = await snapshot(source);
  assert.ok(original.rows.transactions.length && original.rows.stock_moves.length);
  await source.getByLabel(/Backup password/).fill(secret);
  const download = source.waitForEvent('download');
  await source.getByRole('button', { name: 'Download backup' }).click();
  const file = await readFile(await (await download).path());
  assert.equal(JSON.parse(file.toString()).kopor, 'encrypted-backup');
  const dest = await demo();
  const other = await snapshot(dest);
  assert.notEqual(original.id, other.id);
  for (let i = 0; i < 2; i++) {
    await dest.goto(base + '#/settings');
    dest.once('dialog', dialog => dialog.accept(secret));
    await dest.locator('input[type=file][accept*="json"]').setInputFiles({
      name: 'test-' + i + '.json', mimeType: 'application/json', buffer: file,
    });
    const toast = dest.getByText('Backup restored', { exact: true }).first();
    await toast.waitFor();
    assert.deepEqual(await snapshot(dest, original.id), original);
    assert.deepEqual(await snapshot(dest, other.id), other);
    await toast.waitFor({ state: 'hidden' });
  }
  console.log('Two encrypted restores matched across six tables. No duplicates or changes to the other demo.');
} finally {
  await browser.close();
  await server.close();
}
