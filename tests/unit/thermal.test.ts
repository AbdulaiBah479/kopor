import { expect, it } from 'vitest';
import { receiptBytes } from '@/features/printer';
import type { Book } from '@/domain/book';
import type { Txn } from '@/db/schema';

it.each([58, 80] as const)('encodes the demo sale on %i mm paper', (width) => {
  const book = { org: { name: 'DEMO SHOP' } } as Book;
  const txn = { id: 'abcd1234abcd', date: '2027-01-02', type: 'in', method: 'cash', amount: 50000,
    items: [{ qty: 2, name: 'Rice', price: 25000 }] } as Txn;
  const bytes = receiptBytes(book, { txn }, (key) => key.split('.').pop()!, width);
  const text = new TextDecoder().decode(bytes);
  expect(text).toContain('DEMO SHOP');
  expect(text).toContain('2 x Rice');
  expect(text).toMatch(/total +Le *500/);
  expect(text).toContain('ABCD-1234-ABCD');
  expect(text).toContain('#/r/ABCD-1234-ABCD');
  expect(text).toContain(String.fromCharCode(29, 86));
});
