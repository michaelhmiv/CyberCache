/**
 * Drill for migration 0109 (Guided Milestones backend).
 *
 * Connects to a Postgres admin database (DRILL_ADMIN_URL), creates a
 * throwaway database `drill0109`, applies the full migration chain in
 * filename order, then asserts:
 *   1. All 0109 tables, 9 seeded definitions, and 3 functions exist.
 *   2. Functional: fresh profile -> unmet claim rejected -> satisfy
 *      ms_roam_kill, ms_send_dispatch (fuel cells), and ms_cache_rank
 *      (cache rank tokens) -> exact catalog rewards land -> second claim
 *      rejected with no balance change.
 *   3. Production simulation: drop 0109 objects, apply ONLY 0109, assert
 *      markers restored.
 *   4. Idempotency: apply 0109 a second time without error.
 * Drops the throwaway database at the end. Prints RESULT lines.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Pool } = pg;
const adminUrl = process.env.DRILL_ADMIN_URL ?? '';
if (!adminUrl) throw new Error('DRILL_ADMIN_URL not set');
const DRILL_DB = 'drill0109';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const migDir = path.join(root, 'db', 'migrations');
const files = fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();

const admin = new Pool({ connectionString: adminUrl });
let failures = 0;
const check = (name, ok) => {
  console.log(`RESULT ${ok ? 'PASS' : 'FAIL'} ${name}`);
  if (!ok) failures++;
};

async function assertMarkers(pool, prefix) {
  const tbl = async (t) =>
    (await pool.query(
      `select 1 from information_schema.tables where table_schema='public' and table_name=$1`,
      [t],
    )).rows.length > 0;
  const fn = async (f) =>
    (await pool.query(
      `select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=$1`,
      [f],
    )).rows.length > 0;

  check(`${prefix}: table guided_milestone_definitions`, await tbl('guided_milestone_definitions'));
  check(`${prefix}: table player_milestone_claims`, await tbl('player_milestone_claims'));
  check(`${prefix}: fn cc_guided_milestone_completed`, await fn('cc_guided_milestone_completed'));
  check(`${prefix}: fn cc_evaluate_guided_milestones`, await fn('cc_evaluate_guided_milestones'));
  check(`${prefix}: fn cc_claim_guided_milestone`, await fn('cc_claim_guided_milestone'));
  const countRes = await pool.query(`select count(*)::int as c from public.guided_milestone_definitions`);
  check(`${prefix}: 9 milestone definitions seeded`, countRes.rows[0]?.c === 9);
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

    await assertMarkers(pool, 'full-chain');

    // Functional test on a fresh guest account + auto-created profile
    const acct = await pool.query(`insert into public.auth_accounts (is_guest) values (true) returning id`);
    const uid = acct.rows[0].id;
    await pool.query(
      `update public.profiles
          set credits = 1000,
              materials = '{"Scrap": 100}'::jsonb,
              cache_tokens = 2,
              cache_rank_tokens = 1,
              consumables = '{}'::jsonb
        where id = $1`,
      [uid],
    );

    const evalBefore = (await pool.query(`select public.cc_evaluate_guided_milestones($1) as r`, [uid])).rows[0].r;
    check('functional: 9 milestones evaluated', Array.isArray(evalBefore) && evalBefore.length === 9);
    check('functional: all start incomplete', evalBefore.every((m) => m.completed === false && m.claimed === false));

    // Unmet claim must fail
    let unmetErr = '';
    try {
      await pool.query(`select public.cc_claim_guided_milestone($1, 'ms_roam_kill')`, [uid]);
    } catch (e) {
      unmetErr = e instanceof Error ? e.message : String(e);
    }
    check('functional: unmet claim rejected', unmetErr.includes('Milestone condition not met'));

    // Satisfy ms_roam_kill and claim
    await pool.query(
      `insert into public.player_stat_counters (user_id, stat_key, stat_value) values ($1, 'combat.roaming_kills', 1)`,
      [uid],
    );
    const claimRoam = (await pool.query(`select public.cc_claim_guided_milestone($1, 'ms_roam_kill') as r`, [uid])).rows[0].r;
    check('functional: ms_roam_kill credits +150', Number(claimRoam.profile.credits) === 1150);
    check('functional: ms_roam_kill scrap +25', Number(claimRoam.profile.scrap) === 125);
    check('functional: ms_roam_kill cache_tokens +1', Number(claimRoam.profile.cache_tokens) === 3);

    // Second claim rejected
    let dupErr = '';
    try {
      await pool.query(`select public.cc_claim_guided_milestone($1, 'ms_roam_kill')`, [uid]);
    } catch (e) {
      dupErr = e instanceof Error ? e.message : String(e);
    }
    check('functional: double claim rejected', dupErr.includes('Milestone already claimed'));

    // Satisfy ms_send_dispatch and claim (verifies GenericFuelCell batch + consumables)
    await pool.query(
      `insert into public.dispatch_missions (user_id, contract_family, offer_id, seed, destination_area_id, duration_hours, ends_at)
       values ($1, 'foot', 'drill_offer', 'drill_seed', 'dustwaste_frontier', 2, now() + interval '2 hours')`,
      [uid],
    );
    const claimDisp = (await pool.query(`select public.cc_claim_guided_milestone($1, 'ms_send_dispatch') as r`, [uid])).rows[0].r;
    check('functional: ms_send_dispatch credits +250', Number(claimDisp.profile.credits) === 1400);
    check('functional: ms_send_dispatch scrap +20', Number(claimDisp.profile.scrap) === 145);
    check('functional: ms_send_dispatch GenericFuelCell +2', Number(claimDisp.profile.consumables.GenericFuelCell) === 2);
    const batchQty = (await pool.query(
      `select coalesce(sum(quantity), 0)::int as q from public.consumable_batches where owner_user_id = $1 and consumable_type = 'GenericFuelCell'`,
      [uid],
    )).rows[0].q;
    check('functional: GenericFuelCell consumable_batches qty = 2', batchQty === 2);

    // Satisfy ms_cache_rank and claim (verifies cache_rank_tokens +2)
    await pool.query(`update public.profiles set cache_rank_spends = '{"credits": 1}'::jsonb where id = $1`, [uid]);
    const claimRank = (await pool.query(`select public.cc_claim_guided_milestone($1, 'ms_cache_rank') as r`, [uid])).rows[0].r;
    check('functional: ms_cache_rank credits +500', Number(claimRank.profile.credits) === 1900);
    check('functional: ms_cache_rank scrap +60', Number(claimRank.profile.scrap) === 205);
    check('functional: ms_cache_rank cache_rank_tokens +2', Number(claimRank.profile.cache_rank_tokens) === 3);

    // Production upgrade simulation: drop 0109 objects, apply ONLY 0109
    await pool.query(`
      drop function if exists public.cc_claim_guided_milestone(uuid, text);
      drop function if exists public.cc_evaluate_guided_milestones(uuid);
      drop function if exists public.cc_guided_milestone_completed(uuid, text, public.profiles);
      drop table if exists public.player_milestone_claims;
      drop table if exists public.guided_milestone_definitions;
    `);
    const only0109 = fs.readFileSync(path.join(migDir, '0109_guided_milestones.sql'), 'utf8');
    await pool.query(only0109);
    await assertMarkers(pool, 'after-0109-only');

    // Idempotency: re-apply 0109 cleanly
    await pool.query(only0109);
    await assertMarkers(pool, 'after-0109-reapply');
  } finally {
    await pool.end().catch(() => {});
    await admin.query(`drop database if exists ${DRILL_DB}`);
  }
} finally {
  await admin.end().catch(() => {});
}
console.log(`RESULT ${failures === 0 ? 'ALL-PASS' : `FAILURES=${failures}`}`);
process.exit(failures === 0 ? 0 : 1);
