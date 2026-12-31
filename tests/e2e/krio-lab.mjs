// Run with node tests/e2e/krio-lab.mjs. No real microphone input or recordings on disk.
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const dir = mkdtempSync(join(tmpdir(), 'kopor-lab-'));
const file = join(dir, 'test.html');
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
try {
  execFileSync(process.execPath, ['tools/build-krio-lab.mjs', file]);
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
  page.setDefaultTimeout(6000);
  const external = [];
  page.on('request', r => { if (/^https?:/.test(r.url())) external.push(r.url()); });
  await page.goto(pathToFileURL(file).href);
  assert.equal(await page.locator('#pick option').count(), 100);
  assert(await page.isDisabled('#record'));
  await page.selectOption('#result', 'Correct');
  await page.fill('#time', '4.5');
  await page.click('#score');
  await page.click('#next');
  await page.selectOption('#result', 'Wrong quantity');
  await page.fill('#time', '7.5');
  await page.click('#score');
  assert.match(await page.innerText('#stats'), /50%.*Median 6 s/);
  const [csv] = await Promise.all([page.waitForEvent('download'), page.click('#export')]);
  const stream = await csv.createReadStream();
  let text = '';
  for await (const chunk of stream) text += chunk.toString();
  assert.equal(text.trim().split(/\r?\n/).length, 3);
  await page.check('#consent');
  await page.click('#record');
  await page.waitForSelector('#stop:enabled');
  await page.waitForTimeout(1200);
  await page.click('#stop');
  await page.waitForSelector('#clip:enabled');
  await page.selectOption('#cohort', 'B');
  assert(await page.isDisabled('#clip'));
  assert(await page.isDisabled('#record'));
  assert.equal(await page.getAttribute('#player', 'src'), null);
  assert.match(await page.innerText('#stats'), /0 correct out of 0/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(external, []);
  console.log('Krio lab passed: offline, 100 prompts, scoring, CSV, consent, simulated recording and discard.');
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
