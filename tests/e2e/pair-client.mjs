// Test-only browser entry. Vite substitutes the transport, never the sync or sale logic.
import { PermissionError } from '@/db/permissions';
import { db } from '@/db/schema';
import { recordSale } from '@/domain/cash';
import { saveProduct } from '@/domain/stock';
import { syncNow, onSyncState } from '@/cloud/sync';

const orgId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
let state;
onSyncState(s => { state = s; });
const call = async body => {
  const response = await fetch(location.pathname, { method: 'POST', body: JSON.stringify(body) });
  if (!response.ok) throw Error('Local test service ' + response.status);
  return response.json();
};
window.testTransport = {
  auth: { getSession: async () => ({ data: { session: {} } }) },
  functions: { invoke: async () => ({}) },
  rpc: () => ({ abortSignal: async () => ({ data: 'ok' }) }),
  from(table) {
    let cursor, limit;
    return {
      upsert: rows => call({ table, rows }),
      select() { return this; },
      gt(key, value) { cursor = value; return this; },
      order() { return this; },
      limit(n) { limit = n; return this; },
      eq(key, value) { return call({ table, cursor, limit, key, value }); },
    };
  },
};
const product = { name: 'Rice', price: 25000, cost: 20000, opening: 10, low_at: 1, unit: 'bag' };
async function run() {
  const { role } = await call({ ready: true });
  const ctx = { role, orgId, memberId: role === 'owner' ? 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' : 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', memberName: role, branchId: null };
  const sync = async () => {
    await syncNow(orgId);
    if (state.status !== 'idle') throw Error(state.error || state.status);
  };
  if (role === 'owner') {
    if (await db.transactions.count() || await db.products.count()) throw Error('Expected fresh origin');
    await saveProduct(ctx, product);
    await sync();
    await call({ stage: 'seeded' });
    await sync();
  } else {
    await sync();
    let denied = false;
    try { await saveProduct(ctx, { ...product, name: 'Restricted' }); } catch (e) { denied = e instanceof PermissionError; }
    if (!denied || await db.products.count() !== 1) throw Error('Role check failed');
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    await recordSale(ctx, { items: [{ name: 'Rice', qty: 2 }], method: 'cash' });
    await syncNow(orgId);
    if (state.status !== 'offline' || await db.transactions.where('dirty').equals(1).count() !== 1) throw Error('Offline queue failed');
    delete navigator.onLine;
    await call({ stage: 'offline' });
    await sync();
    // Resend the same transaction and movement as if the first acknowledgement was lost.
    await db.transactions.toCollection().modify({ dirty: 1 });
    await db.stock_moves.where('org_id').equals(orgId).filter(m => m.reason === 'sale').modify({ dirty: 1 });
    await sync();
  }
  await sync();
  const tx = await db.transactions.toArray(), moves = await db.stock_moves.toArray();
  const report = { sales: tx.length, amount: tx[0]?.amount, remaining: moves.reduce((n, m) => n + m.qty, 0),
    moves: moves.length, pending: [...tx, ...moves].filter(r => r.dirty).length };
  await db.delete();
  document.body.textContent = 'Kopor test complete. You can close this tab.';
  await call({ report });
}
run().catch(async e => {
  document.body.textContent = 'Kopor test stopped.';
  await call({ error: String(e.message).slice(0, 120) });
});
