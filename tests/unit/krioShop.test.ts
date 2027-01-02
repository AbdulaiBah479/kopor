import { describe, expect, it } from 'vitest';
import { groupEntry, normalizeShopSpeech, spokenSale, saleReview, localEntry, reviewSpeech, shopVocabulary, validWord, wordKey } from '@/ai/shopSpeech';
import { parseLocal } from '@/ai/parser';
import { getMeta, setMeta } from '@/db/repo';
import { removeOrgFromDevice } from '@/domain/org';
import phrases from '../fixtures/krio-shop.json';

const known = {
  contacts: ['Mohamed Bangura', 'Isatu Conteh', 'Aminata Sesay', 'Abu Kamara'],
  products: ['Rice 50kg bag', 'Palm oil 4L', 'Sugar 1kg', 'Onions', 'Maggi cubes (box)', 'Milk tin', 'Bread', 'Soap bar'],
};
const products = known.products.map((name, id) => ({ name, id: String(id) }));
const vocab = shopVocabulary(known, [], products);
describe('Krio shop phrases (written fixtures)', () => {
  it('contains 100 distinct phrases', () => {
    expect(new Set(phrases.map(row => row.text)).size).toBe(100);
  });
  it.each(phrases)('$text', ({ text, action, ...fields }) => {
    if (action === 'groups') { expect(groupEntry(text)).toBe(true); return; }
    expect(groupEntry(text)).toBe(false);
    const fast = localEntry([text], vocab);
    if (action !== 'credit_given') expect(fast).not.toBeNull();
    const { result } = reviewSpeech(fast ?? parseLocal(text, known), [text], vocab);
    if (action === 'checkQuantity') { expect(result.qty).toBe(0); return; }
    expect(result).toMatchObject({ ...fields, action, amount: (fields.amount ?? 0) * 100 });
  });
});

describe('voice safeguards', () => {
  it('interprets the build 128 A17 sale without rewriting its price', () => {
    const line = normalizeShopSpeech('A sɔl tu bag rɛs fɔ 1700, orange, moni.');
    expect(line).toBe('A sɛl tu bag rɛs fɔ 1700, Orange Money.');
    expect(spokenSale([line], vocab)).toMatchObject({ action: 'sale', qty: 2, amount: 170000, method: 'orange' });
    expect(normalizeShopSpeech('A sol')).toBe('A sol');
  });
  it('normalizes the A17 currency and payment phrases without guessing the quantity', () => {
    const input = normalizeShopSpeech('A sel su bag rɛs fɔ 500 yunz, orani moni.');
    expect(input).toBe('A sel su bag rɛs fɔ 500 leones, Orange Money.');
    expect(localEntry([input], vocab)).toMatchObject({ method: 'orange', qty: 0, amount: 50000 });
    expect(normalizeShopSpeech('Yunz paid Orani 500 cash')).toBe('Yunz paid Orani 500 cash');
  });
  it('requires corroboration for a name that sounds like a sale and keeps repayments intact', () => {
    const sale = 'A sel tu bag rice 500 Orange Money';
    const slip = 'Isatu tu bag rice 500 Orange Money';
    expect(vocab.hints).not.toContain('Isatu');
    expect(spokenSale([slip, sale], vocab)).toMatchObject({ action: 'sale', qty: 2, amount: 50000, name: '' });
    expect(spokenSale([slip], vocab)).toBeNull();
    expect(spokenSale([slip, sale.replace('500', '600')], vocab)).toBeNull();
    const entry = { ...parseLocal(sale, known), action: 'sale' as const, name: 'Isatu Conteh' };
    expect(reviewSpeech(entry, [slip], vocab, true).result.name).toBe('');
    expect(reviewSpeech({ ...entry, action: 'payment_received' }, ['Isatu paid 500'], vocab, true).result.name).toBe('Isatu Conteh');
  });
  it('recovers the A17 payment label but never silently assigns one or two bags', () => {
    expect(localEntry([phrases[95].text], vocab)).toMatchObject({ method: 'orange', qty: 0, amount: 50000 });
  });
  it('requires review for disagreement or omitted spoken methods', () => {
    const lines = ['Sold 2 bags rice 500 cash', 'Sold 3 bags rice 500 Orange Money'];
    expect(localEntry(lines, vocab)).toBeNull();
    const result = parseLocal(lines[0], known);
    expect(reviewSpeech(result, lines, vocab)).toMatchObject({ unclearMethod: true, result: { qty: 0 } });
    expect(reviewSpeech(result, ['Sold 2 bags rice 500'], vocab, true).unclearMethod).toBe(true);
    expect(reviewSpeech(result, ['Sold rice 500'], vocab).result.qty).toBe(0);
    expect(localEntry(['Sold 2 bags rice 500 each'], vocab)).toBeNull();
  });
  it('does not turn a pack size into a quantity', () => {
    const text = 'Sold rice 50kg 500 cash';
    const entry = { ...parseLocal(text, known), item: 'Rice 50kg bag' };
    expect(reviewSpeech(entry, [text], vocab).result.qty).toBe(0);
  });
  it('keeps an explicit count before a product whose name ends with a unit', () => {
    const text = '2 milk tin 50';
    expect(reviewSpeech(parseLocal(text, known), [text], vocab).result.qty).toBe(2);
  });
  it('refuses to guess a product in an ambiguous catalogue', () => {
    const two = shopVocabulary({ ...known, products: ['Rice 25kg', 'Rice 50kg'] }, [], []);
    expect(localEntry(['A sel tu bag res 500'], two)).toBeNull();
  });
  it('only applies deliberate product corrections and ignores stale product IDs', () => {
    const words = [{ phrase: 'raisi', productId: '0' }];
    expect(validWord('2 raIsi')).toBe(false);
    expect(validWord('raisi')).toBe(true);
    expect(shopVocabulary(known, words, []).product('raisi')).toBe('');
    const learned = shopVocabulary(known, words, products);
    expect(localEntry(['A sel tri bag raisi 740'], learned)).toMatchObject({ item: known.products[0], qty: 3 });
    expect(learned.hints).not.toContain('raisi');
  });
  it('removes only the deleted shop’s local words', async () => {
    const keys = [wordKey('one', 'a'), wordKey('one', 'b'), wordKey('two', 'a')];
    expect(new Set(keys).size).toBe(3);
    for (const key of keys) await setMeta(key, ['fixture']);
    await removeOrgFromDevice('one');
    expect(await Promise.all(keys.map(key => getMeta(key, [])))).toEqual([[], [], ['fixture']]);
  });
});

describe('spoken shop totals', () => {
  it('never treats a spoken quantity without a price as the amount', () => {
    const lines = ['A sel tu bag res Orange Money'];
    const sale = saleReview(lines, vocab)!;
    expect(sale).toMatchObject({ qty: 2, amount: 0, item: 'Rice 50kg bag', method: 'orange' });
    expect(reviewSpeech({ ...sale, amount: 200 }, lines, vocab, true).result.amount).toBe(0);
    expect(saleReview(['Sold two bags of rice for 500 cash'], vocab)?.amount).toBe(50000);
    expect(saleReview(['Sold two bags of rice for 1700 cash'], vocab)?.amount).toBe(170000);
  });

  it('understands a Krio price in words and standardizes the payment method', () => {
    const text = normalizeShopSpeech('A sɛl tu bag rɛs fɔ fayv ɔndrɛd leones, orenj moni.');
    expect(text).toContain('Orange Money');
    expect(localEntry([text], vocab)).toMatchObject({ amount: 50000, qty: 2, method: 'orange' });
  });
  it.each(['Afri Moni', 'Q Moni', 'kash'])('keeps %s distinct from Orange Money', method => {
    const line = 'A sel tu bag res fo 500 ' + method;
    const entry = localEntry([line], vocab)!;
    expect(entry.method).toBe(method === 'kash' ? 'cash' : method.startsWith('Afri') ? 'afrimoney' : 'qmoney');
  });
  it('requires total entry for two prices even when one voice sounds like Isatu', () => {
    const lines = ['Isatu tu bag rice 1,700 Orange Money', 'A sɛl tu bag rɛs fɔ 500 Orange Money'];
    const sale = saleReview(lines, vocab)!;
    expect(sale).toMatchObject({ action: 'sale', amount: 0, name: '', qty: 2 });
    expect(reviewSpeech({ ...sale, amount: 170000 }, lines, vocab, true).result.amount).toBe(0);
    expect(saleReview(['Sold two bags of rice for 500 cash', 'Sold two bags of sugar for 500 cash'], vocab)).toBeNull();
  });
});
