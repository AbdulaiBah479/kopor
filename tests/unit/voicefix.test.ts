import { describe, expect, it } from 'vitest';
import { parseLocal } from '@/ai/parser';
import { keepsMeaning } from '@/ai/assistant';

const book = { contacts: [{ name: 'Aminata Sesay' }, { name: 'Mohamed Bangura' }], products: [{ name: 'Palm oil 4L' }, { name: 'Milk tin' }] } as never;

describe('AI transcript correction is only accepted when it keeps the meaning', () => {
  it('accepts fixing a misheard name and spelling', () => {
    expect(keepsMeaning('Amin Adicesse took 2 tins of palm oil, 360 liones, on credit.', 'Aminata Sesay took 2 tins of palm oil, 360 Leones, on credit.', book)).toBe(true);
    expect(keepsMeaning('Mohammed don pay 250', 'Mohamed don pay 250', book)).toBe(true);
  });
  it('rejects a rewrite that drops the amount or invents a product (the bug that was seen)', () => {
    expect(keepsMeaning('Aminatta took 2 tins of palm oil, 360 Leones, on credit', 'Aminata tek Milk tin', book)).toBe(false);
  });
  it('rejects a changed amount or a changed action', () => {
    expect(keepsMeaning('Sold 3 bags rice 2550 cash', 'Sold 3 bags rice 2050 cash', book)).toBe(false);
    expect(keepsMeaning('Mohamed don pay 250', 'Mohamed took 250 on credit', book)).toBe(false);
  });
  it('fills words Whisper skipped from the second listener (Gemini), but never invents an amount', () => {
    const whisper = 'Aminata Sesay took 2 tins of palm oil on credit.';
    const gemini = 'Aminata Sesay took 2 tins of palm oil, 360 Leones, on credit.';
    expect(keepsMeaning(whisper, gemini, book, gemini)).toBe(true);
    expect(keepsMeaning(whisper, 'Aminata Sesay took 2 tins of palm oil, 500 Leones, on credit.', book, gemini)).toBe(false);
    expect(keepsMeaning('Aminata Sesay took tins of palm oil on credit', 'Aminata Sesay took tins of palm oil, 500 Leones, on credit', book)).toBe(false);
    expect(keepsMeaning('Mohamed don pay tri hundred', 'Mohamed don pay 300', book)).toBe(true);
    // When the two versions disagree on the amount, either heard amount is allowed, a third is not.
    expect(keepsMeaning('Sold rice 2550 cash', 'Sold rice 2500 cash', book, 'Sold rice 2500 cash')).toBe(true);
    expect(keepsMeaning('Sold rice 2550 cash', 'Sold rice 2000 cash', book, 'Sold rice 2500 cash')).toBe(false);
  });
  it('the Krio listener (third version) can supply the amount and Krio words, but not invent them', () => {
    // Whisper missed the amount; the Krio listener heard "tri tawzin" (3000).
    expect(keepsMeaning('Mohamed don pay', 'Mohamed don pay 3000', book, '', 'mohamed dɔn pe tri tawzin')).toBe(true);
    expect(keepsMeaning('Mohamed don pay', 'Mohamed don pay 5000', book, '', 'mohamed dɔn pe tri tawzin')).toBe(false);
    expect(keepsMeaning('Sold rice 2550 cash', 'Sold rice 2500 cash', book, 'Sold rice 2550 cash', 'sɛl rays 2500 kash')).toBe(true);
  });
  it('rejects a translation or summary', () => {
    expect(keepsMeaning('Spent 200 on transport today for the shop', 'A spɛn 200 fɔ transpɔt', book)).toBe(false);
  });
});

describe('Krio voice entry', () => {
  it.each([
    ['Mohamed dɔn pe tri tawzin, ɛn tu ɔndrɛd.', 3200],
    ['Mohamed don pe wan ondred an siksti.', 160],
    ['Mohamed don pe ninety-five.', 95],
    ['Mohamed don pe Le 2,500.50.', 2500.5],
  ] as const)('reads %s', (text, amount) => {
    expect(parseLocal(text, { contacts: [], products: [] })).toMatchObject({ action: 'payment_received', amount: amount * 100 });
  });
  it('rejects an invented quantity and allows a second listener to confirm it', () => {
    const first = 'Sold 2 milk tin 400 cash';
    const other = 'Sold 5 milk tin 400 cash';
    expect(keepsMeaning(first, other, book)).toBe(false);
    expect(keepsMeaning(first, other, book, other)).toBe(true);
  });
});
