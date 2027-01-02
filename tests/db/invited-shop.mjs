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

export { db, q, passed, test, rejects, U, as, ORG, OWNER_M, CASHIER_M, now };
