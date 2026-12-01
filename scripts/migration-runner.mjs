/**
 * The apply loop of the deploy-time migrator (`scripts/migrate.mjs`), kept apart from the
 * process-level setup (env, pool, exit codes) so it can be tested with a fake client.
 *
 * Two deploys can run the migrator against one database at the same time (a retried build, a
 * preview and a production build sharing a DATABASE_URL). A session-level PostgreSQL advisory
 * lock makes the second one wait, and the applied list is read only after the lock is held,
 * so it sees what the first one just recorded instead of re-running those files.
 */
import { pendingMigrations } from "./migration-plan.mjs";

/** `pg_advisory_lock` key, hashed in the database: one lock per migrator, not per file. */
export const MIGRATION_LOCK_NAME = "13th-desk:migrate";

const LOCK_SQL = "SELECT pg_advisory_lock(hashtext($1))";
const UNLOCK_SQL = "SELECT pg_advisory_unlock(hashtext($1))";
const CREATE_TABLE_SQL =
  "CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())";

/**
 * Apply every pending migration, one transaction per file, while holding the advisory lock.
 * The lock is session-level (migrations commit one by one) and is released in `finally`.
 * @param {{
 *   client: { query: (text: string, values?: unknown[]) => Promise<{ rows?: any[] }> },
 *   entries: Iterable<string>,
 *   readSql: (name: string) => Promise<string>,
 *   log?: (message: string) => void,
 *   logError?: (message: string) => void,
 * }} options
 * @returns {Promise<number>} how many migrations this run applied
 */
export async function runMigrations({
  client,
  entries,
  readSql,
  log = () => {},
  logError = () => {},
}) {
  await client.query(LOCK_SQL, [MIGRATION_LOCK_NAME]);
  try {
    // Inside the lock: two first-ever runs must not race on CREATE TABLE either.
    await client.query(CREATE_TABLE_SQL);
    // Read under the lock, so a run that waited sees what the holder recorded.
    const applied =
      (await client.query("SELECT name FROM _migrations")).rows?.map((r) => r.name) ?? [];

    let count = 0;
    for (const { name } of pendingMigrations(entries, applied)) {
      const text = await readSql(name);
      try {
        await client.query("BEGIN");
        // pg's simple-query protocol runs a whole multi-statement file at once.
        await client.query(text);
        await client.query("INSERT INTO _migrations (name) VALUES ($1)", [name]);
        await client.query("COMMIT");
      } catch (err) {
        logError(`[migrate] error applying ${name}`);
        try {
          await client.query("ROLLBACK");
        } catch {
          // ROLLBACK fails when the connection died — keep the original error.
        }
        throw err;
      }
      log(`[migrate] applied ${name}`);
      count += 1;
    }
    log(count ? `[migrate] done — ${count} migration(s) applied.` : "[migrate] up to date.");
    return count;
  } finally {
    try {
      await client.query(UNLOCK_SQL, [MIGRATION_LOCK_NAME]);
    } catch {
      // A dead connection already dropped the session lock; never mask the real error.
    }
  }
}
