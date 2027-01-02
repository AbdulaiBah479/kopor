// Local checkout and webhook integration. No provider credentials or outgoing network calls.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { q, ORG, db, as } from './invited-shop.mjs';

if (process.exitCode) throw Error('Fixture failed');
const service = async () => {
  await q('reset role');
  await q("select set_config('request.jwt.claim.role', 'service_role', false)");
  await q('set role service_role');
};
await service();
const events = [];
let status = 'pending', level = 3;
class HttpError extends Error {
  constructor(code, message) { super(message); this.status = code; }
}
const admin = () => ({
  async rpc(name, args) {
    assert.equal(name, 'kopor_record_collection');
    try {
      const { rows } = await q('select kopor_record_collection($1,$2,$3,$4,$5) as changed',
        [args.p_org, args.p_request, args.p_ref, args.p_status, args.p_date]);
      return { data: rows[0].changed, error: null };
    } catch (error) { return { error }; }
  },
  from(name) {
    const filters = {};
    return {
      select() { return this; },
      eq(k, v) { filters[k] = v; return this; },
      async maybeSingle() {
        if (name === 'org_secrets') return { data: filters.org_id === ORG ? { webhook_secret: 'sandbox' } : null };
        assert.equal(name, 'payment_requests');
        const { rows } = await q('select row_to_json(p) as row from payment_requests p where id=$1 and org_id=$2', [filters.id, filters.org_id]);
        return { data: rows[0]?.row };
      },
      async single() { assert.equal(name, 'orgs'); return { data: { name: 'QA shop' } }; },
      async insert(row) {
        assert.ok(['payment_requests', 'transactions', 'audit'].includes(name));
        const cols = Object.keys(row).map(c => '"' + c + '"').join(',');
        await q('insert into ' + name + '(' + cols + ') select ' + cols + ' from json_populate_record(null::' + name + ', $1)', [JSON.stringify(row)]);
        return { error: null };
      },
      update(patch) {
        return { eq: (k, id) => q('update payment_requests set status=$1 where id=$2', [patch.status, id]) };
      },
    };
  },
});
const mocks = {
  admin, HttpError, nowMs: Date.now, today: () => '2027-01-02', caller: async () => ({ level }),
  requireLevel(l, min) { if (l < min) throw new HttpError(403, 'role'); },
  json: (body, code = 200) => ({ body, code }),
  SLE: value => ({ currency: 'SLE', value }), settleTo: () => ({}), credsFor: async () => ({}),
  monime: async (_, method, path, body, key) => {
    if (method === 'GET') {
      assert.ok(path.startsWith('/checkout-sessions/'));
      return { status };
    }
    assert.equal(method, 'POST');
    assert.equal(path, '/checkout-sessions');
    assert.equal(body.lineItems[0].price.currency, 'SLE');
    assert.equal(body.lineItems[0].price.value, 50000);
    assert.equal(key, 'link-' + body.metadata.requestId);
    const id = 'session-' + events.length;
    events.push({ object: { type: 'checkout_session', id }, data: { status: 'completed', metadata: body.metadata } });
    return { id, redirectUrl: 'https://example.invalid/' + id };
  },
};
function load(name) {
  const source = readFileSync(new URL('../../supabase/functions/' + name + '/index.ts', import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  let handler;
  runInNewContext(outputText, {
    exports: {}, require: () => mocks, crypto: globalThis.crypto,
    console: { error(e) { if (!(e instanceof HttpError) && !e.message.includes('test_audit_outage')) console.error(e.message); } },
    Deno: { serve(fn) { handler = fn; }, env: { get: () => undefined } },
  });
  return handler;
}
const checkout = load('monime'), webhook = load('monime-webhook');
const create = (amount = 50000) => checkout({ method: 'POST', json: async () => ({ orgId: ORG, action: 'link', name: 'Rice', amount }) });
const notify = (evt = events.at(-1)) => webhook({ method: 'POST', headers: new Map([['x-kopor-secret', 'sandbox']]), json: async () => evt });
const count = async table => (await q('select count(*)::int as n from ' + table)).rows[0].n;
level = 1;
assert.equal((await create()).code, 403);
level = 3;
assert.equal((await create(0)).code, 400);
assert.equal(events.length, 0);
for (status of ['failed', 'expired', 'cancelled']) {
  assert.equal((await create()).code, 200);
  assert.equal((await notify()).code, 200);
  assert.equal(await count('transactions'), 0);
}
const link = await create();
assert.equal(link.code, 200);
assert.equal(link.body.requestId, events.at(-1).data.metadata.requestId);
status = 'completed';
const other = { ...events.at(-1), object: events[0].object };
assert.equal((await notify(other)).body.ignored, true);
assert.equal(await count('transactions'), 0);
await as('owner');
await assert.rejects(q("select kopor_record_collection($1,$2,$3,'completed',current_date)", [ORG, link.body.requestId, events.at(-1).object.id]), /permission denied/);
await q('reset role');
await q("alter table audit add constraint test_audit_outage check(member_name <> 'Monime')");
await service();
assert.equal((await notify()).code, 500);
assert.equal(await count('transactions'), 0);
assert.equal((await q('select status from payment_requests where id=$1', [link.body.requestId])).rows[0].status, 'pending');
await q('reset role');
await q('alter table audit drop constraint test_audit_outage');
await service();
const responses = await Promise.all([notify(), notify()]);
assert.ok(responses.every(r => r.code === 200));
assert.equal(await count('transactions'), 1, 'simultaneous confirmation must create only one sale');
assert.equal(await count('audit'), 1);
status = 'processing';
assert.equal((await notify()).body.unchanged, true);
status = 'completed';
assert.equal((await notify()).body.unchanged, true);
assert.equal(await count('transactions'), 1);
const sale = (await q('select amount,verified_ref from transactions')).rows[0];
assert.equal(Number(sale.amount), 50000);
assert.equal(sale.verified_ref, events.at(-1).object.id);
// A USSD code uses the same service-only routine. A customer must never be booked twice.
const ussd = globalThis.crypto.randomUUID();
await q("insert into payment_requests(id,org_id,created_at,updated_at,kind,amount,provider_ref) values($1,$2,1,1,'ussd',50000,'ussd-qa')", [ussd, ORG]);
const collect = () => q("select kopor_record_collection($1,$2,'ussd-qa','completed',current_date) as changed", [ORG, ussd]);
assert.equal((await collect()).rows[0].changed, true);
assert.equal((await collect()).rows[0].changed, false);
assert.equal(await count('transactions'), 2);
assert.equal(await count('audit'), 2);
await as('stranger');
assert.equal(await count('transactions'), 0);
await db.close();
console.log('Checkout role, amount, failed, expired, cancelled, mismatched reference and concurrent confirmation passed.');
