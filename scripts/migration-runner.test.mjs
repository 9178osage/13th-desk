import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { MIGRATION_LOCK_NAME, runMigrations } from "./migration-runner.mjs";

const here = dirname(fileURLToPath(import.meta.url));

/**
 * A client that records every query. `appliedRows` is what `SELECT name FROM _migrations`
 * returns; `fail` maps a SQL text (or prefix) to an error to throw.
 */
function fakeClient({ appliedRows = [], fail = {} } = {}) {
  const calls = [];
  return {
    calls,
    async query(text, values) {
      calls.push({ text, values });
      for (const [needle, error] of Object.entries(fail)) {
        if (text.startsWith(needle)) throw error;
      }
      if (text.startsWith("SELECT name FROM _migrations")) {
        return { rows: appliedRows.map((name) => ({ name })) };
      }
      return { rows: [] };
    },
  };
}

const sqlOf = (client) => client.calls.map((c) => c.text);
const readSql = async (name) => `-- ${name}\nSELECT 1;`;

test("the advisory lock is taken before anything reads or writes, and released last", async () => {
  const client = fakeClient();
  const count = await runMigrations({
    client,
    entries: ["0001_a.sql", "0002_b.sql"],
    readSql,
  });
  assert.equal(count, 2);
  const sql = sqlOf(client);
  assert.match(sql[0], /pg_advisory_lock\(hashtext\(\$1\)\)/);
  assert.deepEqual(client.calls[0].values, [MIGRATION_LOCK_NAME]);
  assert.match(sql[1], /^CREATE TABLE IF NOT EXISTS _migrations/);
  assert.equal(sql[2], "SELECT name FROM _migrations");
  assert.match(sql.at(-1), /pg_advisory_unlock\(hashtext\(\$1\)\)/);
  assert.deepEqual(client.calls.at(-1).values, [MIGRATION_LOCK_NAME]);
  assert.equal(sql.filter((s) => s.includes("pg_advisory_lock")).length, 1);
  assert.equal(sql.filter((s) => s.includes("pg_advisory_unlock")).length, 1);
});

test("the applied list is read under the lock, so files another run just recorded are skipped", async () => {
  // Models a second deploy that waited on the lock while the first applied 0001.
  const client = fakeClient({ appliedRows: ["0001_a.sql"] });
  const messages = [];
  const count = await runMigrations({
    client,
    entries: ["0001_a.sql", "0002_b.sql"],
    readSql,
    log: (m) => messages.push(m),
  });
  assert.equal(count, 1);
  const inserts = client.calls.filter((c) => c.text.startsWith("INSERT INTO _migrations"));
  assert.deepEqual(
    inserts.map((c) => c.values),
    [["0002_b.sql"]],
  );
  assert.ok(messages.includes("[migrate] applied 0002_b.sql"));
  assert.ok(!messages.includes("[migrate] applied 0001_a.sql"));
  const lock = sqlOf(client).findIndex((s) => s.includes("pg_advisory_lock"));
  const read = sqlOf(client).indexOf("SELECT name FROM _migrations");
  assert.ok(lock >= 0 && read > lock);
});

test("nothing pending still locks, reads, and unlocks", async () => {
  const client = fakeClient({ appliedRows: ["0001_a.sql"] });
  const messages = [];
  const count = await runMigrations({
    client,
    entries: ["0001_a.sql", "auth"],
    readSql,
    log: (m) => messages.push(m),
  });
  assert.equal(count, 0);
  assert.deepEqual(messages, ["[migrate] up to date."]);
  assert.match(sqlOf(client).at(-1), /pg_advisory_unlock/);
});

test("a failing file rolls back, still releases the lock, and rethrows the original error", async () => {
  const boom = Object.assign(new Error("syntax error"), { code: "42601" });
  const client = fakeClient({ fail: { "-- 0002_b.sql": boom } });
  const errors = [];
  await assert.rejects(
    runMigrations({
      client,
      entries: ["0001_a.sql", "0002_b.sql", "0003_c.sql"],
      readSql,
      logError: (m) => errors.push(m),
    }),
    (err) => err === boom,
  );
  const sql = sqlOf(client);
  assert.ok(sql.includes("ROLLBACK"));
  assert.ok(!sql.some((s) => s.startsWith("-- 0003_c.sql")), "stops at the first failure");
  assert.match(sql.at(-1), /pg_advisory_unlock/);
  assert.deepEqual(errors, ["[migrate] error applying 0002_b.sql"]);
});

test("a failed unlock never replaces the migration error, and never fails a good run", async () => {
  const boom = new Error("bad sql");
  const failing = fakeClient({
    fail: { "-- 0001_a.sql": boom, "SELECT pg_advisory_unlock": new Error("connection lost") },
  });
  await assert.rejects(
    runMigrations({ client: failing, entries: ["0001_a.sql"], readSql }),
    (err) => err === boom,
  );
  const good = fakeClient({ fail: { "SELECT pg_advisory_unlock": new Error("connection lost") } });
  assert.equal(await runMigrations({ client: good, entries: ["0001_a.sql"], readSql }), 1);
});

test("if the lock cannot be taken, nothing is applied and no unlock is attempted", async () => {
  const lockError = new Error("connection refused");
  const client = fakeClient({ fail: { "SELECT pg_advisory_lock": lockError } });
  await assert.rejects(
    runMigrations({ client, entries: ["0001_a.sql"], readSql }),
    (err) => err === lockError,
  );
  assert.equal(client.calls.length, 1);
});

test("migrate.mjs applies through the locked runner and still skips without a DATABASE_URL", () => {
  const source = readFileSync(join(here, "migrate.mjs"), "utf8");
  assert.match(source, /import \{ runMigrations \} from "\.\/migration-runner\.mjs"/);
  assert.match(source, /await runMigrations\(/);
  assert.doesNotMatch(
    source,
    /(?:FROM|INTO|TABLE IF NOT EXISTS) _migrations/,
    "the SQL lives in the runner",
  );

  for (const value of [undefined, "", "   "]) {
    const env = { ...process.env };
    delete env.DATABASE_URL;
    if (value !== undefined) env.DATABASE_URL = value;
    const result = spawnSync(process.execPath, [join(here, "migrate.mjs")], {
      env,
      encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /DATABASE_URL not set — skipping/);
  }
});
