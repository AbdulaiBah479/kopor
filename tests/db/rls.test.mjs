// Runs the real Supabase migrations in an embedded Postgres (PGlite) and attacks the security rules
// as an owner, a cashier and a stranger. Run: npm run test:db
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';

const db = new PGlite();
const q = (sql, params) => db.query(sql, params);
let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log('✓', name); }
  catch (e) { console.log('✗', name, '\n   ', e.message); process.exitCode = 1; }
  finally { await q('reset role'); }
};
const rejects = async (p, re, label = '') => { try { await p; } catch (e) { if (re && !re.test(e.message)) throw new Error(`${label} wrong error: ${e.message}`.trim()); return; } throw new Error(`${label} expected an error`.trim()); };

// --- Supabase-compatible auth stub ---
await db.exec(`
  create schema auth;
  create table auth.users (id uuid primary key, email text, created_at timestamptz not null default now(), last_sign_in_at timestamptz, raw_user_meta_data jsonb, banned_until timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'anon') $$;
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  grant usage on schema public, auth to anon, authenticated, service_role;
  grant select on auth.users to service_role;
`);
for (const f of readdirSync('supabase/migrations').sort()) await db.exec(readFileSync(`supabase/migrations/${f}`, 'utf8'));
await db.exec(`
  grant select, insert, update, delete on all tables in schema public to anon, authenticated, service_role;
  grant usage, select on all sequences in schema public to anon, authenticated, service_role;
`);

const U = { owner: '11111111-1111-4111-8111-111111111111', cashier: '33333333-3333-4333-8333-333333333333', stranger: '22222222-2222-4222-8222-222222222222' };
await q(`insert into auth.users (id, email) values ($1, 'p23276000000@phone.kopor.app'), ($2, 'p23278555777@phone.kopor.app'), ($3, 'p23299999999@phone.kopor.app')`, [U.owner, U.cashier, U.stranger]);
const as = async (who) => {
  await q('reset role');
  await q(`select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claim.role', $2, false)`, [who ? U[who] : '', who ? 'authenticated' : 'anon']);
  await q(who ? 'set role authenticated' : 'set role anon');
};
const ORG = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', OWNER_M = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', CASHIER_M = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const now = () => Date.now();
const base = (id, by = OWNER_M, t = now()) => [id, ORG, t, t, by];

await test('owner creates a business, its owner member and branch', async () => {
  await as('owner');
  await q(`insert into orgs (id, org_id, created_at, updated_at, created_by, name) values ($1, $1, $2, $2, $3, 'Fatu Shop')`, [ORG, now(), OWNER_M]);
  await q(`insert into members (id, org_id, created_at, updated_at, created_by, user_id, name, phone, role) values ($1,$2,$3,$4,$5,$6,'Fatu','076000000','owner')`, [...base(OWNER_M), U.owner]);
  await q(`insert into branches (id, org_id, created_at, updated_at, created_by, name) values (gen_random_uuid(), $1, $2, $2, $3, 'Main')`, [ORG, now(), OWNER_M]);
  const { rows } = await q('select owner_user_id, plan from orgs');
  assert.equal(rows[0].owner_user_id, U.owner);
});

await test('a stranger cannot see or write into the business', async () => {
  await as('stranger');
  assert.equal((await q('select * from orgs')).rows.length, 0);
  assert.equal((await q('select * from members')).rows.length, 0);
  await rejects(q(`insert into transactions (id, org_id, created_at, updated_at, created_by, type, category, amount, method, date) values (gen_random_uuid(), $1, 1, 1, null, 'in', 'sale', 100, 'cash', current_date)`, [ORG]), /row-level security/);
  await rejects(q(`insert into members (id, org_id, created_at, updated_at, user_id, name, role) values (gen_random_uuid(), $1, 1, 1, $2, 'Me', 'owner')`, [ORG, U.stranger]));
});

await test('staff join only with the owner\'s invite code AND the invited phone number', async () => {
  await as('owner');
  await q(`insert into members (id, org_id, created_at, updated_at, created_by, name, phone, role) values ($1,$2,$3,$4,$5,'Sorie','078 555 777','cashier')`, base(CASHIER_M));
  // Signing up with the invited number is no longer enough on its own.
  await as('cashier');
  assert.equal((await q('select claim_invites() as n')).rows[0].n, 0);
  assert.equal((await q('select * from orgs')).rows.length, 0);
  // Only the owner can create an invite code.
  await rejects(q('select create_member_invite($1)', [CASHIER_M]), /inviteRole/);
  await as('stranger');
  await rejects(q('select create_member_invite($1)', [CASHIER_M]), /inviteRole/);
  await as('owner');
  const code = (await q('select create_member_invite($1) as c', [CASHIER_M])).rows[0].c;
  assert.match(code, /^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/);
  // The code is useless with a different phone number, and a wrong code is refused.
  await as('stranger');
  await rejects(q('select claim_invite($1)', [code]), /inviteBad/);
  await as('cashier');
  await rejects(q('select claim_invite($1)', ['0000-0000-0000']), /inviteBad/);
  // Right person + right code (any case or spacing) joins, once.
  assert.equal((await q('select claim_invite($1) as o', [code.toLowerCase().replace(/-/g, ' ')])).rows[0].o, ORG);
  assert.equal((await q('select name from orgs')).rows[0].name, 'Fatu Shop');
  await rejects(q('select claim_invite($1)', [code]), /inviteBad/);
  // Nobody can read the stored code hashes directly.
  const hidden = await q('select * from member_invites').then((r) => r.rows.length === 0, (e) => /permission denied/.test(e.message));
  assert.ok(hidden, 'invite hashes must not be readable');
});

let cashierTxn;
await test('cashier records sales, can undo only fresh own entries, cannot manage stock or change roles', async () => {
  await as('cashier');
  cashierTxn = (await q(`insert into transactions (id, org_id, created_at, updated_at, created_by, type, category, amount, method, date) values (gen_random_uuid(), $1, $2, $2, $3, 'in', 'sale', 5000, 'cash', current_date) returning id`, [ORG, now(), CASHIER_M])).rows[0].id;
  await q(`update transactions set note = 'retry', updated_at = $2 where id = $1`, [cashierTxn, now() + 1]); // re-saving own row is allowed
  // Undo within 10 minutes of creating it: allowed.
  const fresh = (await q(`insert into transactions (id, org_id, created_at, updated_at, created_by, type, category, amount, method, date) values (gen_random_uuid(), $1, $2, $2, $3, 'in', 'sale', 700, 'cash', current_date) returning id`, [ORG, now(), CASHIER_M])).rows[0].id;
  await q(`update transactions set deleted = 1, updated_at = $2 where id = $1`, [fresh, now() + 2]);
  // An entry older than 10 minutes: blocked.
  const old = (await q(`insert into transactions (id, org_id, created_at, updated_at, created_by, type, category, amount, method, date) values (gen_random_uuid(), $1, $2, $2, $3, 'in', 'sale', 900, 'cash', current_date) returning id`, [ORG, now() - 11 * 60000, CASHIER_M])).rows[0].id;
  await rejects(q(`update transactions set deleted = 1, updated_at = $2 where id = $1`, [old, now() + 3]), /Only managers/);
  await rejects(q(`insert into products (id, org_id, created_at, updated_at, created_by, name) values (gen_random_uuid(), $1, 1, 1, $2, 'Rice')`, [ORG, CASHIER_M]), /row-level security/);
  const esc = await q(`update members set role = 'owner', updated_at = $2 where id = $1`, [CASHIER_M, now() + 5]);
  assert.equal(esc.affectedRows ?? 0, 0); // row is invisible for update: no escalation
  const { rows } = await q(`select role from members where id = $1`, [CASHIER_M]);
  assert.equal(rows[0].role, 'cashier');
});

await test('attendance: staff mark only themselves; pay is private to managers and owners', async () => {
  const day = (member, status) => q(`insert into attendance (id, org_id, created_at, updated_at, created_by, member_id, date, status, time_in)
    values (gen_random_uuid(), $1, $2, $2, $3, $4, current_date, $5, '08:10') returning id`, [ORG, now(), CASHIER_M, member, status]);
  await as('cashier');
  const mine = (await day(CASHIER_M, 'present')).rows[0].id;
  await q(`update attendance set time_out = '17:00', updated_at = $2 where id = $1`, [mine, now() + 1]);   // tapping out
  await rejects(day(OWNER_M, 'absent'), /row-level security/);                                               // not someone else
  await rejects(q(`insert into staff_pay (id, org_id, created_at, updated_at, created_by, member_id, kind, amount, month, date)
    values (gen_random_uuid(), $1, 1, 1, $2, $2, 'advance', 1000, '2026-10', current_date)`, [ORG, CASHIER_M]), /row-level security/);
  await as('owner');
  await q(`insert into staff_terms (id, org_id, created_at, updated_at, created_by, member_id, pay_type, amount, work_days)
    values (gen_random_uuid(), $1, $2, $2, $3, $4, 'monthly', 2700000, 6)`, [ORG, now(), OWNER_M, CASHIER_M]);
  await q(`insert into staff_pay (id, org_id, created_at, updated_at, created_by, member_id, kind, amount, month, date)
    values (gen_random_uuid(), $1, $2, $2, $3, $4, 'advance', 50000, '2026-10', current_date)`, [ORG, now(), OWNER_M, CASHIER_M]);
  await q(`update attendance set status = 'late', updated_at = $2 where id = $1`, [mine, now() + 2]);           // the owner corrects anyone
  await as('cashier');
  assert.equal((await q('select * from attendance')).rows.length, 1);                                          // the register is visible
  assert.equal((await q('select * from staff_terms')).rows.length, 0, 'cashiers cannot see salaries');
  assert.equal((await q('select * from staff_pay')).rows.length, 0, 'cashiers cannot see advances');
  await as('stranger');
  assert.equal((await q('select * from attendance')).rows.length, 0);
});

await test("cashier cannot edit the owner's records", async () => {
  await as('owner');
  const id = (await q(`insert into transactions (id, org_id, created_at, updated_at, created_by, type, category, amount, method, date) values (gen_random_uuid(), $1, $2, $2, $3, 'out', 'rent', 9000, 'cash', current_date) returning id`, [ORG, now(), OWNER_M])).rows[0].id;
  await as('cashier');
  const r = await q(`update transactions set amount = 1, updated_at = $2 where id = $1`, [id, now() + 10]);
  assert.equal(r.affectedRows ?? 0, 0);
  await as('owner');
  assert.equal((await q('select amount from transactions where id = $1', [id])).rows[0].amount, 9000);
});

await test('last writer wins: an older update is ignored, revisions always increase', async () => {
  await as('owner');
  const before = (await q('select rev, updated_at from transactions where id = $1', [cashierTxn])).rows[0];
  await q(`update transactions set note = 'stale', updated_at = 5 where id = $1`, [cashierTxn]);
  const after = (await q('select note, rev from transactions where id = $1', [cashierTxn])).rows[0];
  assert.equal(after.note, 'retry');
  await q(`update transactions set note = 'fresh', updated_at = $2 where id = $1`, [cashierTxn, Number(before.updated_at) + 100]);
  const fresh = (await q('select note, rev from transactions where id = $1', [cashierTxn])).rows[0];
  assert.equal(fresh.note, 'fresh');
  assert.ok(Number(fresh.rev) > Number(before.rev));
});

await test('clients cannot move rows to another org, upgrade the plan, or read secrets', async () => {
  await as('owner');
  await q(`update transactions set org_id = gen_random_uuid(), updated_at = $2 where id = $1`, [cashierTxn, now() + 200]);
  assert.equal((await q('select org_id from transactions where id = $1', [cashierTxn])).rows[0].org_id, ORG);
  await q(`update orgs set plan = 'pro', updated_at = $2 where id = $1`, [ORG, now() + 300]);
  assert.equal((await q('select plan from orgs')).rows[0].plan, 'free');
  await q('reset role');
  await q(`insert into org_secrets (org_id, monime_space_id, monime_token_enc, webhook_secret) values ($1, 'spc-x', 'sealed', 's')`, [ORG]);
  await as('owner');
  assert.equal((await q('select * from org_secrets')).rows.length, 0);
  await rejects(q(`insert into payment_requests (id, org_id, created_at, updated_at, kind, amount) values (gen_random_uuid(), $1, 1, 1, 'checkout', 100)`, [ORG]), /row-level security/);
});

await test('public invoice link reveals one invoice by secret token only', async () => {
  await as('owner');
  await q(`insert into invoices (id, org_id, created_at, updated_at, created_by, number, customer, items, date, status, public_token)
           values (gen_random_uuid(), $1, 1, 1, $2, 'INV-0001', 'Hotel', '[{"name":"Water","qty":2,"price":500}]', current_date, 'unpaid', 'tok_abcdefghijklmnop')`, [ORG, OWNER_M]);
  await as(null);
  // Signed-out users get nothing: either an empty result or a refusal.
  const none = await q('select * from invoices').then((r) => r.rows.length === 0, (e) => /permission denied/.test(e.message));
  assert.ok(none, 'signed-out users must not read invoices');
  const hit = await q(`select * from public_invoice('tok_abcdefghijklmnop')`);
  assert.equal(hit.rows[0].org_name, 'Fatu Shop');
  assert.equal((await q(`select * from public_invoice('tok_wrong_token_000000')`)).rows.length, 0);
  assert.equal((await q(`select * from public_invoice('short')`)).rows.length, 0);
});

await test('statement link shows one customer\'s balance by secret token only, never phone numbers', async () => {
  await as('owner');
  const C1 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', C2 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  await q(`insert into contacts (id, org_id, created_at, updated_at, created_by, name, phone, public_token) values
           ($1, $3, 1, 1, $4, 'Aminata', '+23276111111', 'stmt_abcdefghijklmnop'), ($2, $3, 1, 1, $4, 'Other', '+23276222222', null)`, [C1, C2, ORG, OWNER_M]);
  await q(`insert into ledger (id, org_id, created_at, updated_at, created_by, contact_id, type, amount, date) values
           (gen_random_uuid(), $1, 1, 1, $2, $3, 'gave', 50000, current_date), (gen_random_uuid(), $1, 2, 2, $2, $3, 'got', 20000, current_date),
           (gen_random_uuid(), $1, 3, 3, $2, $4, 'gave', 99900, current_date)`, [ORG, OWNER_M, C1, C2]);
  await as(null);
  const s = (await q(`select public_statement('stmt_abcdefghijklmnop') as s`)).rows[0].s;
  assert.equal(s.name, 'Aminata');
  assert.equal(Number(s.balance), 30000);
  assert.equal(s.entries.length, 2);
  assert.ok(!JSON.stringify(s).includes('+232'), 'no phone numbers');
  assert.equal((await q(`select public_statement('stmt_wrong_token_00000') as s`)).rows[0].s, null);
  assert.equal((await q(`select public_statement('short') as s`)).rows[0].s, null);
  const none = await q('select * from contacts').then((r) => r.rows.length === 0, (e) => /permission denied/.test(e.message));
  assert.ok(none, 'signed-out users must not read contacts');
});

await test('quotations can be saved as invoices with their own status', async () => {
  await as('owner');
  await q(`insert into invoices (id, org_id, created_at, updated_at, created_by, number, customer, items, date, status, public_token)
           values (gen_random_uuid(), $1, 1, 1, $2, 'QUO-0001', 'Hotel', '[]', current_date, 'quote', 'quo_abcdefghijklmnop')`, [ORG, OWNER_M]);
  await rejects(q(`insert into invoices (id, org_id, created_at, updated_at, created_by, number, customer, items, date, status, public_token)
           values (gen_random_uuid(), $1, 1, 1, $2, 'X-1', 'Hotel', '[]', current_date, 'bogus', 'bad_abcdefghijklmnop')`, [ORG, OWNER_M]), /check constraint/);
});

await test('audit log is append-only for everyone but the server', async () => {
  await as('owner');
  const id = (await q(`insert into audit (id, org_id, created_at, updated_at, created_by, member_name, action, entity, entity_id, summary, at) values (gen_random_uuid(), $1, 1, 1, null, 'X', 'create', 'transactions', gen_random_uuid(), 'hi', 1) returning id`, [ORG])).rows[0].id;
  const r = await q(`update audit set summary = 'tampered', updated_at = 99 where id = $1`, [id]);
  assert.equal(r.affectedRows ?? 0, 0);
});

await test('only managers/owners can record refunds', async () => {
  await as('cashier');
  await rejects(q(`insert into transactions (id, org_id, created_at, updated_at, created_by, type, category, amount, method, date) values (gen_random_uuid(), $1, $2, $2, $3, 'out', 'refund', 500, 'cash', current_date)`, [ORG, now(), CASHIER_M]), /Only managers/);
  await as('owner');
  await q(`insert into transactions (id, org_id, created_at, updated_at, created_by, type, category, amount, method, date) values (gen_random_uuid(), $1, $2, $2, $3, 'out', 'refund', 500, 'cash', current_date)`, [ORG, now(), OWNER_M]);
});

await test('cashier can close the day; a stranger cannot see closings', async () => {
  await as('cashier');
  await q(`insert into closings (id, org_id, created_at, updated_at, created_by, date, expected, counted, difference) values (gen_random_uuid(), $1, $2, $2, $3, current_date, 10000, 9000, -1000)`, [ORG, now(), CASHIER_M]);
  await as('stranger');
  assert.equal((await q('select * from closings')).rows.length, 0);
});

await test('free plan limits are enforced by the server and lifted by Pro', async () => {
  await as('owner');
  await rejects(q(`insert into branches (id, org_id, created_at, updated_at, created_by, name) values (gen_random_uuid(), $1, $2, $2, $3, 'Second')`, [ORG, now(), OWNER_M]), /Free plan allows 1 branch/);
  await q(`insert into members (id, org_id, created_at, updated_at, created_by, name, role) values (gen_random_uuid(), $1, $2, $2, $3, 'Third', 'viewer')`, [ORG, now(), OWNER_M]);
  await rejects(q(`insert into members (id, org_id, created_at, updated_at, created_by, name, role) values (gen_random_uuid(), $1, $2, $2, $3, 'Fourth', 'viewer')`, [ORG, now(), OWNER_M]), /Free plan allows 3 staff/);
  // Owner cannot grant themselves Pro…
  await q(`update orgs set plan = 'pro', plan_until = $2, updated_at = $3 where id = $1`, [ORG, now() + 9e9, now() + 400]);
  assert.equal((await q('select plan from orgs')).rows[0].plan, 'free');
  // …but the server (payment webhook) can.
  await q('reset role');
  await q(`select set_config('request.jwt.claim.role', 'service_role', false)`);
  await q(`update orgs set plan = 'pro', plan_until = $2, updated_at = $3 where id = $1`, [ORG, now() + 9e9, now() + 500]);
  await as('owner');
  await q(`insert into branches (id, org_id, created_at, updated_at, created_by, name) values (gen_random_uuid(), $1, $2, $2, $3, 'Second')`, [ORG, now(), OWNER_M]);
});

await test('owner dashboard numbers are for the server only, and contain no personal data', async () => {
  for (const who of [null, 'owner', 'stranger']) { await as(who); await rejects(q('select kopor_admin_stats()'), /permission denied/); }
  await q('reset role'); await q(`select set_config('request.jwt.claim.role', 'service_role', false)`);
  const s = (await q('select kopor_admin_stats() as s')).rows[0].s;
  assert.equal(s.accounts, 3); assert.equal(s.businesses, 1); assert.equal(s.signups_14d.length, 14);
  assert.ok(!JSON.stringify(s).match(/Fatu|Sorie|0760|0785/), 'no names or phone numbers');
});

await test('anyone can send a problem report or complaint, nobody but the server can read them', async () => {
  await as(null);
  await q(`insert into reports (kind, message, about) values ('abuse', 'This business sent me rude reminders', 'Fatu Shop')`);
  const none = await q('select * from reports').then((r) => r.rows.length === 0, (e) => /permission denied/.test(e.message));
  assert.ok(none, 'signed-out users must not read reports');
  await rejects(q(`insert into reports (kind, message, status) values ('bug', 'Pretend this is solved', 'resolved')`));
  await rejects(q(`insert into reports (kind, message, reply) values ('bug', 'Fake reply here', 'we fixed it')`));
  await rejects(q(`insert into reports (kind, message) values ('bug', 'no')`)); // too short
  await as('cashier');
  await q(`insert into reports (kind, message) values ('money', 'The total on my receipt looks wrong')`);
  const hidden = await q('select * from reports').then((r) => r.rows.length === 0, (e) => /permission denied/.test(e.message));
  assert.ok(hidden, 'signed-in users must not read reports either');
  await rejects(q(`update reports set status = 'resolved'`).then((r) => { if (r.affectedRows) throw new Error('updated'); throw new Error('no-op'); }));
  await q('reset role'); await q(`select set_config('request.jwt.claim.role', 'service_role', false)`);
  assert.equal((await q('select count(*)::int as n from reports')).rows[0].n, 2);
  assert.equal((await q('select kopor_admin_reports_new() as n')).rows[0].n, 2);
});
await test('savings & loan groups: managers lend, cashiers cannot; member link shows balances without phone numbers', async () => {
  await as('owner');
  const G = 'abababab-abab-4bab-8bab-abababababab', M1 = 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1', M2 = 'a2a2a2a2-a2a2-4a2a-8a2a-a2a2a2a2a2a2';
  await q(`insert into groups (id, org_id, created_at, updated_at, created_by, name, kind, amount, frequency, start_date, members, target, public_token)
           values ($1, $2, 1, 1, $3, 'Farmers VSLA', 'savings', 1000, 'weekly', current_date, $4, 50000, 'grp_abcdefghijklmnop')`,
    [G, ORG, OWNER_M, JSON.stringify([{ id: M1, name: 'Mariama', phone: '+23276000001' }, { id: M2, name: 'Sahr', phone: '+23276000002' }])]);
  await q(`insert into contributions (id, org_id, created_at, updated_at, created_by, group_id, member_id, round, amount, date)
           values (gen_random_uuid(), $1, 1, 1, $2, $3, $4, 1, 1000, current_date), (gen_random_uuid(), $1, 1, 1, $2, $3, $5, 1, 1000, current_date)`, [ORG, OWNER_M, G, M1, M2]);
  await q(`insert into group_loans (id, org_id, created_at, updated_at, created_by, group_id, member_id, type, amount, interest, date, due_date)
           values (gen_random_uuid(), $1, 1, 1, $2, $3, $4, 'loan', 1500, 150, current_date, current_date + 28),
                  (gen_random_uuid(), $1, 2, 2, $2, $3, $4, 'repay', 500, 0, current_date, null)`, [ORG, OWNER_M, G, M1]);
  await as('cashier');
  await rejects(q(`insert into group_loans (id, org_id, created_at, updated_at, group_id, member_id, type, amount, date) values (gen_random_uuid(), $1, 1, 1, $2, $3, 'loan', 100, current_date)`, [ORG, G, M1]), /row-level security/);
  await q(`insert into savings_goals (id, org_id, created_at, updated_at, name, target) values (gen_random_uuid(), $1, 1, 1, 'Rent', 300000)`, [ORG]);
  await as('stranger');
  assert.equal((await q('select * from group_loans')).rows.length, 0);
  assert.equal((await q('select * from savings_goals')).rows.length, 0);
  await as(null);
  const g = (await q(`select public_group('grp_abcdefghijklmnop') as g`)).rows[0].g;
  assert.equal(g.name, 'Farmers VSLA');
  assert.equal(Number(g.saved_total), 2000);
  assert.equal(Number(g.lent_out), 1150);                    // 1500 + 150 interest − 500 repaid
  const mariama = g.members.find((m) => m.name === 'Mariama');
  assert.equal(Number(mariama.owes), 1150);
  assert.ok(!JSON.stringify(g).includes('+232'), 'no phone numbers');
  assert.equal((await q(`select public_group('grp_wrong_token_00000') as g`)).rows[0].g, null);
});

await test('members claim payments from the link: only listed members, only pending, limited, staff decide', async () => {
  const G = 'abababab-abab-4bab-8bab-abababababab', M1 = 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1';
  await as(null);
  const claim = (member, extra = {}) => q(`select submit_group_claim($1, $2, $3, $4, $5, $6, $7, $8) as r`,
    [extra.token ?? 'grp_abcdefghijklmnop', member, extra.kind ?? 'contribution', extra.amount ?? 1000, 2, 'orange', 'MP123', '']);
  assert.equal((await claim(M1)).rows[0].r.ok, true);
  await rejects(claim('ffffffff-ffff-4fff-8fff-ffffffffffff'), /not a member/);
  await rejects(claim(M1, { token: 'grp_wrong_token_00000' }), /invalid link/);
  await rejects(claim(M1, { kind: 'loan' }), /invalid claim/);
  for (let i = 0; i < 4; i++) await claim(M1);
  await rejects(claim(M1), /too many claims/);                       // 5 waiting for this member: stop
  const none = await q('select * from group_claims').then((r) => r.rows.length === 0, (e) => /permission denied/.test(e.message));
  assert.ok(none, 'signed-out users cannot read claims');
  await as('cashier');
  const rows = (await q(`select id, status from group_claims where group_id = $1`, [G])).rows;
  assert.equal(rows.length, 5);
  assert.ok(rows.every((r) => r.status === 'pending'));
  await q(`update group_claims set status = 'approved', updated_at = updated_at + 1 where id = $1`, [rows[0].id]);
  await as('stranger');
  assert.equal((await q('select * from group_claims')).rows.length, 0);
});

await test('reminder notifications: server only; the daily digest finds dues and loans correctly', async () => {
  const G = 'abababab-abab-4bab-8bab-abababababab', M1 = 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1', M2 = 'a2a2a2a2-a2a2-4a2a-8a2a-a2a2a2a2a2a2';
  for (const who of ['owner', null]) {
    await as(who);
    const hidden = await q('select * from push_subscriptions').then((r) => r.rows.length === 0, (e) => /permission denied/.test(e.message));
    assert.ok(hidden, 'subscriptions are server only');
    await rejects(q('select * from kopor_push_digest(current_date)'), /permission denied/);
  }
  assert.equal((await q(`select kopor_due_on('2026-01-05', 'weekly', '2026-01-19') as a, kopor_due_on('2026-01-05', 'weekly', '2026-01-20') as b`)).rows[0].a, true);
  assert.equal((await q(`select kopor_round_on('2026-01-05', 'weekly', '2026-01-19') as r`)).rows[0].r, 3);
  assert.equal((await q(`select kopor_due_on('2026-01-31', 'monthly', '2026-02-28') as r`)).rows[0].r, true);   // short month: last day
  await q('reset role'); await q(`select set_config('request.jwt.claim.role', 'service_role', false)`);
  const p = 'B' + 'x'.repeat(86), a = 'y'.repeat(22);
  // The VSLA group starts today (weekly): round 1 is due today. Mariama has paid round 1, Sahr has too (earlier test).
  await q(`update groups set start_date = current_date where id = $1`, [G]);
  await q(`delete from contributions where group_id = $1 and member_id = $2`, [G, M2]);
  await q(`insert into push_subscriptions (endpoint, p256dh, auth, scope, org_id, group_id, member_id) values
           ('https://push.example/1', $1, $2, 'member', $3, $4, $5), ('https://push.example/2', $1, $2, 'member', $3, $4, $6),
           ('https://push.example/3', $1, $2, 'org', $3, null, null)`, [p, a, ORG, G, M1, M2]);
  const rows = (await q(`select * from kopor_push_digest(current_date) order by endpoint`)).rows;
  assert.equal(rows.length, 3);
  assert.equal(Number(rows[0].contribution_due), 0);          // Mariama paid this round
  assert.equal(Number(rows[0].loan_owes), 1150);              // her loan from the earlier test
  assert.equal(Number(rows[1].contribution_due), 1000);       // Sahr has not paid: due today
  assert.ok(rows[2].claims_pending >= 0 && rows[2].scope === 'org');
});

await test('"Confirmed by Monime" can only be set by the server, never by a phone', async () => {
  await as('owner');
  const id = (await q(`insert into transactions (id, org_id, created_at, updated_at, created_by, type, category, amount, method, date, items, verified_ref)
                       values (gen_random_uuid(), $1, 1, 1, $2, 'in', 'sale', 500, 'cash', current_date, '[]', 'fake-ref') returning id, verified_ref`, [ORG, OWNER_M])).rows[0];
  assert.equal(id.verified_ref, null);                                  // a phone cannot mark money as confirmed
  await q('reset role'); await q(`select set_config('request.jwt.claim.role', 'service_role', false)`);
  await q(`update transactions set verified_ref = 'mon-123', updated_at = 2 where id = $1`, [id.id]);
  await as('owner');
  await q(`update transactions set verified_ref = null, note = 'edited', updated_at = 3 where id = $1`, [id.id]);
  assert.equal((await q('select verified_ref, note from transactions where id = $1', [id.id])).rows[0].verified_ref, 'mon-123'); // and cannot remove it
  await q(`update transactions set amount = 90000, updated_at = 4 where id = $1`, [id.id]);
  assert.equal((await q('select verified_ref from transactions where id = $1', [id.id])).rows[0].verified_ref, null); // a changed amount is no longer confirmed
});

await test('back-office tools are for the server only, and every lookup is exact', async () => {
  for (const who of ['owner', null]) {
    await as(who);
    await rejects(q(`select kopor_admin_account('p23276000000@phone.kopor.app')`), /permission denied/);
    await rejects(q('select kopor_admin_activity()'), /permission denied/);
    const none = await q('select * from admin_log').then((r) => r.rows.length === 0, (e) => /permission denied/.test(e.message));
    assert.ok(none, 'admin log must be hidden');
  }
  await q('reset role'); await q(`select set_config('request.jwt.claim.role', 'service_role', false)`);
  const a = (await q(`select kopor_admin_account('P23276000000@phone.kopor.app') as a`)).rows[0].a;
  assert.equal(a.businesses[0].name, 'Fatu Shop');
  assert.equal(a.businesses[0].role, 'owner');
  assert.equal((await q(`select kopor_admin_account('p00000000000@phone.kopor.app') as a`)).rows[0]?.a ?? null, null);
  assert.equal((await q('select kopor_admin_activity() as a')).rows[0].a.length, 14);
});

await test('account deletion removes the user from businesses', async () => {
  await as('cashier');
  await rejects(q(`select kopor_forget_user($1)`, [U.cashier]), /permission denied/);
  await q('reset role');
  await q(`select set_config('request.jwt.claim.role', 'service_role', false)`);
  await q(`select kopor_forget_user($1)`, [U.cashier]);
  await as('cashier');
  assert.equal((await q('select * from orgs')).rows.length, 0);
});

await test('full owner dashboard: lists and business details for the server only; announcements show only when live', async () => {
  for (const who of [null, 'owner']) {
    await as(who);
    for (const fn of [`kopor_admin_users('', 50, 0)`, `kopor_admin_orgs('', 'new', 50, 0)`, `kopor_admin_org('${ORG}')`, 'kopor_admin_money()', 'kopor_admin_ai()'])
      await rejects(q(`select ${fn}`), /permission denied/, fn);
  }
  await q('reset role'); await q(`select set_config('request.jwt.claim.role', 'service_role', false)`);
  const users = (await q(`select kopor_admin_users('', 50, 0) as r`)).rows[0].r;
  assert.equal(users.total, 3);
  assert.ok(users.rows.some((u) => u.phone === '23276000000' && u.businesses.length === 1), 'owner account with its business');
  assert.equal((await q(`select kopor_admin_users('0760 00', 50, 0) as r`)).rows[0].r.total, 1);   // search by phone digits
  const orgs = (await q(`select kopor_admin_orgs('', 'active', 50, 0) as r`)).rows[0].r;
  assert.equal(orgs.total, 1); assert.equal(orgs.rows[0].owner_phone, '23276000000'); assert.ok(orgs.rows[0].records > 0);
  const d = (await q(`select kopor_admin_org($1) as r`, [ORG])).rows[0].r;
  assert.equal(d.org.id, ORG); assert.ok(d.members.length >= 2); assert.equal(d.activity_14d.length, 14); assert.ok(Array.isArray(d.audit));
  const m = (await q('select kopor_admin_money() as r')).rows[0].r;
  assert.equal(m.daily_14d.length, 14);
  assert.equal((await q('select kopor_admin_ai() as r')).rows[0].r.daily_14d.length, 14);

  await q(`insert into announcements (message, created_by) values ('New: easy payments', '23276000000'), ('Old news', 'x')`);
  await q(`update announcements set active = false where message = 'Old news'`);
  await q(`insert into announcements (message, expires_at) values ('Expired', now() - interval '1 hour')`);
  // (the test setup grants every table to everyone; re-apply the migration's column grant, as on the real server)
  await q('revoke all on announcements from anon, authenticated');
  await q('grant select (id, created_at, message, level, active, expires_at) on announcements to anon, authenticated');
  for (const who of [null, 'stranger']) {
    await as(who);
    assert.deepEqual((await q('select message from announcements')).rows.map((r) => r.message), ['New: easy payments']);
    await rejects(q('select created_by from announcements'), /permission denied/);
    await rejects(q(`insert into announcements (message) values ('spam')`), /permission denied|row-level security/);
  }
});

await test('phone check: codes are server-only; an account learns only whether its own number is verified', async () => {
  await q('reset role'); await q(`select set_config('request.jwt.claim.role', 'service_role', false)`);
  await q(`insert into phone_checks (user_id, code_hash, verified_at, verified_phone) values ($1, 'x', now(), '23276000000'), ($2, 'secret-hash', null, null)`, [U.owner, U.cashier]);
  // (the test setup grants every table to everyone; re-apply the migration's revoke, as on the real server)
  await q('revoke all on phone_checks from anon, authenticated');
  for (const who of [null, 'owner', 'cashier']) {
    await as(who);
    await rejects(q('select * from phone_checks'), /permission denied/);
  }
  await as('owner');
  assert.equal((await q('select kopor_phone_verified() as v')).rows[0].v, true);
  await as('cashier');
  assert.equal((await q('select kopor_phone_verified() as v')).rows[0].v, false);
  await q('reset role'); await q(`select set_config('request.jwt.claim.role', 'service_role', false)`);
  const users = (await q(`select kopor_admin_users('', 50, 0) as r`)).rows[0].r.rows;
  assert.equal(users.find((x) => x.phone === '23276000000').verified, true);
  assert.equal(users.find((x) => x.phone === '23278555777').verified, false);
});

await test('Credit Passport: only the owner makes one; figures come from the server; the link opens until revoked', async () => {
  await as('cashier');
  await rejects(q('select kopor_make_passport($1)', [ORG]), /Only the owner/);
  await as('stranger');
  await rejects(q('select kopor_make_passport($1)', [ORG]), /Only the owner/);
  await as('owner');
  const tok = (await q('select kopor_make_passport($1) as t', [ORG])).rows[0].t;
  assert.ok(tok.length >= 32);
  await rejects(q('select kopor_passport_data($1)', [ORG]), /permission denied/);           // raw figures: server only
  // (the test setup grants every table to everyone; re-apply the migration's column grant, as on the real server)
  await q('reset role');
  await q('revoke all on passports from anon, authenticated');
  await q('grant select (id, org_id, token, created_at, expires_at, revoked) on passports to authenticated');
  await as(null);
  const p = (await q('select public_passport($1) as p', [tok])).rows[0].p;
  assert.equal(p.data.months.length, 6);
  assert.ok(Number(p.data.sales_6m) > 0 && p.data.business.name);
  assert.equal((await q('select public_passport($1) as p', ['x'.repeat(40)])).rows[0].p, null);
  await rejects(q('select * from passports'), /permission denied/);
  await as('stranger');
  assert.equal((await q('select id from passports')).rows.length, 0);
  await as('owner');
  const id = (await q('select id from passports')).rows[0].id;
  await as('cashier');
  await rejects(q('select kopor_revoke_passport($1)', [id]), /not found/);
  await as('owner');
  await q('select kopor_revoke_passport($1)', [id]);
  await as(null);
  assert.equal((await q('select public_passport($1) as p', [tok])).rows[0].p, null);
});

await test('text messages: the phone login, signing key and text log are server-only', async () => {
  // (the test setup grants every table to everyone; re-apply the migration's revokes, as on the real server)
  await q('reset role');
  for (const tbl of ['sms_log', 'sms_runs', 'org_secrets']) await q(`revoke all on ${tbl} from anon, authenticated`);
  for (const who of [null, 'owner', 'cashier']) {
    await as(who);
    for (const tbl of ['sms_log', 'sms_runs', 'org_secrets']) await rejects(q(`select * from ${tbl}`), /permission denied/, tbl);
  }
});

await test('daily clean-up: old guest AI counts and logs go; recent ones stay; only the server may run it', async () => {
  for (const who of [null, 'owner']) { await as(who); await rejects(q('select kopor_cleanup()'), /permission denied/); }
  await q('reset role'); await q(`select set_config('request.jwt.claim.role', 'service_role', false)`);
  await q(`insert into ai_usage_anon (key, day, count) values ('old', current_date - 10, 3), ('new', current_date, 1)`);
  await q(`insert into sms_log (org_id, kind, at) values ($1, 'test', now() - interval '200 days'), ($1, 'test', now())`, [ORG]);
  const n = (await q('select kopor_cleanup() as n')).rows[0].n;
  assert.ok(n.ai_guest >= 1 && n.sms_log >= 1);
  assert.deepEqual((await q(`select key from ai_usage_anon where key in ('old', 'new')`)).rows.map((r) => r.key), ['new']);
  assert.equal((await q('select count(*)::int as c from sms_log where org_id = $1', [ORG])).rows[0].c, 1);
});

await test('live location: only while the owner allows it and the person is tapped in; only managers see others', async () => {
  const share = () => q('select kopor_share_location($1, 8.4844, -13.2344, 12) as r', [ORG]).then((x) => x.rows[0].r);
  await q('reset role');                                                         // an earlier test removed the cashier's account
  await q('update members set user_id = $1, active = 1, deleted = 0 where id = $2', [U.cashier, CASHIER_M]);
  await q('delete from attendance where member_id = $1', [CASHIER_M]);
  await as('cashier');
  assert.equal(await share(), 'off');
  await as('owner');
  await q(`update orgs set track_live = 1, work_days = 127, open_at = '00:00', close_at = '00:00' where id = $1`, [ORG]);   // open all day, every day
  await as('cashier');
  assert.equal(await share(), 'not-working');                                   // not tapped in yet
  await q(`insert into attendance (id, org_id, created_at, updated_at, created_by, member_id, date, status, time_in)
           values (gen_random_uuid(), $1, 1, 1, $2, $2, current_date, 'present', '08:00')`, [ORG, CASHIER_M]);
  assert.equal(await share(), 'ok');
  assert.equal(await share(), 'wait');                                          // at most every 20 seconds
  await rejects(q(`insert into staff_live (org_id, member_id, lat, lng, accuracy) values ($1, $2, 0, 0, 1)`, [ORG, OWNER_M]));
  await rejects(q('select kopor_share_location($1, 95, 0, 5)', [ORG]), /Bad position/);
  assert.equal((await q('select member_id from staff_live')).rows.length, 1);  // their own
  await as('stranger');
  await rejects(q('select kopor_share_location($1, 8.48, -13.23, 10)', [ORG]), /Not a member/);
  assert.equal((await q('select * from staff_live')).rows.length, 0);
  assert.equal((await q('select * from staff_track')).rows.length, 0);
  await as('owner');
  const { rows } = await q('select member_id, accuracy from staff_live where org_id = $1', [ORG]);
  assert.deepEqual(rows.map((r) => r.member_id), [CASHIER_M]);
  assert.equal((await q('select count(*)::int as c from staff_track where org_id = $1', [ORG])).rows[0].c, 1);
  // After tap-out nothing more is shared.
  await as('cashier');
  await q(`update attendance set time_out = '17:00' where member_id = $1 and org_id = $2`, [CASHIER_M, ORG]);
  await q(`select set_config('request.jwt.claim.sub', $1, false)`, [U.cashier]);
  await q('reset role'); await q(`update staff_live set at = now() - interval '1 minute'`); await as('cashier');
  assert.equal(await share(), 'not-working');
});

await test('no back-dating: a cashier cannot put a sale on an old or future day; a manager or owner can', async () => {
  const sale = (days) => q(`insert into transactions (id, org_id, created_at, updated_at, created_by, type, category, amount, method, date)
    values (gen_random_uuid(), $1, $2, $2, $3, 'in', 'sale', 100, 'cash', current_date + $4::int)`, [ORG, now(), CASHIER_M, days]);
  await as('cashier');
  await sale(0);
  await sale(-1);                                                   // after midnight / offline phone: still allowed
  await rejects(sale(-5), /err\.backdated/);
  await rejects(sale(3), /err\.backdated/);
  await as('owner');
  await q(`insert into transactions (id, org_id, created_at, updated_at, created_by, type, category, amount, method, date)
    values (gen_random_uuid(), $1, $2, $2, $3, 'in', 'sale', 100, 'cash', current_date - 5)`, [ORG, now(), OWNER_M]);
});

await test('alerts: the database itself flags a short day, a deletion and leaving the shop; only managers see them', async () => {
  await as('owner');
  await q(`update orgs set shop_lat = 8.4844, shop_lng = -13.2344, away_m = 200 where id = $1`, [ORG]);
  await as('cashier');
  const cid = (await q(`insert into closings (id, org_id, created_at, updated_at, created_by, date, expected, counted, difference, momo)
    values (gen_random_uuid(), $1, $2, $2, $3, current_date, 10000, 7000, -3000, '{"orange": {"expected": 5000, "counted": 4000}}') returning id`, [ORG, now(), CASHIER_M])).rows[0].id;
  const tid = (await q(`insert into transactions (id, org_id, created_at, updated_at, created_by, type, category, amount, method, date)
    values (gen_random_uuid(), $1, $2, $2, $3, 'in', 'sale', 2500, 'cash', current_date) returning id`, [ORG, now(), CASHIER_M])).rows[0].id;
  assert.equal((await q('select * from alerts')).rows.length, 0); // cashiers cannot read alerts
  await as('owner');
  await q(`update members set role = 'manager' where id = $1`, [CASHIER_M]);
  await as('cashier');
  await q(`update transactions set deleted = 1 where id = $1`, [tid]);
  await as('owner');
  await q(`update members set role = 'cashier' where id = $1`, [CASHIER_M]);
  await q('reset role');
  // Live position 1 km north of the shop (±20 m): outside the 200 m area.
  await q(`insert into staff_live (org_id, member_id, lat, lng, accuracy) values ($1, $2, 8.4934, -13.2344, 20)
           on conflict (org_id, member_id) do update set lat = excluded.lat, lng = excluded.lng, accuracy = excluded.accuracy, at = now()`, [ORG, CASHIER_M]);
  await as('owner');
  const rows = (await q('select kind, ref, who, amount from alerts where org_id = $1 order by id', [ORG])).rows;
  const by = Object.fromEntries(rows.map((r) => [r.kind, r]));
  assert.deepEqual({ ...by.short, amount: Number(by.short.amount) }, { kind: 'short', ref: cid, who: 'Sorie', amount: 4000 });
  assert.equal(by.deleted.ref, tid);
  assert.equal(by.left.who, 'Sorie');
  // The same hour does not make a second "left" alert.
  await q('reset role');
  await q(`update staff_live set lat = 8.4950, at = now() where member_id = $1`, [CASHIER_M]);
  assert.equal((await q(`select count(*)::int as c from alerts where kind = 'left'`)).rows[0].c, 1);
});

await test('credit limit on the server: a cashier cannot go above it, the owner can', async () => {
  await as('owner');
  await q('update orgs set credit_limit = 50000 where id = $1', [ORG]);
  const contact = (await q(`insert into contacts (id, org_id, created_at, updated_at, created_by, name) values (gen_random_uuid(), $1, $2, $2, $3, 'Limit Test') returning id`, [ORG, now(), OWNER_M])).rows[0].id;
  const credit = (amount, by) => q(`insert into ledger (id, org_id, created_at, updated_at, created_by, contact_id, type, amount, date)
    values (gen_random_uuid(), $1, $2, $2, $3, $4, 'gave', $5, current_date)`, [ORG, now(), by, contact, amount]);
  await as('cashier');
  await credit(40000, CASHIER_M);
  await rejects(credit(20000, CASHIER_M), /err\.creditLimit/);
  await as('owner');
  await credit(20000, OWNER_M);
  await q('update orgs set credit_limit = null where id = $1', [ORG]);
});

await test('weekly report: sales, expenses, cost of goods and warnings per business', async () => {
  await q('reset role');
  const r = (await q(`select * from kopor_weekly_report(current_date - 6) where org_id = $1`, [ORG])).rows[0];
  assert.ok(Number(r.sales) > 0 && r.records > 0);
  assert.ok(r.warnings.some((w) => w.who === 'Sorie' && w.n >= 2));
  await as('owner');
  await rejects(q('select * from kopor_weekly_report(current_date)'), /permission denied/);
});

await test('Pro trial date: only the server sets it; an owner cannot clear it for a second trial', async () => {
  await q('reset role'); await q(`select set_config('request.jwt.claim.role', 'service_role', false)`);
  await q(`update orgs set pro_trial_at = now() where id = $1`, [ORG]);
  await as('owner');
  await q(`update orgs set pro_trial_at = null, updated_at = $2 where id = $1`, [ORG, now() + 900]);
  assert.ok((await q('select pro_trial_at from orgs where id = $1', [ORG])).rows[0].pro_trial_at);
});

await test('business hours: open, closed, night shifts; the hours mode shares without tap-in but never when closed', async () => {
  await q('reset role');
  const open = (t) => q('select kopor_open_now($1, $2::timestamptz) as o', [ORG, t]).then((x) => x.rows[0].o);
  await q(`update orgs set open_at = '08:00', close_at = '18:00', work_days = 63 where id = $1`, [ORG]);   // Mon-Sat
  assert.equal(await open('2026-10-26T09:00:00Z'), true);    // Monday 09:00
  assert.equal(await open('2026-10-26T07:59:00Z'), false);   // before opening
  assert.equal(await open('2026-10-26T18:00:00Z'), false);   // at closing time
  assert.equal(await open('2026-11-01T10:00:00Z'), false);   // Sunday
  await q(`update orgs set open_at = '20:00', close_at = '06:00' where id = $1`, [ORG]);   // night shift
  assert.equal(await open('2026-10-26T23:00:00Z'), true);    // Monday night
  assert.equal(await open('2026-10-27T05:00:00Z'), true);    // early Tuesday, still Monday's shift
  assert.equal(await open('2026-10-26T12:00:00Z'), false);
  // Hours mode: shares without tapping in while open, refuses when closed.
  await q(`update orgs set track_live = 1, track_mode = 'hours', open_at = '00:00', close_at = '00:00', work_days = 127 where id = $1`, [ORG]);
  await q(`delete from attendance where member_id = $1`, [CASHIER_M]);
  await q(`update staff_live set at = now() - interval '1 minute' where member_id = $1`, [CASHIER_M]);
  const share = () => q('select kopor_share_location($1, 8.4844, -13.2344, 12) as r', [ORG]).then((x) => x.rows[0].r);
  await as('cashier');
  assert.equal(await share(), 'ok');                         // no tap-in needed in this mode
  await q('reset role');
  const monday = (await q(`select extract(isodow from now() at time zone 'UTC')::int = 1 as m`)).rows[0].m;
  await q(`update orgs set work_days = 1 where id = $1`, [ORG]);   // open on Mondays only
  await q(`update staff_live set at = now() - interval '1 minute' where member_id = $1`, [CASHIER_M]);
  await as('cashier');
  assert.equal(await share(), monday ? 'ok' : 'closed');
  await q('reset role');
  await q(`update orgs set track_mode = null, track_live = 0, work_days = null, open_at = null, close_at = null where id = $1`, [ORG]);
});

await test('public price list: only with the secret link; shows prices and stock, never costs; cashiers cannot make links', async () => {
  await as('cashier');
  await rejects(q('select kopor_catalog_token($1)', [ORG]), /errx\.role/);
  await as('owner');
  await q(`insert into products (id, org_id, created_at, updated_at, created_by, name, unit, price, cost) values (gen_random_uuid(), $1, $2, $2, $3, 'Rice', 'bag', 120000, 90000)`, [ORG, now(), OWNER_M]);
  const tok = (await q('select kopor_catalog_token($1) as t', [ORG])).rows[0].t;
  assert.ok(tok.length >= 24);
  await as(null);
  const c = (await q('select public_catalog($1) as c', [tok])).rows[0].c;
  assert.equal(c.products.find((p) => p.name === 'Rice').price, 120000);
  assert.ok(!JSON.stringify(c).includes('90000'));                     // the buying price is never shown
  assert.equal((await q('select public_catalog($1) as c', ['x'.repeat(30)])).rows[0].c, null);
  await as('owner');
  const renewed = (await q('select kopor_catalog_token($1, true) as t', [ORG])).rows[0].t;
  await as(null);
  assert.equal((await q('select public_catalog($1) as c', [tok])).rows[0].c, null);   // the old link stops working
  assert.ok((await q('select public_catalog($1) as c', [renewed])).rows[0].c);
});

await test('refund alert: a refund by a manager makes an alert; a handover short does too', async () => {
  await as('owner');
  await q(`update members set role = 'manager' where id = $1`, [CASHIER_M]);   // cashiers cannot record refunds at all
  await as('cashier');
  const rid = (await q(`insert into transactions (id, org_id, created_at, updated_at, created_by, type, category, amount, method, date)
    values (gen_random_uuid(), $1, $2, $2, $3, 'out', 'refund', 900, 'cash', current_date) returning id`, [ORG, now(), CASHIER_M])).rows[0].id;
  const hid = (await q(`insert into closings (id, org_id, created_at, updated_at, created_by, date, expected, counted, difference, kind, handed_to)
    values (gen_random_uuid(), $1, $2, $2, $3, current_date, 5000, 4500, -500, 'handover', $4) returning id`, [ORG, now(), CASHIER_M, OWNER_M])).rows[0].id;
  await as('owner');
  await q(`update members set role = 'cashier' where id = $1`, [CASHIER_M]);
  const a = (await q(`select kind, detail, amount from alerts where ref in ($1, $2) order by kind`, [rid, hid])).rows;
  assert.deepEqual(a.map((x) => [x.kind, x.detail, Number(x.amount)]), [['refund', 'no-sale', 900], ['short', a[1].detail, 500]]);
});

await test('two-person approval: a manager cannot make a big refund or delete an old sale; the request reaches the owner', async () => {
  await as('owner');
  await q(`update members set role = 'manager' where id = $1`, [CASHIER_M]);
  await as('cashier');
  await rejects(q(`insert into transactions (id, org_id, created_at, updated_at, created_by, type, category, amount, method, date)
    values (gen_random_uuid(), $1, $2, $2, $3, 'out', 'refund', 200000, 'cash', current_date)`, [ORG, now(), CASHIER_M]), /err\.needsApproval/);
  await q('reset role');
  const old = (await q(`insert into transactions (id, org_id, created_at, updated_at, created_by, type, category, amount, method, date)
    values (gen_random_uuid(), $1, $2, $2, $3, 'in', 'sale', 500, 'cash', current_date) returning id`, [ORG, now() - 3 * 86400000, OWNER_M])).rows[0].id;
  await as('cashier');
  await rejects(q(`update transactions set deleted = 1 where id = $1`, [old]), /err\.needsApproval/);
  const aid = (await q(`select kopor_request_approval($1, 'delete', $2::jsonb, 500, 'Delete sale Le 5') as id`, [ORG, JSON.stringify({ txnId: old })])).rows[0].id;
  await rejects(q('select kopor_decide_approval($1, true)', [aid]), /errx\.role/);        // a manager cannot approve
  await as('owner');
  assert.equal((await q(`select count(*)::int as c from alerts where kind = 'approval' and ref = $1`, [String(aid)])).rows[0].c, 1);
  await q(`update transactions set deleted = 1, updated_at = $2 where id = $1`, [old, now() + 1000]);   // the owner may
  await q('select kopor_decide_approval($1, true)', [aid]);
  assert.equal((await q('select status from approvals where id = $1', [aid])).rows[0].status, 'done');
  await q(`update members set role = 'cashier' where id = $1`, [CASHIER_M]);
});

await test('tamper-proof history: entries are chained; changing one is refused, and a change made behind the app is detected', async () => {
  await as('owner');
  for (const s of ['Sale 10', 'Sale 20', 'Deleted sale 20']) {
    await q(`insert into audit (id, org_id, created_at, updated_at, created_by, member_name, action, entity, entity_id, summary, at)
      values (gen_random_uuid(), $1, $2, $2, $3, 'Ama', 'create', 'transactions', gen_random_uuid(), $4, $2)`, [ORG, now(), OWNER_M, s]);
  }
  assert.equal((await q('select kopor_verify_audit($1) as v', [ORG])).rows[0].v.ok, true);
  const row = (await q(`select id from audit where org_id = $1 and summary = 'Sale 20'`, [ORG])).rows[0].id;
  // Through the app nobody can change or delete history: the access rules make it change nothing.
  await q(`update audit set summary = 'Sale 2' where id = $1`, [row]).catch(() => {});
  await q(`delete from audit where id = $1`, [row]).catch(() => {});
  assert.equal((await q('select summary from audit where id = $1', [row])).rows[0]?.summary, 'Sale 20');
  // Someone with direct database access edits an entry: the check finds it.
  await q('reset role'); await q(`select set_config('request.jwt.claim.role', 'service_role', false)`);
  await q(`update audit set summary = 'Sale 2' where id = $1`, [row]);
  await as('owner');
  const v = (await q('select kopor_verify_audit($1) as v', [ORG])).rows[0].v;
  assert.equal(v.ok, false);
  assert.equal(v.summary, 'Sale 2');
  await q('reset role'); await q(`select set_config('request.jwt.claim.role', 'service_role', false)`);
  await q(`update audit set summary = 'Sale 20' where id = $1`, [row]);
});

await test('phones list: a new phone alerts the owner; a signed-out phone is told so', async () => {
  await as('cashier');
  const dev = 'phone-' + 'a'.repeat(20);
  assert.equal((await q('select kopor_device_seen($1, $2, $3) as r', [ORG, dev, 'Android · TECNO'])).rows[0].r, 'ok');
  assert.equal((await q('select kopor_device_seen($1, $2, $3) as r', [ORG, dev, 'Android · TECNO'])).rows[0].r, 'ok');
  await rejects(q('select kopor_device_revoke($1, $2, $3)', [ORG, dev, U.owner]), /errx\.role/);   // only the owner can sign others out
  await as('owner');
  assert.equal((await q(`select count(*)::int as c from alerts where kind = 'newDevice' and ref = $1`, [`${dev}:${U.cashier}`])).rows[0].c, 1);
  assert.equal((await q('select count(*)::int as c from devices where org_id = $1', [ORG])).rows[0].c, 1);
  await q('select kopor_device_revoke($1, $2, $3)', [ORG, dev, U.cashier]);
  await as('cashier');
  assert.equal((await q('select kopor_device_seen($1, $2, $3) as r', [ORG, dev, 'Android · TECNO'])).rows[0].r, 'revoked');
  // The owner uses the same shared shop phone: a separate row, not signed out.
  await as('owner');
  assert.equal((await q('select kopor_device_seen($1, $2, $3) as r', [ORG, dev, 'Android · TECNO'])).rows[0].r, 'ok');
  assert.equal((await q('select count(*)::int as c from devices where org_id = $1 and device_id = $2', [ORG, dev])).rows[0].c, 2);
});

await test('agent book: cashiers record deposits, cannot delete or back-date them; strangers see nothing', async () => {
  const now = '(extract(epoch from now()) * 1000)::bigint';
  await as('cashier');
  const id = 'c4c4c4c4-c4c4-4c4c-8c4c-c4c4c4c4c4c4';
  await q(`insert into agent_moves (id, org_id, created_at, updated_at, date, kind, network, amount) values ($1, $2, ${now} - 1200000, ${now} - 1200000, current_date, 'deposit', 'orange', 50000)`, [id, ORG]);
  await rejects(q(`insert into agent_moves (id, org_id, created_at, updated_at, date, kind, network, amount) values (gen_random_uuid(), $1, ${now}, ${now}, current_date - 5, 'withdraw', 'orange', 100)`, [ORG]), /backdated/);
  await rejects(q(`insert into agent_moves (id, org_id, created_at, updated_at, date, kind, network, amount) values (gen_random_uuid(), $1, ${now}, ${now}, current_date, 'deposit', 'cash', 100)`, [ORG]));
  // Older than the 10-minute undo: refused (or quietly ignored by the access rules), so the record stays.
  await q('update agent_moves set deleted = 1 where id = $1', [id]).catch(() => {});
  assert.equal((await q('select deleted from agent_moves where id = $1', [id])).rows[0].deleted, 0);
  await as('stranger');
  assert.equal((await q('select * from agent_moves')).rows.length, 0);
  await as('owner');
  await q(`insert into agent_moves (id, org_id, created_at, updated_at, date, kind, network, amount) values (gen_random_uuid(), $1, ${now}, ${now}, current_date, 'count', 'cash', 0)`, [ORG]);
  assert.equal((await q('select count(*)::int as c from agent_moves')).rows[0].c, 2);
});

await test('payment reversals: server-only tables, and the reversal alert kind', async () => {
  await as('owner');
  const hidden = (t) => q(`select * from ${t}`).then((r) => r.rows.length === 0, (e) => /permission denied/.test(e.message));
  assert.ok(await hidden('monime_reversals'));
  assert.ok(await hidden('job_claims'));
  await q('reset role'); await q(`select set_config('request.jwt.claim.role', 'service_role', false)`);
  await q(`select kopor_alert($1, 'reversal', 'txn-1', 'Musa', 50000, 'INV-0001')`, [ORG]);
  await q(`select kopor_alert($1, 'reversal', 'txn-1', 'Musa', 50000, 'INV-0001')`, [ORG]); // the same reversal only once
  assert.equal((await q(`select count(*)::int as c from alerts where kind = 'reversal'`)).rows[0].c, 1);
});

await test('closing summary: closing the day sends the owner sales, profit, cash short and what customers owe; not a warning', async () => {
  const now = '(extract(epoch from now()) * 1000)::bigint';
  await as('cashier');
  await q(`insert into transactions (id, org_id, created_at, updated_at, type, category, amount, method, date, items)
           values (gen_random_uuid(), $1, ${now}, ${now}, 'in', 'sale', 900000, 'cash', current_date, '[{"qty": 3, "cost": 200000}]')`, [ORG]);
  await q(`insert into closings (id, org_id, created_at, updated_at, date, expected, counted, difference)
           values (gen_random_uuid(), $1, ${now}, ${now}, current_date, 900000, 850000, -50000)`, [ORG]);
  await q('reset role'); await q(`select set_config('request.jwt.claim.role', 'service_role', false)`);
  const a = (await q(`select * from alerts where org_id = $1 and kind = 'closing' order by id desc limit 1`, [ORG])).rows[0];
  assert.ok(a, 'a closing summary');
  const d = JSON.parse(a.detail);
  assert.ok(Number(d.sales) >= 900000);
  assert.equal(Number(d.diff), -50000);
  assert.ok('owed' in d && 'warnings' in d && 'cost' in d);
  const counted = (await q(`select count(*)::int as c from alerts where org_id = $1 and at::date = current_date and kind not in ('closing', 'test')`, [ORG])).rows[0].c;
  assert.equal(Number(d.warnings) <= counted, true);
});

await test('pay small-small plans: cashiers start them, cannot back-date them; strangers see nothing', async () => {
  const now = '(extract(epoch from now()) * 1000)::bigint';
  await as('cashier');
  const C = (await q('select id from contacts where org_id = $1 limit 1', [ORG])).rows[0]?.id ?? '00000000-0000-4000-8000-000000000000';
  await q(`insert into layaways (id, org_id, created_at, updated_at, contact_id, item, total, date) values (gen_random_uuid(), $1, ${now}, ${now}, $2, 'Tecno phone', 300000, current_date)`, [ORG, C]);
  await rejects(q(`insert into layaways (id, org_id, created_at, updated_at, contact_id, item, total, date) values (gen_random_uuid(), $1, ${now}, ${now}, $2, 'Mattress', 50000, current_date - 9)`, [ORG, C]), /backdated/);
  await rejects(q(`insert into layaways (id, org_id, created_at, updated_at, contact_id, item, total, date, status) values (gen_random_uuid(), $1, ${now}, ${now}, $2, 'Bad', 1000, current_date, 'stolen')`, [ORG, C]));
  await as('stranger');
  assert.equal((await q('select * from layaways')).rows.length, 0);
  await as('owner');
  assert.equal((await q('select count(*)::int as c from layaways')).rows[0].c, 1);
  await q(`update savings_goals set auto_pct = 10 where org_id = $1`, [ORG]);
  await rejects(q(`update savings_goals set auto_pct = 150 where org_id = $1`, [ORG]));
});

await test('pay-QR poster link: managers make it, cashiers cannot; renewing changes it; budgets must be a list of limits', async () => {
  await as('cashier');
  await rejects(q('select kopor_pay_token($1, false) as t', [ORG]), /errx.role/);
  await as('owner');
  const first = (await q('select kopor_pay_token($1, false) as t', [ORG])).rows[0].t;
  assert.ok(/^[0-9a-f]{64}$/.test(first));
  assert.equal((await q('select kopor_pay_token($1, false) as t', [ORG])).rows[0].t, first);   // same poster until renewed
  const again = (await q('select kopor_pay_token($1, true) as t', [ORG])).rows[0].t;
  assert.notEqual(again, first);
  await as('stranger');
  await rejects(q('select kopor_pay_token($1, false) as t', [ORG]), /errx.role/);
  await as('owner');
  await q(`update orgs set budgets = '{"transport": 50000}'::jsonb where id = $1`, [ORG]);
  await rejects(q(`update orgs set budgets = '[1, 2]'::jsonb where id = $1`, [ORG]));
});

await test('automations: day not closed, monthly totals, usual sales for this weekday; receipts table is server-only', async () => {
  const now = '(extract(epoch from now()) * 1000)::bigint';
  await q('reset role'); await q(`select set_config('request.jwt.claim.role', 'service_role', false)`);
  const B = 'b7b7b7b7-b7b7-4b7b-8b7b-b7b7b7b7b7b7';
  await q(`insert into branches (id, org_id, created_at, updated_at, name) values ($1, $2, 1, 1, 'Lumley') on conflict do nothing`, [B, ORG]);
  // Sales at a branch today and nobody closed it: listed.
  await q(`insert into transactions (id, org_id, created_at, updated_at, type, category, amount, method, date, branch_id)
           values (gen_random_uuid(), $1, ${now}, ${now}, 'in', 'sale', 70000, 'cash', current_date, $2)`, [ORG, B]);
  let open = (await q('select * from kopor_not_closed(current_date) where org_id = $1 and branch_id = $2', [ORG, B])).rows;
  assert.equal(open.length, 1);
  assert.equal(Number(open[0].sales), 70000);
  await q(`insert into closings (id, org_id, created_at, updated_at, date, expected, counted, difference, branch_id)
           values (gen_random_uuid(), $1, ${now}, ${now}, current_date, 70000, 70000, 0, $2)`, [ORG, B]);
  open = (await q('select * from kopor_not_closed(current_date) where org_id = $1 and branch_id = $2', [ORG, B])).rows;
  assert.equal(open.length, 0);
  // Usual sales: the same weekday one and two weeks ago.
  await q(`insert into transactions (id, org_id, created_at, updated_at, type, category, amount, method, date, branch_id)
           values (gen_random_uuid(), $1, 1, 1, 'in', 'sale', 100000, 'cash', current_date - 7, $2), (gen_random_uuid(), $1, 1, 1, 'in', 'sale', 200000, 'cash', current_date - 14, $2)`, [ORG, B]);
  const s = (await q('select kopor_day_summary($1, current_date, $2) as s', [ORG, B])).rows[0].s;
  assert.equal(Number(s.usual), 150000);
  // Monthly totals: this month's report lists the business.
  const m = (await q(`select * from kopor_month_report(date_trunc('month', current_date)::date) where org_id = $1`, [ORG])).rows[0];
  assert.ok(Number(m.this_month.sales) >= 70000);
  await as('owner');
  const hidden = await q('select * from sms_receipted').then((r) => r.rows.length === 0, (e) => /permission denied/.test(e.message));
  assert.ok(hidden);
});

await test('repeat invoices: each month is claimed once, by managers only; the shop page shows hours and the pay button', async () => {
  await as('owner');
  const inv = { id: 'e9e9e9e9-e9e9-4e9e-8e9e-e9e9e9e9e9e9' };
  await q(`insert into invoices (id, org_id, created_at, updated_at, number, customer, items, date, status, public_token)
           values ($1, $2, 1, 1, 'INV-9001', 'Kamara School', '[]', current_date, 'unpaid', 'inv_repeat_token_0001') on conflict do nothing`, [inv.id, ORG]);
  {
    assert.equal((await q('select kopor_claim_repeat($1, $2, current_date) as ok', [ORG, inv.id])).rows[0].ok, true);
    assert.equal((await q('select kopor_claim_repeat($1, $2, current_date) as ok', [ORG, inv.id])).rows[0].ok, false);   // never twice
    await as('cashier');
    await rejects(q('select kopor_claim_repeat($1, $2, current_date + 31) as ok', [ORG, inv.id]), /errx.role/);
  }
  await as('owner');
  const tok = (await q('select kopor_catalog_token($1, false) as t', [ORG])).rows[0].t;
  await q(`update orgs set open_at = '08:00', close_at = '20:00', work_days = 63 where id = $1`, [ORG]);
  const pay = (await q('select kopor_pay_token($1, false) as t', [ORG])).rows[0].t;
  await as(null);
  const page = (await q('select public_catalog($1) as c', [tok])).rows[0].c;
  assert.equal(page.open_at, '08:00');
  assert.equal(page.work_days, 63);
  assert.equal(page.pay_token, pay);
  assert.ok(!('pin' in page) && !JSON.stringify(page).includes('cost'));
});

await test('receipts: anyone can check a sale by its 12-character code; cancelled and refunded sales say so', async () => {
  await q('reset role');
  const id = 'abcdef12-3456-4789-8abc-def012345678';
  await q(`insert into transactions (id, org_id, created_at, updated_at, type, category, amount, method, date, items) values ($1, $2, 1, 1, 'in', 'sale', 2500, 'cash', current_date, '[{"name":"Rice","qty":2,"price":1250}]')`, [id, ORG]);
  await as(null);
  const ok = (await q('select public_receipt($1) as r', ['ABCD-EF12-3456'])).rows[0].r;
  assert.equal(ok.status, 'ok');
  assert.equal(Number(ok.amount), 2500);
  assert.equal(ok.items[0].name, 'Rice');
  assert.ok(!JSON.stringify(ok).includes('contact'));
  assert.equal((await q('select public_receipt($1) as r', ['abcdef12345'])).rows[0].r, null);   // too short: nothing
  assert.equal((await q('select public_receipt($1) as r', ['000000000000'])).rows[0].r, null);
  await as('owner');
  await q(`insert into transactions (id, org_id, created_at, updated_at, type, category, amount, method, date, refund_of) values (gen_random_uuid(), $1, 2, 2, 'out', 'refund', 2500, 'cash', current_date, $2)`, [ORG, id]);
  await as(null);
  assert.equal((await q('select public_receipt($1) as r', ['abcdef123456'])).rows[0].r.status, 'refunded');
});

await test('referrals: a business cannot give itself Pro or change its invite code or who invited it', async () => {
  await q('reset role');
  const before = (await q('select plan, plan_until from orgs where id = $1', [ORG])).rows[0];
  await as('owner');
  await q(`update orgs set ref_code = 'FREE01', referred_by = id, plan = 'pro', plan_until = 9999999999999 where id = $1`, [ORG]);
  await q('reset role');
  const o = (await q('select ref_code, referred_by, plan, plan_until from orgs where id = $1', [ORG])).rows[0];
  assert.equal(o.ref_code, null);
  assert.equal(o.referred_by, null);
  assert.equal(o.plan, before.plan);
  assert.equal(String(o.plan_until), String(before.plan_until));
  await as('owner');
  // Server-only: the app sees no rewards and cannot add one.
  assert.equal((await q('select * from referral_rewards')).rows.length, 0);
  await rejects(q('insert into referral_rewards (invited_org, inviter) values ($1, $1)', [ORG]), /row-level security|permission denied/);
  await rejects(q('select kopor_active_days($1)', [ORG]), /permission denied/);
});

await test('wallet: shop payments and top-ups are allowed payment kinds, and the app still cannot create any', async () => {
  await q('reset role');
  for (const kind of ['topup', 'transfer', 'transfer_in']) {
    await q(`insert into payment_requests (id, org_id, created_at, updated_at, kind, amount, peer_id) values (gen_random_uuid(), $1, 1, 1, $2, 100, gen_random_uuid())`, [ORG, kind]);
  }
  await rejects(q(`insert into payment_requests (id, org_id, created_at, updated_at, kind, amount) values (gen_random_uuid(), $1, 1, 1, 'gift', 100)`, [ORG]), /check/);
  await as('owner');
  await rejects(q(`insert into payment_requests (id, org_id, created_at, updated_at, kind, amount) values (gen_random_uuid(), $1, 1, 1, 'transfer', 100)`, [ORG]), /row-level security/);
});

console.log(`\n${passed} database security checks passed${process.exitCode ? ' (with failures)' : ''}`);
