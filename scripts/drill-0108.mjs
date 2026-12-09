/**
 * Drill for migration 0108 (cc_delete_account restoration).
 *
 * Connects to a Postgres admin database (DRILL_ADMIN_URL), creates a
 * throwaway database `drill0108`, applies the full migration chain in
 * filename order, then asserts:
 *   1. cc_delete_account exists after the full chain.
 *   2. Functional: insert a guest account, call the function -> true,
 *      account gone; second call -> false.
 *   3. Production simulation: drop the function (the state production
 *      is in), apply ONLY 0108, assert the function is back.
 *   4. Idempotency: apply 0108 a second time without error.
 * Drops the throwaway database at the end. Prints RESULT lines.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Pool } = pg;
const adminUrl = process.env.DRILL_ADMIN_URL ?? '';
if (!adminUrl) throw new Error('DRILL_ADMIN_URL not set');
const DRILL_DB = 'drill0108';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const migDir = path.join(root, 'db', 'migrations');
const files = fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();

const admin = new Pool({ connectionString: adminUrl });
let failures = 0;
const check = (name, ok) => {
  console.log(`RESULT ${ok ? 'PASS' : 'FAIL'} ${name}`);
  if (!ok) failures++;
};

// Apply-only mode: apply ONLY 0108 to the admin URL's own database and
// verify the function exists. Used to land the fix on a live database
// after the full drill passes on a throwaway one.
if (process.env.DRILL_MODE === 'apply0108') {
  try {
    const sql = fs.readFileSync(path.join(migDir, '0108_delete_account_function.sql'), 'utf8');
    await admin.query(sql);
    const { rows } = await admin.query(
      `select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname='public' and p.proname='cc_delete_account'`,
    );
    check('0108 applied; cc_delete_account exists', rows.length > 0);
  } finally {
    await admin.end().catch(() => {});
  }
  console.log(`RESULT ${failures === 0 ? 'ALL-PASS' : `FAILURES=${failures}`}`);
  process.exit(failures === 0 ? 0 : 1);
}

try {
  await admin.query(`drop database if exists ${DRILL_DB}`);
  await admin.query(`create database ${DRILL_DB}`);
  const u = new URL(adminUrl);
  u.pathname = `/${DRILL_DB}`;
  const pool = new Pool({ connectionString: u.toString() });
  try {
    for (const f of files) {
      await pool.query(fs.readFileSync(path.join(migDir, f), 'utf8'));
    }
    console.log(`RESULT INFO applied ${files.length} migrations`);

    const fnExists = async () =>
      (await pool.query(`select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname='public' and p.proname='cc_delete_account'`)).rows.length > 0;
    check('function exists after full chain', await fnExists());

    const functional = async (label) => {
      const { rows } = await pool.query(
        `insert into public.auth_accounts (is_guest) values (true) returning id`,
      );
      const id = rows[0].id;
      const del = await pool.query(`select public.cc_delete_account($1) as d`, [id]);
      const gone = await pool.query(`select 1 from public.auth_accounts where id = $1`, [id]);
      const again = await pool.query(`select public.cc_delete_account($1) as d`, [id]);
      check(`${label}: delete returns true`, del.rows[0].d === true);
      check(`${label}: account row gone`, gone.rows.length === 0);
      check(`${label}: second delete returns false`, again.rows[0].d === false);
    };
    await functional('full-chain');

    // Production simulation: function missing, apply only 0108.
    await pool.query(`drop function if exists public.cc_delete_account(uuid)`);
    check('function dropped for prod simulation', !(await fnExists()));
    const only0108 = fs.readFileSync(path.join(migDir, '0108_delete_account_function.sql'), 'utf8');
    await pool.query(only0108);
    check('0108 restores the function', await fnExists());
    await functional('after-0108-only');

    // Idempotency.
    await pool.query(only0108);
    check('0108 re-apply is idempotent', await fnExists());
  } finally {
    await pool.end().catch(() => {});
    await admin.query(`drop database if exists ${DRILL_DB}`);
  }
} finally {
  await admin.end().catch(() => {});
}
console.log(`RESULT ${failures === 0 ? 'ALL-PASS' : `FAILURES=${failures}`}`);
process.exit(failures === 0 ? 0 : 1);
