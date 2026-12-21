// One camera stream shared by the platform detector and the offline ZXing fallback.
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BrowserMultiFormatReader } from '@zxing/browser';

type Detector = { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
const NativeDetector = (window as unknown as { BarcodeDetector?: new () => Detector }).BarcodeDetector;

export default function Scanner({ onCode }: { onCode: (code: string) => void }) {
  const { t } = useTranslation();
  const video = useRef<HTMLVideoElement>(null);
  const callback = useRef(onCode);
  useEffect(() => { callback.current = onCode; }, [onCode]);
  const [error, setError] = useState('');

  useEffect(() => {
    const view = video.current!;
    let stopped = false;
    let timer: number | undefined;
    let stream: MediaStream | undefined;
    const release = () => {
      stopped = true;
      window.clearInterval(timer);
      stream?.getTracks().forEach(track => track.stop());
      if (view.srcObject === stream) view.srcObject = null;
    };
    const done = (code: string) => {
      if (stopped || !code.trim()) return;
      release();
      navigator.vibrate?.(60);
      callback.current(code.trim());
    };

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } },
          audio: false,
        });
        if (stopped) { release(); return; }
        view.srcObject = stream;
        await view.play();
        if (stopped) return;
        view.scrollIntoView({ block: 'center' });
        let detector: Detector | undefined;
        try { if (NativeDetector) detector = new NativeDetector(); } catch { /* use ZXing */ }
        let pending = false;
        let ticks = 0;
        let reader: BrowserMultiFormatReader | undefined;
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        // A stalled native call must not prevent the fallback from reading a frame.
        timer = window.setInterval(() => {
          if (stopped || view.readyState < 2 || !view.videoWidth) return;
          if (detector && !pending) {
            pending = true;
            const active = detector;
            Promise.resolve().then(() => active.detect(view)).then(found => {
              if (found[0]?.rawValue) done(found[0].rawValue);
            }).catch(() => { detector = undefined; }).finally(() => { pending = false; });
          }
          ticks++;
          if (!ctx || (detector && (ticks < 6 || ticks % 3 !== 0))) return;
          reader ??= new BrowserMultiFormatReader();
          const scale = Math.min(1, 1280 / Math.max(view.videoWidth, view.videoHeight));
          const w = Math.round(view.videoWidth * scale), h = Math.round(view.videoHeight * scale);
          if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
          ctx.drawImage(view, 0, 0, w, h);
          try { done(reader.decodeFromCanvas(canvas).getText()); } catch { /* no readable code in this frame */ }
        }, 160);
      } catch (e) {
        if (stopped) return;
        release();
        setError((e as Error).name === 'NotAllowedError' ? 'scan.denied' : 'scan.noCamera');
      }
    })();
    return release;
  }, []);

  return (
    <div className="stack">
      {error ? <div role="alert" className="alert bad">{t(error)}</div> : <>
        <div className="small muted">{t('scan.help')}</div>
        <video ref={video} className="barcode-camera" muted playsInline />
      </>}
    </div>
  );
}
