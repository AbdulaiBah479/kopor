import { explicitTotal } from '../../supabase/functions/_shared/amount';
import { describe, expect, it, vi } from 'vitest';
import { clearRepayment } from '@/ai/parser';
import { collectSpeech } from '../../supabase/functions/_shared/collectSpeech';

const heard = 'Mohamed dɔn pe tri tawzin.';
const contacts = ['Mohamed Bangura'];
describe('payment preview', () => {
  it('understands a clear Krio repayment from agreeing versions without cloud parsing', () => {
    expect(clearRepayment([heard, 'Mohamed don pay 3000', ''], contacts)).toMatchObject({
      name: contacts[0], amount: 300000, action: 'payment_received',
    });
  });
  it('does not shortcut conflicting amounts, ambiguous names, or negation', () => {
    expect(clearRepayment([heard, 'Mohamed don pe 300'], contacts)).toBeNull();
    expect(clearRepayment([heard], [...contacts, 'Mohamed Kamara'])).toBeNull();
    expect(clearRepayment(['Mohamed never pay 3000'], contacts)).toBeNull();
    expect(clearRepayment([heard], [])).toBeNull();
  });
});

describe('slow speech providers', () => {
  const stalled = new Promise<never>(() => {});
  it('does not block on an unresponsive listener after a clear Krio result', async () => {
    vi.useFakeTimers();
    try {
      const reply = collectSpeech(stalled, Promise.resolve(heard), Promise.resolve('alternate'), () => true);
      await vi.advanceTimersByTimeAsync(1500);
      expect(await reply).toEqual([null, heard, 'alternate']);
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });
  it('includes a delayed alternate inside the grace period', async () => {
    vi.useFakeTimers();
    try {
      const delayed = new Promise<string>((resolve) => setTimeout(() => resolve('Mohamed don pe 300'), 1200));
      const reply = collectSpeech(stalled, Promise.resolve(heard), delayed, () => true);
      await vi.advanceTimersByTimeAsync(1500);
      const [, main, alternate] = await reply;
      expect(alternate).toBe('Mohamed don pe 300');
      expect(clearRepayment([main!, alternate!], contacts)).toBeNull();
    } finally { vi.useRealTimers(); }
  });
  it('keeps available fallback speech at the deadline', async () => {
    vi.useFakeTimers();
    try {
      const reply = collectSpeech(Promise.reject(new Error('offline')), stalled, Promise.resolve(heard), () => false);
      await vi.advanceTimersByTimeAsync(15000);
      expect(await reply).toEqual([null, null, heard]);
    } finally { vi.useRealTimers(); }
  });
  it('returns immediately when all listeners finish', async () => {
    const first = { text: 'hello', provider: 'test' };
    expect(await collectSpeech(Promise.resolve(first), Promise.resolve(null), Promise.resolve(null), () => false)).toEqual([first, null, null]);
  });
});

describe('speech timing with a slow third listener', () => {
  it('finishes immediately on two matching clear totals', async () => {
    vi.useFakeTimers();
    try {
      const text = 'Sold two bags of rice for 500 Orange Money';
      const reply = collectSpeech(Promise.resolve({ text, provider: 'test' }), Promise.resolve(text), new Promise(() => {}), explicitTotal);
      await vi.advanceTimersByTimeAsync(0);
      expect(vi.getTimerCount()).toBe(0);
      expect((await reply)[1]).toBe(text);
    } finally { vi.useRealTimers(); }
  });
  it('bounds the wait after one clear price if the other main listener failed', async () => {
    vi.useFakeTimers();
    try {
      const text = 'A sɛl tu bag rɛs fɔ 500';
      const reply = collectSpeech(Promise.resolve({ text, provider: 'test' }), Promise.resolve(null), new Promise(() => {}), explicitTotal);
      await vi.advanceTimersByTimeAsync(1500);
      expect(vi.getTimerCount()).toBe(0);
      expect((await reply)[0]?.text).toBe(text);
    } finally { vi.useRealTimers(); }
  });
  it('does not mistake a quantity or pack size for an explicit total', () => {
    expect(explicitTotal('Sold 2 bags of rice 50kg')).toBe(false);
  });
});
