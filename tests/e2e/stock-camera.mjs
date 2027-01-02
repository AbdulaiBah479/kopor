// Simulated camera. Use the bundled decoder on QR and EAN-13 patterns, without device permissions.
import { strict as assert } from 'node:assert';
import { preview } from 'vite';
import { chromium } from 'playwright-core';
import QRCode from 'qrcode';

const base = 'http://127.0.0.1:4197/';
const server = await preview({ preview: { host: '127.0.0.1', port: 4197, strictPort: true } });
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 360, height: 760 } });
  page.setDefaultTimeout(12000);
  const code = '1234567890128';
  await page.addInitScript(image => {
    Object.defineProperty(window, 'BarcodeDetector', { value: class {
      async detect() { return []; } // Android can claim support yet never return a result.
    } });
    let scans = 0;
    navigator.mediaDevices.getUserMedia = async constraints => {
      const current = ++scans;
      window.requestedWidth = constraints.video.width.ideal;
      const img = new Image();
      img.src = image;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 480;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, 640, 480);
      const draw = () => {
        if (current === 1) return ctx.drawImage(img, 160, 80);
        // EAN-13 4006381333931, with white margins and four pixels per module.
        ctx.fillStyle = 'black';
        [...'10100011010100111010111101111010001001011001101010100001010000101000010111010010000101100110101'].forEach((bar, i) => {
          if (bar === '1') ctx.fillRect(130 + i * 4, 160, 4, 160);
        });
      };
      draw();
      const stream = canvas.captureStream(10);
      window.testTrack = stream.getVideoTracks()[0];
      const timer = setInterval(() => {
        if (window.testTrack.readyState === 'ended') clearInterval(timer);
        else draw();
      }, 100);
      return stream;
    };
  }, await QRCode.toDataURL(code, { width: 320 }));
  await page.goto(base);
  await page.getByTestId('demo').click();
  await page.getByText("Today's profit").first().waitFor();
  await page.locator('.driver-popover').waitFor({ timeout: 2500 }).catch(() => {});
  for (let i = 0; i < 10 && await page.locator('.driver-popover').count(); i++) {
    await page.locator('.driver-popover-next-btn').click();
    await page.waitForTimeout(200);
  }
  await page.goto(base + '#/stock');
  await page.getByRole('button', { name: 'Scan to find' }).click();
  await page.locator('video').waitFor();
  assert.ok(await page.locator('video').evaluate(v => v.clientHeight >= 360));
  await page.waitForFunction(expected => [...document.querySelectorAll('input')].some(i => i.value === expected), code);
  assert.equal(await page.locator('video').count(), 0);
  await page.waitForFunction(() => window.testTrack.readyState === 'ended');
  assert.equal(await page.evaluate(() => window.requestedWidth), 1280);
  await page.getByRole('button', { name: 'Scan to find' }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('input')].some(i => i.value === '4006381333931'));
  await page.waitForFunction(() => window.testTrack.readyState === 'ended');
  assert.match(await page.getByTestId('scan-result').innerText(), /Barcode read.*No matching product/);
  assert.match(await page.getByTestId('scan-result').innerText(), /4006381333931/);
  assert.ok(await page.getByTestId('scan-result').evaluate(e => e.getBoundingClientRect().bottom <= innerHeight));
  console.log('QR and EAN-13 passed with an unresponsive native detector. Both camera tracks released.');
} finally {
  await browser.close();
  await server.close();
}
