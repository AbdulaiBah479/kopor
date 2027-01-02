// Shared pieces for the v2.1 features: inline barcode scanner, totals block, print/share helpers.
import { Suspense, useEffect, useRef, useState } from 'react';
import { lazyRetry } from '@/ui/lazy';
import { useTranslation } from 'react-i18next';
import { Icon } from './Icon';
import { formatMoney } from '@/lib/money';
import type { Totals } from '@/domain/tax';
import type { Book } from '@/domain/book';

const Scanner = lazyRetry(() => import('@/features/Scanner'));

/** Toggles an inline camera scanner (stays inside the current form so nothing typed is lost). */
export function ScanToggle({ onCode, label }: { onCode: (code: string) => void; label?: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const sound = useRef<AudioContext | null>(null);
  useEffect(() => () => { void sound.current?.close().catch(() => {}); }, []);
  function toggle() {
    if (!open) {
      try {
        sound.current ??= new AudioContext();
        void sound.current.resume().catch(() => {});
      } catch { /* Visual confirmation still works without audio. */ }
    } else {
      void sound.current?.close().catch(() => {});
      sound.current = null;
    }
    setOpen(!open);
  }
  function confirmScan(code: string) {
    const ctx = sound.current;
    sound.current = null;
    try {
      if (ctx?.state === 'running') {
        const tone = ctx.createOscillator(), gain = ctx.createGain(), now = ctx.currentTime;
        tone.frequency.value = 880;
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
        tone.connect(gain).connect(ctx.destination);
        tone.onended = () => { void ctx.close().catch(() => {}); };
        tone.start(); tone.stop(now + 0.13);
      } else void ctx?.close().catch(() => {});
    } catch { void ctx?.close().catch(() => {}); }
    setOpen(false);
    onCode(code);
  }
  return (
    <div className="stack">
      <button type="button" className={`btn sm ${open ? 'primary' : 'ghost'}`} onClick={toggle}>
        <Icon name="camera" size={16} /> {open ? t('common.close') : label ?? t('scan.scan')}
      </button>
      {open && (
        <Suspense fallback={<div className="muted small">{t('common.loading')}</div>}>
          <Scanner onCode={confirmScan} />
        </Suspense>
      )}
    </div>
  );
}

export function TotalsBlock({ totals, book }: { totals: Totals; book: Book }) {
  const { t } = useTranslation();
  if (!totals.discount && !totals.tax) return null;
  return (
    <div className="card flat stack small" data-testid="totals">
      <div className="row between"><span>{t('tax.subtotal')}</span><span className="num">{formatMoney(totals.subtotal)}</span></div>
      {totals.discount > 0 && <div className="row between"><span>{t('tax.discount')}</span><span className="num">-{formatMoney(totals.discount)}</span></div>}
      {totals.tax > 0 && <div className="row between"><span>{t('tax.tax')} ({book.org.tax_rate}%{book.org.tax_inclusive ? `, ${t('tax.included')}` : ''})</span><span className="num">{formatMoney(totals.tax)}</span></div>}
      <div className="row between"><b>{t('common.total')}</b><b className="num">{formatMoney(totals.total)}</b></div>
    </div>
  );
}

/** Run an async export/print action with a busy state and error toast. */
export function ActionButton({ icon, label, run, className = 'btn', testId }: { icon: string; label: string; run: () => Promise<unknown>; className?: string; testId?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" className={className} disabled={busy} data-testid={testId} onClick={async () => { setBusy(true); try { await run(); } finally { setBusy(false); } }}>
      <Icon name={icon} size={18} /> {label}
    </button>
  );
}
