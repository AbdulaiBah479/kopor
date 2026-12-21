// Simulated camera. Use the bundled decoder on an actual QR pattern, without device permissions.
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
    Object.defineProperty(window, 'BarcodeDetector', { value: undefined });
    navigator.mediaDevices.getUserMedia = async () => {
      const img = new Image();
      img.src = image;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 480;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, 640, 480);
      ctx.drawImage(img, 160, 80);
      const stream = canvas.captureStream(10);
      window.testTrack = stream.getVideoTracks()[0];
      const timer = setInterval(() => {
        if (window.testTrack.readyState === 'ended') clearInterval(timer);
        else ctx.drawImage(img, 160, 80);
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
  await page.waitForFunction(expected => [...document.querySelectorAll('input')].some(i => i.value === expected), code);
  assert.equal(await page.locator('video').count(), 0);
  await page.waitForFunction(() => window.testTrack.readyState === 'ended');
  console.log('Stock search decoded the sample QR and released the simulated camera.');
} finally {
  await browser.close();
  await server.close();
}
