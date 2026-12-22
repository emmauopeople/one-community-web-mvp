import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

// These files were applied with CRLF on the original Windows deployment.
// Accept the recorded digest only when the checked-out SQL reproduces it.
const legacyWindows = new Map([
  ['003_provider_location.sql', '4b51df8b867b51f14d135e43f99006719307f6a729ebfe189cf7fefa7f42990c'],
  ['004_provider_names.sql', 'a820d9927fc71ac09521baf015f669a062ca6818454435174f896fba5930b1b4'],
  ['005_moderated_reviews.sql', 'b6e3ff10f1892f3c5b18dffb3b0b36cd1aae1af2d5f21722f01401824ba01ec9'],
  ['006_review_lifecycle.sql', '11ce25d9c0aca2f44411a075aec5ab0ecb059773266b96baaa84d5cd41b43f1c'],
  ['007_event_language.sql', 'a19b065770641b72bc5a12a8d90e55b1054c076944d222a3b96e6e7fb9c6964b'],
  ['009_public_feedback.sql', '707450a9ab4e6beaff675372fb069659e4daf54feca7a3eb217eba367a923406'],
  ['010_feedback_general_category.sql', '79620fb8b75a62ac54c2d2a028808b2522f1271b6f1227e7af94ec0a8e012ee9'],
  ['011_email_account_recovery.sql', '5107c267476bfd38c80b79e318700d0c0005bc0301ecf9a3804f0be48478f22f'],
  ['012_recovery_verified_reset.sql', 'bd0c74cc1d7b69a57a5b7bb9644769277e8ef1e1737b8b2db8f36d053530631d'],
]);

function matchesApplied(migration, recorded) {
  if (migration.checksum === recorded) return true;
  if (!legacyWindows.has(migration.name) || legacyWindows.get(migration.name) !== recorded) return false;
  const windowsSql = migration.sql.replace(/\r?\n/g, '\r\n');
  return createHash('sha256').update(windowsSql).digest('hex') === recorded;
}

export async function loadMigrations(directory) {
  const names = (await readdir(directory)).filter(name => /^\d{3}_[a-z0-9_]+\.sql$/.test(name)).sort();
  if (!names.length) throw new Error('No migrations found');
  const versions = names.map(name => name.slice(0, 3));
  if (new Set(versions).size !== versions.length) throw new Error('Duplicate migration version');
  return Promise.all(names.map(async name => {
    const raw = await readFile(path.join(directory, name), 'utf8');
    const sql = legacyWindows.has(name) ? raw.replace(/\r\n/g, '\n') : raw;
    return { name, sql, checksum: createHash('sha256').update(sql).digest('hex') };
  }));
}

// The caller holds the migration advisory lock on the same database connection.
export async function applyMigrations(client, migrations) {
  await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now()
  )`);
  const applied = new Map((await client.query('SELECT name, checksum FROM schema_migrations')).rows.map(row => [row.name, row.checksum]));
  const known = new Set(migrations.map(m => m.name));
  for (const name of applied.keys()) if (!known.has(name)) throw new Error(`Applied migration missing from checkout: ${name}`);
  const completed = [];
  for (const migration of migrations) {
    if (applied.has(migration.name)) {
      if (!matchesApplied(migration, applied.get(migration.name))) throw new Error(`Migration checksum changed: ${migration.name}`);
      continue;
    }
    if ([...applied.keys()].some(name => name > migration.name)) throw new Error(`Out-of-order migration: ${migration.name}`);
    await client.query('BEGIN');
    try {
      await client.query(migration.sql);
      await client.query('INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)', [migration.name, migration.checksum]);
      await client.query('COMMIT');
      applied.set(migration.name, migration.checksum);
      completed.push(migration.name);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  }
  return completed;
}
