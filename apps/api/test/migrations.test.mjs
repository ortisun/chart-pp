import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { openStore } from "../store.mjs";

// Simulate the unversioned release without touching other service tests.
async function fixture(t, postgres) {
  if (!postgres) {
    const folder = await mkdtemp(join(tmpdir(), "chart-upgrade-"));
    const url = join(folder, "legacy.sqlite");
    const db = new DatabaseSync(url);
    t.after(async () => { db.close(); await rm(folder, { recursive: true }); });
    return { url, run: sql => db.exec(sql), rows: sql => db.prepare(sql).all() };
  }
  const { Client } = await import("pg");
  const url = new URL(process.env.LC_TEST_DATABASE_URL);
  const schema = "upgrade_" + randomUUID().replaceAll("-", "");
  const db = new Client({ connectionString: url.href });
  await db.connect();
  await db.query("CREATE SCHEMA " + schema);
  t.after(async () => {
    try { await db.query("DROP SCHEMA " + schema + " CASCADE"); }
    finally { await db.end(); }
  });
  await db.query("SET search_path TO " + schema);
  url.searchParams.set("options", "-c search_path=" + schema);
  return { url: url.href, run: sql => db.query(sql), rows: async sql => (await db.query(sql)).rows };
}

for (const postgres of process.env.LC_TEST_DATABASE_URL ? [false, true] : [false]) {
  const backend = postgres ? "PostgreSQL" : "SQLite";
  test(backend + " upgrades legacy data once and refuses incompatible histories", async t => {
    const { url, run, rows } = await fixture(t, postgres);
    await run("CREATE TABLE workspaces (id TEXT PRIMARY KEY, name TEXT NOT NULL, created TEXT NOT NULL)");
    await run("INSERT INTO workspaces VALUES ('a', 'Old workspace', '2026-12-01')");
    const start = async () => (await openStore(url)).close();
    if (postgres) await Promise.all([start(), start()]);
    else await start();
    await run("INSERT INTO story_drafts VALUES ('s', 7, 'saved')");
    await start();
    const versions = async () => (await rows("SELECT version FROM chart_migrations ORDER BY version")).map(row => row.version);
    assert.deepEqual(await versions(), [1, 2]);
    assert.equal((await rows("SELECT name FROM workspaces"))[0].name, "Old workspace");
    assert.equal((await rows("SELECT checkpoint FROM story_drafts"))[0].checkpoint, "saved");
    await run("DELETE FROM chart_migrations WHERE version = 1");
    await assert.rejects(start, /migration history/);
    await run("UPDATE chart_migrations SET version = 999 WHERE version = 2");
    await assert.rejects(start, /migration history/);
    assert.deepEqual(await versions(), [999]);
  });

  test(backend + " rolls back a broken upgrade and can retry without losing drafts", async t => {
    const { url, run, rows } = await fixture(t, postgres);
    await run("CREATE TABLE story_drafts (story TEXT PRIMARY KEY, version INTEGER NOT NULL, legacy TEXT NOT NULL)");
    await run("INSERT INTO story_drafts VALUES ('s', 3, 'unsent')");
    await assert.rejects(openStore(url), /checkpoint/);
    await assert.rejects(async () => rows("SELECT * FROM chart_migrations"));
    await assert.rejects(async () => rows("SELECT * FROM workspaces"));
    await run("ALTER TABLE story_drafts RENAME COLUMN legacy TO checkpoint");
    await (await openStore(url)).close();
    assert.equal((await rows("SELECT checkpoint FROM story_drafts"))[0].checkpoint, "unsent");
    await run("UPDATE chart_migrations SET checksum = 'changed' WHERE version = 1");
    await assert.rejects(openStore(url), /migration history/);
  });
}
