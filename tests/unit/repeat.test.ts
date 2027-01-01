import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/schema';
import type { Ctx } from '@/db/repo';
import { createOrg } from '@/domain/org';
import { loadBook } from '@/domain/book';
import { balances } from '@/domain/credit';
import { createInvoice } from '@/domain/invoices';
import { repeatsDue, runRepeats, setRepeat } from '@/domain/repeat';
import { addDays, today } from '@/lib/dates';
import { monthsLater } from '@/domain/instalments';

let ctx: Ctx;
const book = async () => (await loadBook(ctx.orgId))!;
beforeEach(async () => {
  await db.delete(); await db.open();
  const { org, owner } = await createOrg({ name: 'Rent Shop', type: 'shop', owner: 'Ama', phone: '076000000' });
  ctx = { orgId: org.id, memberId: owner.id, memberName: owner.name, branchId: null, role: 'owner' };
});

describe('repeat invoices', () => {
  it('makes each month that is due, once, through the normal invoice (the customer owes each month)', async () => {
    const start = monthsLater(today(), -2);
    const tpl = await createInvoice(ctx, { customer: 'Kamara School', phone: '076 555 000', items: [{ name: 'Monthly supply', qty: 1, price: 50_000 }], date: start, dueDate: addDays(start, 10), paid: false });
    await setRepeat(ctx, tpl, true);
    expect(repeatsDue(await book()).map((i) => i.id)).toEqual([tpl.id]);
    const made = await runRepeats(ctx, await book());
    expect(made.map((i) => i.date)).toEqual([monthsLater(start, 1), monthsLater(start, 2)]);   // last month and this month
    expect(made[0].due_date).toBe(addDays(made[0].date, 10));
    const b = await book();
    expect(b.invoices.find((i) => i.id === tpl.id)?.repeat_next).toBe(monthsLater(start, 3));
    expect(balances(b.ledger).get(tpl.contact_id!)).toBe(150_000);                                // three months owed
    expect(await runRepeats(ctx, b)).toHaveLength(0);                                             // nothing twice
  });
  it('only managers and owners make them, and switching off stops them', async () => {
    const tpl = await createInvoice(ctx, { customer: 'Tenant', items: [{ name: 'Rent', qty: 1, price: 100_000 }], date: monthsLater(today(), -1), paid: false });
    await setRepeat(ctx, tpl, true);
    expect(await runRepeats({ ...ctx, role: 'cashier' }, await book())).toHaveLength(0);
    await setRepeat(ctx, (await book()).invoices[0], false);
    expect(repeatsDue(await book())).toHaveLength(0);
  });
});

describe('repeat dates', () => {
  it('an invoice of the 31st stays on the last day of each month, and never drifts to the 28th', async () => {
    const { nextRepeat } = await import('@/domain/repeat');
    const dates = ['2026-10-31'];
    for (let i = 0; i < 6; i++) dates.push(nextRepeat('2026-10-31', dates[dates.length - 1]!));
    expect(dates).toEqual(['2026-10-31', '2026-11-30', '2026-12-31', '2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
  });
});

describe('months across a new year', () => {
  it('counts back and forward over January without breaking', () => {
    expect(monthsLater('2027-01-01', -2)).toBe('2026-11-01');
    expect(monthsLater('2027-01-31', -1)).toBe('2026-12-31');
    expect(monthsLater('2027-03-31', -13)).toBe('2026-02-28');
    expect(monthsLater('2026-12-15', 1)).toBe('2027-01-15');
  });
});
