// Exercise the actual edge handler entirely in memory. No network or credentials.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../../supabase/functions/monime-webhook/index.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
} });
const payment = { id: 'request', org_id: 'demo', amount: 50000, kind: 'ussd', provider_ref: 'code', status: 'pending' };
const tables = {
  org_secrets: [{ org_id: 'demo', webhook_secret: 'demo-only' }],
  payment_requests: [payment], transactions: [], audit: [],
};
const db = {
  // The database-backed checkout suite covers the real atomic function.
  rpc(name, args) {
    assert.equal(name, 'kopor_record_collection');
    assert.equal(args.p_ref, payment.provider_ref);
    if (args.p_status === payment.status || payment.status === 'completed') return { data: false };
    payment.status = args.p_status;
    if (payment.status === 'completed') {
      tables.transactions.push({ amount: payment.amount, verified_ref: payment.provider_ref });
      tables.audit.push({ entity_id: payment.id });
    }
    return { data: true };
  },
  from(name) {
    const table = tables[name];
    let matches = table;
    let patch;
    return {
      select() { return this; },
      eq(key, value) {
        matches = matches.filter(row => row[key] === value);
        if (patch) for (const row of matches) Object.assign(row, patch);
        return this;
      },
      maybeSingle() { return { data: matches[0] }; },
      update(values) { patch = values; return this; },
      insert(row) { table.push(row); },
    };
  },
};
let handler, status = 'pending', calls = 0;
const mocks = {
  admin: () => db, nowMs: () => 1, today: () => '2027-01-02',
  json: (body, code = 200) => ({ body, code }),
  credsFor: async () => ({}),
  monime: async (_, method, path) => {
    calls++;
    assert.equal(method, 'GET');
    assert.equal(path, '/payment-codes/code');
    return { status };
  },
};
runInNewContext(outputText, {
  exports: {}, require: () => mocks, console, crypto: globalThis.crypto,
  Deno: { serve(fn) { handler = fn; } },
});
const send = (secret = 'demo-only', orgId = 'demo') => handler({
  method: 'POST', headers: new Map([['x-kopor-secret', secret]]),
  json: async () => ({ object: { type: 'payment_code', id: 'code' },
    data: { status: 'completed', metadata: { orgId, requestId: 'request' } } }),
});
assert.equal((await send('invalid')).code, 401);
assert.equal((await send('demo-only', 'other')).code, 401);
assert.equal(calls, 0);
assert.equal((await send()).body.unchanged, true);
assert.equal(tables.transactions.length, 0);
status = 'processing';
assert.equal((await send()).code, 200);
assert.equal(payment.status, 'processing');
assert.equal(tables.transactions.length, 0);
status = 'completed';
assert.equal((await send()).body.ok, true);
assert.equal(payment.status, 'completed');
assert.equal((await send()).body.unchanged, true);
assert.equal(tables.transactions.length, 1);
assert.equal(tables.transactions[0].amount, 50000);
assert.equal(tables.transactions[0].verified_ref, 'code');
assert.equal(tables.audit.length, 1);
console.log('Monime simulation passed. Wrong secret and shop rejected, pending and processing unbooked, completion and repeat produced one Le 500 sale.');
