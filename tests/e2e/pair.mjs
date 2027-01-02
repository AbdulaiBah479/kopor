// Run with node tests/e2e/pair.mjs [--usb]. Uses disposable clients and embedded PostgreSQL.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { build } from 'vite';
import { chromium } from 'playwright-core';
import { db, q, as, ORG } from '../db/invited-shop.mjs';

if (process.exitCode) throw Error('Invite setup failed');
const usb = process.argv.includes('--usb');
const adb = (...args) => execFileSync(process.env.ADB || 'adb', ['-d', ...args], { encoding: 'utf8' }).trim();
const nonce = randomUUID();
const bundle = await build({
  configFile: false, logLevel: 'error', resolve: { alias: { '@': resolve('src') } },
  plugins: [{ name: 'isolated-sync', enforce: 'pre', transform(code, id) {
    if (id.endsWith('/cloud/supabase.ts')) return 'export async function getSupabase(){return window.testTransport}';
    if (id.endsWith('/db/schema.ts')) {
      assert.ok(code.includes('new KoporDB()'));
      return code.replace('new KoporDB()', "new KoporDB('pair-" + nonce + "')");
    }
  } }],
  build: { write: false, lib: { entry: 'tests/e2e/pair-client.mjs', name: 'Pair', formats: ['iife'] } },
});
const script = bundle[0].output[0].code;
assert.ok(script.includes('pair-' + nonce));
const roles = new Map([['/' + randomUUID(), 'owner'], ['/' + randomUUID(), 'cashier']]);
const [ownerPath, cashierPath] = roles.keys();
const cols = new Map();
for (const { table_name: name, column_name: col } of (await q("select table_name,column_name from information_schema.columns where table_schema='public'")).rows) {
  if (!cols.has(name)) cols.set(name, new Set());
  cols.get(name).add(col);
}
const writable = ['products', 'stock_moves', 'transactions', 'audit'];
const reads = new Set([...writable, 'orgs', 'branches', 'members']);
const reports = {};
let seeded, cashierDone, finish, fail;
const seed = new Promise(r => { seeded = r; });
const done = new Promise(r => { cashierDone = r; });
const result = new Promise((res, rej) => { finish = res; fail = rej; });
let timer;
const handle = async (role, body) => {
  if (body.error) throw Error(role + ' ' + body.error);
  if (body.ready) { console.log(role, 'connected'); return { role }; }
  if (body.report) {
    assert.deepEqual(body.report, { sales: 1, amount: 50000, remaining: 8, moves: 2, pending: 0 });
    reports[role] = body.report;
    if (role === 'cashier') cashierDone();
    if (reports.owner && reports.cashier) finish();
    return {};
  }
  if (body.stage === 'seeded') { seeded(); await done; return {}; }
  await as(role);
  if (body.stage === 'offline') {
    assert.equal((await q('select count(*)::int as n from transactions')).rows[0].n, 0);
    console.log('Cashier queued a sale offline. Server still has zero sales.');
    return {};
  }
  const { table, rows, cursor } = body;
  if (!rows) {
    if (!reads.has(table)) return { data: [] };
    assert.equal(body.value, ORG);
    return { data: (await q('select row_to_json(t) as record from ' + table + ' t where org_id=$1 and rev>$2 order by rev limit 500', [ORG, cursor])).rows.map(row => row.record) };
  }
  assert.ok(writable.includes(table));
  for (const row of rows) {
    assert.equal(row.org_id, ORG);
    const keys = Object.keys(row);
    assert.ok(keys.every(k => cols.get(table).has(k) && /^[a-z_]+$/.test(k)), table + ' unknown column');
    const fields = keys.map(k => '"' + k + '"').join(',');
    const updates = keys.filter(k => k !== 'id').map(k => '"' + k + '"=excluded."' + k + '"').join(',');
    const conflict = table === 'audit' ? 'nothing' : 'update set ' + updates;
    await q('insert into ' + table + ' (' + fields + ') select ' + fields + ' from json_populate_record(null::' + table + ', $1) on conflict(id) do ' + conflict, [JSON.stringify(row)]);
  }
  return {};
};
const server = createServer(async (req, res) => {
  const role = roles.get(req.url);
  if (!role) return res.writeHead(404).end();
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.end('<meta name="viewport" content="width=device-width"><title>Kopor QA</title><body style="font:20px system-ui;padding:24px">Kopor · Testing isolated ' + role + ' shop...<script>' + script.replaceAll('</script', '<\\/script') + '</script>');
  }
  try {
    let data = '';
    for await (const chunk of req) data += chunk;
    res.end(JSON.stringify(await handle(role, JSON.parse(data))));
  } catch (e) { res.writeHead(500).end(); fail(e); }
});
const browser = await chromium.launch({ channel: 'chrome' });
let port, reversed = false;
try {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  port = 'tcp:' + server.address().port;
  const url = 'http://127.0.0.1:' + server.address().port;
  timer = setTimeout(() => fail(Error('Pair timed out')), 90000);
  const launch = async path => {
    const page = await browser.newPage();
    page.on('pageerror', fail);
    await page.goto(url + path);
  };
  await launch(ownerPath);
  await Promise.race([seed, result]);
  if (usb) {
    assert.equal(adb('shell', 'getprop', 'ro.product.model'), 'SM-A175F');
    adb('reverse', '--no-rebind', port, port);
    reversed = true;
    adb('shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', url + cashierPath, 'com.android.chrome');
  } else await launch(cashierPath);
  await result;
  console.log(usb ? 'A17 and PC' : 'Two Chrome profiles', reports);
  await as('stranger');
  assert.equal((await q('select * from transactions')).rows.length, 0);
  await as('owner');
  assert.equal((await q('select * from transactions')).rows.length, 1);
  assert.equal((await q('select sum(qty)::int as qty from stock_moves')).rows[0].qty, 8);
  console.log('Replay, owner balance, stock and stranger isolation passed.');
} finally {
  clearTimeout(timer);
  if (reversed) adb('reverse', '--remove', port);
  server.close();
  server.closeAllConnections();
  await browser.close();
  await db.close();
}
