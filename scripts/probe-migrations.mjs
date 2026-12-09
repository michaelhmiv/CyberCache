/**
 * Probe a live database for migration markers (0104–0107) and, in
 * apply mode, apply the missing migration files.
 *
 * Env:
 *   DRILL_ADMIN_URL — connection string for the target database.
 *   DRILL_MODE      — "probe" (default) or "apply" (apply APPLY_FILES).
 *   APPLY_FILES     — comma-separated migration filenames (apply mode).
 *
 * Prints RESULT lines. Read-only in probe mode.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Pool } = pg;
const url = process.env.DRILL_ADMIN_URL ?? '';
if (!url) throw new Error('DRILL_ADMIN_URL not set');
const mode = process.env.DRILL_MODE ?? 'probe';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const migDir = path.join(root, 'db', 'migrations');

const pool = new Pool({ connectionString: url });
try {
  const col = async (table, column) =>
    (await pool.query(
      `select 1 from information_schema.columns where table_schema='public' and table_name=$1 and column_name=$2`,
      [table, column],
    )).rows.length > 0;
  const tbl = async (table) =>
    (await pool.query(
      `select 1 from information_schema.tables where table_schema='public' and table_name=$1`,
      [table],
    )).rows.length > 0;
  const fn = async (name) =>
    (await pool.query(
      `select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=$1`,
      [name],
    )).rows.length > 0;

  const markers = {
    '0104 cc_delete_account fn': await fn('cc_delete_account'),
    '0105 cc_craft_recipe_catalog fn': await fn('cc_craft_recipe_catalog'),
    '0106 profiles.roaming_survival_state': await col('profiles', 'roaming_survival_state'),
    '0106 profiles.roaming_claim_banked_ticks': await col('profiles', 'roaming_claim_banked_ticks'),
    '0106 profiles.last_roaming_claim_at': await col('profiles', 'last_roaming_claim_at'),
    '0107 world_boss_cycles table': await tbl('world_boss_cycles'),
    '0107 world_boss_contributions table': await tbl('world_boss_contributions'),
    '0110 auth_identities.username': await col('auth_identities', 'username'),
    '0110 auth_identities.avatar_url': await col('auth_identities', 'avatar_url'),
  };
  for (const [k, v] of Object.entries(markers)) console.log(`RESULT MARKER ${v ? 'PRESENT' : 'MISSING'} ${k}`);

  if (mode === 'apply') {
    const files = (process.env.APPLY_FILES ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    for (const f of files) {
      await pool.query(fs.readFileSync(path.join(migDir, f), 'utf8'));
      console.log(`RESULT APPLIED ${f}`);
    }
  }
} finally {
  await pool.end().catch(() => {});
}
console.log('RESULT DONE');
