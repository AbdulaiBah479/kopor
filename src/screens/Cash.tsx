import { UsdHelper, usdNote, usdToLe } from '@/ui/Usd';
import { BudgetsCard } from '@/ui/Budgets';
import { budgetStatus } from '@/domain/budgets';
import { JarsSheet, jarShares } from '@/ui/Jars';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/lib/tx';
import { receiptCode, receiptLink, receiptMessage } from '@/domain/receipt';
import { APP_URL } from '@/lib/links';

import { useApp, useBook } from '@/state/app';
import { haptic, useOverlay } from '@/ui/overlay';
import { ProductTiles, MethodChips, addToCart } from '@/ui/Pos';
import { txnIcon } from '@/ui/txnIcon';
import { ScanButton } from '@/ui/ScanButton';
import { Page } from '@/ui/Shell';
import { Icon } from '@/ui/Icon';
import { Empty, Field, ItemsEditor, Money, MoneyInput, Seg, useDate, Verified } from '@/ui/widgets';
import { ScanToggle, TotalsBlock, ActionButton } from '@/ui/extras';
import { formatMoney } from '@/lib/money';
import { today, addDays, monthStart } from '@/lib/dates';
import type { LineItem, Method, Txn } from '@/db/schema';
import { recordSale, recordExpense, deleteTxn, summary, topProducts, itemsLabel, itemsTotal, EXPENSE_CATEGORIES, METHODS } from '@/domain/cash';
import { computeTotals, taxSettings } from '@/domain/tax';
import { recordReturn, returnedQty } from '@/domain/returns';
import { expectedCash, expectedMomo, closeDay, lastClosing, cashSinceLastCount, handOver } from '@/domain/closing';
import { loyaltyFor } from '@/domain/loyalty';
import { DeleteButton, useEntryConfirm } from './Credit';
import { waLink } from '@/lib/phone';
import { shareText } from '@/lib/share';
import { creditTotals } from '@/domain/credit';

type Range = 'today' | 'week' | 'month' | 'all';
const rangeDates = (r: Range): [string, string] => {
  const now = today();
  return r === 'today' ? [now, now] : r === 'week' ? [addDays(now, -6), now] : r === 'month' ? [monthStart(now), now] : ['0000-00-00', '9999-12-31'];
};

export function CashBook() {
  const { t } = useTranslation();
  const book = useBook();
  const { can } = useApp();
  const { openSheet } = useOverlay();
  const { fmt } = useDate();
  const [range, setRange] = useState<Range>('week');
  const [from, to] = rangeDates(range);
  const s = summary(book, from, to);
  const top = topProducts(book, from, to, 3);
  const entries = book.txns.filter((x) => x.date >= from && x.date <= to).sort((a, b) => b.date.localeCompare(a.date) || b.created_at - a.created_at);
  const days = new Map<string, Txn[]>();
  for (const e of entries) days.set(e.date, [...(days.get(e.date) ?? []), e]);
  const contactName = (id: string | null) => book.contacts.find((c) => c.id === id)?.name;
  const methodTotal = Object.values(s.byMethod).filter((v) => v > 0).reduce((a, b) => a + b, 0);
  const rel = (d: string) => (d === today() ? t('common.today') : d === addDays(today(), -1) ? t('common.yesterday') : fmt(d));
  const last = lastClosing(book);
  const label = (e: Txn) => e.type === 'in' ? itemsLabel(e.items) || e.note || t('categories.sale') : e.category === 'refund' ? `${t('returns.refund')}: ${itemsLabel(e.items)}` : t(`categories.${e.category}`);

  return (
    <Page guide="cash" title={t('cash.title')} sub={t('cash.sub')} right={can('record') && <ScanButton prefer="sale" />}
      after={can('record') && (
        <div className="sticky-actions"><div className="btn-row">
          <button className="btn get" data-testid="new-sale" onClick={() => openSheet(t('cash.newSale'), <SaleSheet />)}><Icon name="plus" size={18} /> {t('home.sale')}</button>
          <button className="btn give" data-testid="new-expense" onClick={() => openSheet(t('cash.newExpense'), <ExpenseSheet />)}><Icon name="minus" size={18} /> {t('home.expense')}</button>
        </div></div>
      )}>
      <Seg value={range} onChange={setRange} options={[['today', t('common.today')], ['week', t('cash.range7')], ['month', t('cash.rangeMonth')], ['all', t('common.all')]]} />
      <div className="grid3">
        <div className="stat"><div className="k">{t('cash.sales')}</div><div className="v"><Money compact v={s.sales} className="good" /></div></div>
        <div className="stat"><div className="k">{t('cash.expenses')}</div><div className="v"><Money compact v={s.expenses} className="bad" /></div></div>
        <div className="stat"><div className="k">{t('cash.profit')}</div><div className="v"><Money compact v={s.profit} className={s.profit < 0 ? 'bad' : ''} /></div></div>
      </div>
      {(s.tax > 0 || s.refunds > 0 || s.discounts > 0) && (
        <div className="card flat small row between" style={{ flexWrap: 'wrap' }}>
          {s.tax > 0 && <span>{t('tax.collected')}: <b className="num">{formatMoney(s.tax)}</b></span>}
          {s.discounts > 0 && <span>{t('tax.discounts')}: <b className="num">{formatMoney(s.discounts)}</b></span>}
          {s.refunds > 0 && <span>{t('returns.refunds')}: <b className="num">{formatMoney(s.refunds)}</b></span>}
        </div>
      )}
      {can('close') && (
        <button className="card row" style={{ border: 0, font: 'inherit', textAlign: 'left', cursor: 'pointer', color: 'inherit' }} data-testid="close-day"
          onClick={() => openSheet(t('closing.title'), <CloseDaySheet />)}>
          <div className="avatar" style={{ background: 'var(--brand-soft)', color: 'var(--brand)' }}><Icon name="lock" size={18} /></div>
          <div className="spacer"><b>{t('closing.title')}</b>
            <div className="small muted">{last ? t('closing.last', { date: fmt(last.date), diff: formatMoney(last.difference, { sign: true }) }) : t('closing.help')}</div></div>
          <Icon name="chev" />
        </button>
      )}
      {can('close') && book.members.filter((m) => m.active && !m.deleted).length > 1 && (
        <button className="card row" style={{ border: 0, font: 'inherit', textAlign: 'left', cursor: 'pointer', color: 'inherit' }} data-testid="handover"
          onClick={() => openSheet(t('handover.title'), <HandoverSheet />)}>
          <div className="avatar" style={{ background: 'var(--brand-soft)', color: 'var(--brand)' }}><Icon name="swap" size={18} /></div>
          <div className="spacer"><b>{t('handover.title')}</b><div className="small muted">{t('handover.sub')}</div></div>
          <Icon name="chev" />
        </button>
      )}
      {methodTotal > 0 && (
        <div className="card method-bars">
          <h2>{t('cash.byMethod')}</h2>
          {Object.entries(s.byMethod).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([m, v]) => (
            <div className="row" key={m}><span>{t(`methods.${m}`)}</span><div className="meter"><i style={{ width: `${(v / methodTotal) * 100}%` }} /></div><b className="num small">{formatMoney(v)}</b></div>
          ))}
        </div>
      )}
      {top.length > 0 && <div className="card flat small"><b>{t('cash.bestSellers')}:</b> {top.map((p) => `${p.name} (${formatMoney(p.amount)})`).join(' · ')}</div>}
      {can('reports') && <BudgetsCard />}
      <div className="list">
        {entries.length ? [...days].map(([date, rows]) => (
          <div key={date}>
            <div className="day-head"><span>{rel(date)}</span><span className="num">{formatMoney(rows.reduce((a, e) => a + (e.type === 'in' ? e.amount : -e.amount), 0), { sign: true })}</span></div>
            {rows.map((e) => (
              <button key={e.id} type="button" className="item" style={{ width: '100%', border: 0, textAlign: 'left', font: 'inherit' }} onClick={() => openSheet(label(e), <TxnSheet txn={e} />)}>
                <div className="avatar" style={{ background: e.type === 'in' ? 'var(--good-soft)' : 'var(--warn-soft)', color: e.type === 'in' ? 'var(--good)' : 'var(--warn)' }}><Icon name={txnIcon(e)} size={18} /></div>
                <div className="main">
                  <div className="t">{label(e)} <Verified id={e.verified_ref} /></div>
                  <div className="s">{t(`methods.${e.method}`)}{e.contact_id && ` · ${contactName(e.contact_id) ?? ''}`}{e.type === 'out' && e.category !== 'refund' && e.note && ` · ${e.note}`}</div>
                </div>
                <div className={`amt num ${e.type === 'in' ? 'good' : 'bad'}`}>{e.type === 'in' ? '+' : '-'}{formatMoney(e.amount)}</div>
              </button>
            ))}
          </div>
        )) : <Empty icon="cash" title={t('cash.nothing')} text={t('cash.nothingHelp')} />}
      </div>
      <div style={{ height: 56 }} />
    </Page>
  );
}

export function SaleSheet({ prefill = {} }: { prefill?: { items?: Partial<LineItem>[]; amount?: number; method?: Method; customer?: string; note?: string } }) {
  const { t } = useTranslation();
  const book = useBook();
  const { ctx } = useApp();
  const { closeSheet, toast, fail } = useOverlay();
  const [items, setItems] = useState<Partial<LineItem>[]>(prefill.items ?? []);
  const [amount, setAmount] = useState(prefill.amount ?? 0);
  const [discount, setDiscount] = useState(0);
  const [method, setMethod] = useState<Method>(prefill.method ?? 'cash');
  const [customer, setCustomer] = useState(prefill.customer ?? '');
  const confirm = useEntryConfirm();
  const [note, setNote] = useState(prefill.note ?? '');
  const [date, setDate] = useState(today());
  const [amountKey, setAmountKey] = useState(0);
  const real = items.filter((i) => i.name?.trim());
  const hasItems = real.length > 0;
  const tax = taxSettings(book.org);
  const loyal = loyaltyFor(book, customer);
  const totals = hasItems
    ? computeTotals(itemsTotal(real.map((i) => ({ product_id: null, name: '', cost: 0, qty: i.qty ?? 0, price: i.price ?? 0 }))), discount, tax)
    : computeTotals(amount, discount, { ...tax, inclusive: true });

  const addScanned = (code: string) => {
    const p = book.products.find((x) => (x.sku && x.sku === code) || x.name.toLowerCase() === code.toLowerCase());
    if (!p) { toast(t('scan.notFound', { code })); return; }
    const idx = items.findIndex((i) => i.product_id === p.id);
    if (idx >= 0) setItems(items.map((i, k) => (k === idx ? { ...i, qty: (i.qty ?? 0) + 1 } : i)));
    else setItems([...items.filter((i) => i.name?.trim()), { product_id: p.id, name: p.name, qty: 1, price: p.price }]);
  };

  return (
    <form className="form" data-testid="sale-form" onSubmit={async (e) => {
      e.preventDefault();
      try {
        const txn = await recordSale(ctx, { items, amount, discount, method, customer, note, date });
        // Sold on credit to a customer with a phone: offer the WhatsApp confirmation of what they now owe.
        const c = method === 'credit' ? book.contacts.find((x) => x.name.toLowerCase() === customer.trim().toLowerCase()) : undefined;
        // A loyalty reward given: offer the customer a thank-you message (WhatsApp) saying what they saved.
        const loyalC = loyal?.due && discount > 0 ? book.contacts.find((x) => x.name.toLowerCase() === customer.trim().toLowerCase()) : undefined;
        const thanks = loyalC?.phone ? { label: t('loyalty.sendThanks'), href: waLink(loyalC.phone, t('loyalty.thanksMsg', { name: loyalC.name.split(' ')[0], business: book.org.name, amount: formatMoney(discount), n: loyal!.visits }), book.org.country_code) } : undefined;
        const share = c ? confirm(c, 'gave', txn.amount, itemsLabel(txn.items) || note) : thanks;
        closeSheet(); toast(t(method === 'credit' ? 'cash.creditSaved' : 'cash.saleSaved'), { undo: () => deleteTxn(ctx, txn.id), share });
      } catch (err) { fail(err); }
    }}>
      <ProductTiles book={book} items={items} onAdd={(p) => { setItems(addToCart(items, p)); haptic(8); }} />
      <ScanToggle onCode={addScanned} />
      <ItemsEditor items={items} onChange={setItems} products={book.products} subtotal={!!(totals.discount || totals.tax)} />
      {!hasItems && <Field label={t('cash.amountAuto')}><MoneyInput key={amountKey} big value={amount} onChange={setAmount} name="amount" /></Field>}
      {!hasItems && <UsdHelper onUse={(le, n) => { setAmount(le); setAmountKey((k) => k + 1); setNote((x) => `${x} ${n}`.trim()); }} />}
      <TotalsBlock totals={totals} book={book} />
      <Field label={t('cash.method')}><MethodChips value={method} onChange={setMethod} methods={METHODS} /></Field>
      {(method === 'credit' || customer) && (
        <Field label={t('cash.customer')}><input name="customer" list="dl-contacts" autoComplete="off" value={customer} placeholder={method === 'credit' ? '' : t('common.optional')} onChange={(e) => setCustomer(e.target.value)} required={method === 'credit'} /></Field>
      )}
      <datalist id="dl-contacts">{book.contacts.map((c) => <option key={c.id} value={c.name} />)}</datalist>
      {loyal?.due && (
        <div className="alert info" data-testid="loyalty">
          <Icon name="spark" />
          <div className="stack" style={{ gap: 6 }}><span>{t('loyalty.due', { name: customer.trim(), n: loyal.visits, pct: loyal.pct })}</span>
            {!discount && <button type="button" className="btn sm" onClick={() => setDiscount(Math.round(((hasItems ? totals.subtotal : amount) * loyal.pct) / 100))}>{t('loyalty.apply', { pct: loyal.pct })}</button>}</div>
        </div>
      )}
      <details className="more-details" open={!!(discount || note || date !== today())}>
        <summary>{t('pos.more')}</summary>
        <Field label={t('tax.discount')}><MoneyInput value={discount} onChange={setDiscount} name="discount" /></Field>
        {method !== 'credit' && !customer && <Field label={t('cash.customer')}><input name="customer" list="dl-contacts" autoComplete="off" value={customer} placeholder={t('common.optional')} onChange={(e) => setCustomer(e.target.value)} /></Field>}
        <div className="grid2">
          <Field label={t('common.date')}><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label={t('common.note')}><input name="note" value={note} placeholder={t('common.optional')} onChange={(e) => setNote(e.target.value)} /></Field>
        </div>
      </details>
      <button className="btn get block sticky-submit" disabled={!(totals.total > 0)}><Icon name="check" size={18} /> {t('cash.saveSale')}{totals.total > 0 ? ` · ${formatMoney(totals.total)}` : ''}</button>
    </form>
  );
}

export function ExpenseSheet({ prefill = {} }: { prefill?: { amount?: number; category?: string; note?: string; method?: Method } }) {
  const { t } = useTranslation();
  const { ctx } = useApp();
  const { closeSheet, toast, fail } = useOverlay();
  const [f, setF] = useState<{ amount: number; category: string; method: Method; note: string; date: string; usdKey?: number }>({ amount: prefill.amount ?? 0, category: prefill.category ?? 'other', method: prefill.method ?? 'cash', note: prefill.note ?? '', date: today() });
  return (
    <form className="form" data-testid="expense-form" onSubmit={async (e) => {
      e.preventDefault();
      try {
        const txn = await recordExpense(ctx, f);
        closeSheet(); toast(t('cash.expenseSaved'), { undo: () => deleteTxn(ctx, txn.id) });
        const { loadBook } = await import('@/domain/book');
        const after = await loadBook(ctx.orgId, ctx.branchId);
        const b = after && budgetStatus(after).find((l) => l.category === f.category && l.state !== 'ok');
        if (b) toast(t(b.state === 'over' ? 'budget.over' : 'budget.near', { amount: formatMoney(Math.abs(b.limit - b.spent)), pct: b.pct }), { tone: b.state === 'over' ? 'error' : 'info' });
      } catch (err) { fail(err); }
    }}>
      <Field label={t('common.amount')}><MoneyInput key={f.usdKey ?? 0} big autoFocus required value={f.amount} onChange={(amount) => setF({ ...f, amount })} name="amount" /></Field>
      <UsdHelper onUse={(le, n) => setF((x) => ({ ...x, amount: le, note: `${x.note} ${n}`.trim(), usdKey: (x.usdKey ?? 0) + 1 }))} />
      <Field label={t('cash.category')}>
        <select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{t(`categories.${c}`)}</option>)}</select>
      </Field>
      <Field label={t('cash.paidWith')}>
        <select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value as Method })}>{METHODS.filter((m) => m !== 'credit').map((m) => <option key={m} value={m}>{t(`methods.${m}`)}</option>)}</select>
      </Field>
      <div className="grid2">
        <Field label={t('common.date')}><input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label={t('common.note')}><input value={f.note} placeholder={t('common.optional')} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      </div>
      <button className="btn give block"><Icon name="check" size={18} /> {t('cash.saveExpense')}</button>
    </form>
  );
}

function TxnSheet({ txn }: { txn: Txn }) {
  const { t } = useTranslation();
  const book = useBook();
  const { ctx, can } = useApp();
  const { toast, fail, openSheet } = useOverlay();
  const { fmt } = useDate();
  const printReceipt = async () => {
    try {
      const p = await import('@/features/printer');
      const settings = await p.getPrinter();
      await p.printBytes(p.receiptBytes(book, { txn }, tx(t), settings.width));
      toast(t('printer.sent'));
    } catch (e) { fail(e); }
  };
  return (
    <div className="stack">
      <div className="card flat">
        <div className="row between"><b className="num" style={{ fontSize: 22 }}>{formatMoney(txn.amount)}</b><span className="badge">{t(`methods.${txn.method}`)}</span></div>
        <div className="muted small">{fmt(txn.date)} · {txn.category === 'refund' ? t('returns.refund') : t(`categories.${txn.category}`)}{txn.note && ` · ${txn.note}`}</div>
        {txn.items.length > 0 && (
          <table style={{ width: '100%', marginTop: 8, fontSize: 14 }}><tbody>
            {txn.items.map((i, k) => <tr key={k}><td>{i.name}</td><td className="num" style={{ textAlign: 'right' }}>{i.qty}</td><td className="num" style={{ textAlign: 'right' }}>{formatMoney(i.qty * i.price)}</td></tr>)}
          </tbody></table>
        )}
        {(txn.discount || txn.tax) ? <div className="small muted" style={{ marginTop: 6 }}>{txn.discount ? `${t('tax.discount')} ${formatMoney(txn.discount)} · ` : ''}{txn.tax ? `${t('tax.tax')} ${formatMoney(txn.tax)}` : ''}</div> : null}
      </div>
      {txn.type === 'in' && (() => {
        // A receipt anyone can check: its code, and a message with the check link for the customer.
        const phone = txn.contact_id ? book.contacts.find((c) => c.id === txn.contact_id)?.phone : '';
        const msg = receiptMessage(tx(t), book.org.name, txn, (n) => formatMoney(n), receiptLink(APP_URL, txn.id));
        return (
          <>
            <div className="small muted num" data-testid="receipt-code">{t('rcpt.code')}: {receiptCode(txn.id)}</div>
            {phone ? <a className="btn primary block" href={waLink(phone, msg, book.org.country_code)} target="_blank" rel="noopener noreferrer"><Icon name="chat" size={18} /> {t('rcpt.send')}</a>
              : <button type="button" className="btn primary block" onClick={() => shareText(msg)}><Icon name="share" size={18} /> {t('rcpt.send')}</button>}
          </>
        );
      })()}
      {txn.type === 'in' && <ActionButton icon="print" label={t('printer.print')} run={printReceipt} className="btn block" />}
      {txn.type === 'in' && txn.items.length > 0 && can('returns') && (
        <button className="btn block" onClick={() => openSheet(t('returns.title'), <ReturnSheet txn={txn} />)}><Icon name="back" size={18} /> {t('returns.title')}</button>
      )}
      {can('edit') && <><div className="small muted">{t('cash.deleteHelp')}</div><DeleteButton onDelete={async () => { await deleteTxn(ctx, txn.id); toast(t('common.deleted')); }} /></>}
    </div>
  );
}

function ReturnSheet({ txn }: { txn: Txn }) {
  const { t } = useTranslation();
  const { ctx } = useApp();
  const { closeSheet, toast, fail } = useOverlay();
  const [done, setDone] = useState<number[]>([]);
  const [qty, setQty] = useState<number[]>(txn.items.map(() => 0));
  const [method, setMethod] = useState<Method>(txn.method === 'credit' ? 'credit' : txn.method);
  useEffect(() => { returnedQty(txn.id).then(setDone); }, [txn.id]);
  return (
    <form className="form" data-testid="return-form" onSubmit={async (e) => {
      e.preventDefault();
      try {
        await recordReturn(ctx, txn.id, qty.map((q, index) => ({ index, qty: q })), { method });
        closeSheet(); toast(t('returns.saved'));
      } catch (err) { fail(err); }
    }}>
      <div className="small muted">{t('returns.help')}</div>
      {txn.items.map((it, k) => {
        const left = it.qty - (done[k] ?? 0);
        return (
          <div key={k} className="row between">
            <span>{it.name} <small className="muted">({t('returns.left', { n: left })})</small></span>
            <input name="return_qty" inputMode="decimal" style={{ width: 80 }} className="input" value={qty[k] || ''} placeholder="0" disabled={left <= 0}
              onChange={(e) => setQty(qty.map((q, i) => (i === k ? Math.min(left, Number(e.target.value) || 0) : q)))} />
          </div>
        );
      })}
      {txn.method !== 'credit' && (
        <Field label={t('returns.refundWith')}>
          <select value={method} onChange={(e) => setMethod(e.target.value as Method)}>{METHODS.filter((m) => m !== 'credit').map((m) => <option key={m} value={m}>{t(`methods.${m}`)}</option>)}</select>
        </Field>
      )}
      {txn.method === 'credit' && <div className="small muted">{t('returns.creditNote')}</div>}
      <button className="btn give block">{t('returns.confirm')}</button>
    </form>
  );
}

/** Hand the drawer to the next cashier: count it together; a shortage is the outgoing cashier's and alerts the owner. */
function HandoverSheet() {
  const { t } = useTranslation();
  const book = useBook();
  const { ctx } = useApp();
  const { closeSheet, toast, fail } = useOverlay();
  const others = book.members.filter((m) => m.active && !m.deleted && m.id !== ctx.memberId);
  const [to, setTo] = useState(others[0]?.id ?? '');
  const [counted, setCounted] = useState(0);
  const x = cashSinceLastCount(book);
  const diff = counted - x.expected;
  return (
    <form className="form" data-testid="handover-form" onSubmit={async (e) => {
      e.preventDefault();
      try { await handOver(ctx, { counted, expected: x.expected, to }); closeSheet(); toast(t('handover.saved')); } catch (err) { fail(err); }
    }}>
      <div className="small muted">{t('handover.help')}</div>
      <Field label={t('handover.to')}>
        <select name="to" value={to} onChange={(e) => setTo(e.target.value)} required>{others.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
      </Field>
      <div className="card flat stack small">
        <div className="row between"><span>{x.last ? t('handover.fromLast') : t('handover.fromStart')}</span><span className="num">{formatMoney(x.start)}</span></div>
        <div className="row between"><span>{t('closing.cashSales')}</span><span className="num">+{formatMoney(x.sales)}</span></div>
        <div className="row between"><span>{t('closing.cashOut')}</span><span className="num">-{formatMoney(x.out)}</span></div>
        <div className="row between"><b>{t('closing.expected')}</b><b className="num">{formatMoney(x.expected)}</b></div>
      </div>
      <Field label={t('handover.counted')}><MoneyInput big required value={counted} onChange={setCounted} name="counted" /></Field>
      {counted > 0 && diff !== 0 && <div className={`alert ${diff < 0 ? 'bad' : ''}`}><Icon name="alert" /><div>{diff > 0 ? t('closing.over', { amount: formatMoney(diff) }) : t('closing.short', { amount: formatMoney(-diff) })}</div></div>}
      <button className="btn primary block" disabled={!to}><Icon name="check" size={18} /> {t('handover.save')}</button>
    </form>
  );
}

function CloseDaySheet() {
  const { t } = useTranslation();
  const book = useBook();
  const { ctx } = useApp();
  const { closeSheet, openSheet, toast, fail } = useOverlay();
  const [float, setFloat] = useState(0);
  const [counted, setCounted] = useState(0);
  const [note, setNote] = useState('');
  const [usd, setUsd] = useState({ amount: '', rate: '' });
  const usdLe = Number(usd.amount) > 0 && Number(usd.rate) > 0 ? usdToLe(Number(usd.amount), Number(usd.rate)) : 0;
  const x = expectedCash(book, today(), float);
  const diff = counted + usdLe - x.expected;
  const momoExp = expectedMomo(book);
  const [momo, setMomo] = useState<Record<string, number>>({});
  return (
    <form className="form" data-testid="close-form" onSubmit={async (e) => {
      e.preventDefault();
      try {
        const checked = Object.fromEntries(Object.entries(momoExp).filter(([k]) => momo[k] !== undefined).map(([k, v]) => [k, { expected: v ?? 0, counted: momo[k] }]));
        // Dollar notes in the drawer count at the rate typed, and the note keeps how many dollars there were.
        const usdText = usdLe ? usdNote(Number(usd.amount), Number(usd.rate)) : '';
        await closeDay(ctx, { openingFloat: float, counted: counted + usdLe, expected: x.expected, note: `${note} ${usdText}`.trim(), momo: checked });
        // A day summary the owner can send to themselves or a partner on WhatsApp.
        const d = today(), s = summary(book, d, d), owed = creditTotals(book).get, top = topProducts(book, d, d, 3);
        const text = t('closing.summary', {
          business: book.org.name, date: d, sales: formatMoney(s.sales), expenses: formatMoney(s.expenses), profit: formatMoney(s.profit),
          counted: formatMoney(counted + usdLe), diff: formatMoney(diff, { sign: true }), owed: formatMoney(owed),
          top: top.length ? top.map((p) => ` ×${p.qty}`).join(', ') : '—',
        });
        toast(t('closing.saved'), { share: { label: t('closing.sendSummary'), href: `https://wa.me/?text=${encodeURIComponent(text)}` } });
        // Money jars: put part of today's sales aside now, before it is spent.
        if (jarShares(book).length) openSheet(t('jars.title'), <JarsSheet />); else closeSheet();
      } catch (err) { fail(err); }
    }}>
      <div className="small muted">{t('closing.help')}</div>
      <Field label={t('closing.float')}><MoneyInput value={float} onChange={setFloat} name="float" /></Field>
      <div className="card flat stack small">
        <div className="row between"><span>{t('closing.cashSales')}</span><span className="num">+{formatMoney(x.sales)}</span></div>
        <div className="row between"><span>{t('closing.cashOut')}</span><span className="num">-{formatMoney(x.out)}</span></div>
        <div className="row between"><b>{t('closing.expected')}</b><b className="num">{formatMoney(x.expected)}</b></div>
        {x.repaid > 0 && <div className="muted">{t('closing.repaidNote', { amount: formatMoney(x.repaid) })}</div>}
      </div>
      <Field label={t('closing.counted')}><MoneyInput big required value={counted} onChange={setCounted} name="counted" /></Field>
      <details className="card flat" data-testid="usd-drawer">
        <summary className="small"><b>{t('usd.drawer')}</b></summary>
        <div className="grid2" style={{ marginTop: 8 }}>
          <label className="field"><span>{t('usd.dollars')}</span><input name="usd_counted" inputMode="decimal" value={usd.amount} placeholder="0" onChange={(e) => setUsd({ ...usd, amount: e.target.value.replace(/[^\d.]/g, '') })} onFocus={() => !usd.rate && import('@/lib/freeApis').then((m) => m.dollarRate()).then((r) => r && setUsd((u) => (u.rate ? u : { ...u, rate: r.rate.toFixed(2) }))).catch(() => {})} /></label>
          <label className="field"><span>{t('usd.rate')}</span><input name="usd_counted_rate" inputMode="decimal" value={usd.rate} placeholder="23.00" onChange={(e) => setUsd({ ...usd, rate: e.target.value.replace(/[^\d.]/g, '') })} /></label>
        </div>
        {usdLe > 0 && <div className="small">{t('usd.drawerValue', { amount: formatMoney(usdLe) })}</div>}
      </details>
      {counted + usdLe > 0 && (
        <div className={`alert ${diff < 0 ? 'bad' : ''}`} style={diff === 0 ? { background: 'var(--good-soft)' } : undefined}>
          <Icon name={diff === 0 ? 'check' : 'alert'} />
          <div>{diff === 0 ? t('closing.balanced') : diff > 0 ? t('closing.over', { amount: formatMoney(diff) }) : t('closing.short', { amount: formatMoney(-diff) })}</div>
        </div>
      )}
      {Object.keys(momoExp).length > 0 && (
        <div className="card flat stack" data-testid="momo-check">
          <b className="small">{t('momo.title')}</b>
          <div className="small muted">{t('momo.help')}</div>
          {Object.entries(momoExp).map(([k, v]) => {
            const got = momo[k];
            const d = got === undefined ? 0 : got - (v ?? 0);
            return (
              <div key={k} className="stack" style={{ gap: 4 }}>
                <Field label={t('momo.received', { network: t(`methods.${k}`), amount: formatMoney(v ?? 0) })}>
                  <MoneyInput name={`momo_${k}`} value={got ?? 0} onChange={(n) => setMomo({ ...momo, [k]: n })} />
                </Field>
                {got !== undefined && d !== 0 && <div className={`small ${d < 0 ? 'bad' : ''}`} data-testid="momo-diff">{d < 0 ? t('momo.short', { amount: formatMoney(-d) }) : t('momo.over', { amount: formatMoney(d) })}</div>}
              </div>
            );
          })}
        </div>
      )}
      <Field label={t('common.note')}><input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('common.optional')} /></Field>
      <button className="btn primary block">{t('closing.save')}</button>
    </form>
  );
}
