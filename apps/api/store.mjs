import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

// Keep published statements unchanged. Append a new group for each upgrade.
const baseline = [
  `CREATE TABLE IF NOT EXISTS workspaces (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, created TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS workspace_members (
    workspace TEXT NOT NULL, member_user TEXT NOT NULL, role TEXT NOT NULL, created TEXT NOT NULL,
    PRIMARY KEY (workspace, member_user)
  )`,
  `CREATE TABLE IF NOT EXISTS stories (
    id TEXT PRIMARY KEY, workspace TEXT NOT NULL, created TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS story_revisions (
    story TEXT NOT NULL, revision INTEGER NOT NULL, title TEXT NOT NULL, source TEXT NOT NULL,
    scenes TEXT NOT NULL, author TEXT NOT NULL, created TEXT NOT NULL,
    PRIMARY KEY (story, revision)
  )`,
  `CREATE TABLE IF NOT EXISTS comments (
    id TEXT PRIMARY KEY, workspace TEXT NOT NULL, story TEXT NOT NULL, scene TEXT NOT NULL,
    author TEXT NOT NULL, text TEXT NOT NULL, created TEXT NOT NULL, resolved INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS presence (
    workspace TEXT NOT NULL, member_user TEXT NOT NULL, story TEXT, scene TEXT,
    presenting INTEGER NOT NULL, updated BIGINT NOT NULL,
    PRIMARY KEY (workspace, member_user)
  )`,
  `CREATE TABLE IF NOT EXISTS repositories (
    workspace TEXT NOT NULL, name TEXT NOT NULL, url TEXT NOT NULL, revision TEXT NOT NULL,
    PRIMARY KEY (workspace, name)
  )`,
  `CREATE TABLE IF NOT EXISTS libraries (
    workspace TEXT NOT NULL, name TEXT NOT NULL, version TEXT NOT NULL, visibility TEXT NOT NULL,
    content TEXT NOT NULL, created TEXT NOT NULL,
    PRIMARY KEY (workspace, name, version)
  )`,
  `CREATE TABLE IF NOT EXISTS trace_spans (
    workspace TEXT NOT NULL, trace_id TEXT NOT NULL, span_id TEXT NOT NULL, name TEXT NOT NULL,
    service TEXT NOT NULL, start_nanos TEXT NOT NULL, duration REAL NOT NULL, parent_span_id TEXT,
    failed INTEGER NOT NULL,
    PRIMARY KEY (workspace, trace_id, span_id)
  )`,
  `CREATE TABLE IF NOT EXISTS audit (
    id TEXT PRIMARY KEY, workspace TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, created TEXT NOT NULL
  )`,
  "CREATE INDEX IF NOT EXISTS story_workspace ON stories (workspace)",
  "CREATE INDEX IF NOT EXISTS audit_workspace_created ON audit (workspace, created)",
  "CREATE INDEX IF NOT EXISTS trace_workspace_trace ON trace_spans (workspace, trace_id)",
];

const drafts = [
  `CREATE TABLE IF NOT EXISTS story_drafts (
    story TEXT PRIMARY KEY, version INTEGER NOT NULL, checkpoint TEXT NOT NULL
  )`,
];
const migrations = [baseline, drafts].map(statements => ({
  statements,
  checksum: createHash("sha256").update(JSON.stringify(statements)).digest("hex"),
}));

async function migrate(store) {
  await store.transaction(async db => {
    // SQLite already holds BEGIN IMMEDIATE. PostgreSQL serializes even the
    // first two starts, before the history table exists.
    if (store.kind === "postgresql") await db.get("SELECT pg_advisory_xact_lock(727003)");
    await db.run(`CREATE TABLE IF NOT EXISTS chart_migrations (
      version INTEGER PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL
    )`);
    const history = await db.all("SELECT version, checksum FROM chart_migrations ORDER BY version");
    for (const [i, row] of history.entries()) {
      if (row.version !== i + 1 || migrations[i]?.checksum !== row.checksum) {
        throw new Error("Unexpected chart migration history at version " + row.version +
          ". Check the database and application versions before restarting.");
      }
    }
    for (let i = history.length; i < migrations.length; i++) {
      const { statements, checksum } = migrations[i];
      for (const sql of statements) await db.run(sql);
      await db.run("INSERT INTO chart_migrations (version, checksum, applied_at) VALUES (?, ?, ?)",
        [i + 1, checksum, new Date().toISOString()]);
    }
    // IF NOT EXISTS adopts unversioned installations. Check the columns
    // before committing so an incompatible draft table cannot be marked current.
    await db.all("SELECT id, name, created FROM workspaces LIMIT 0");
    await db.all("SELECT workspace, member_user, role, created FROM workspace_members LIMIT 0");
    await db.all("SELECT id, workspace, created FROM stories LIMIT 0");
    await db.all("SELECT story, revision, title, source, scenes, author, created FROM story_revisions LIMIT 0");
    await db.all("SELECT story, version, checkpoint FROM story_drafts LIMIT 0");
  });
}

function postgresSql(sql) {
  let index = 0;
  return sql.replaceAll("?", () => `$${++index}`);
}

function sqliteConnection(file) {
  const database = new DatabaseSync(file);
  database.exec("PRAGMA foreign_keys = ON");
  database.exec("PRAGMA busy_timeout = 5000");
  if (file !== ":memory:") database.exec("PRAGMA journal_mode = WAL");

  const connection = {
    async get(sql, parameters = []) {
      return database.prepare(sql).get(...parameters);
    },
    async all(sql, parameters = []) {
      return database.prepare(sql).all(...parameters);
    },
    async run(sql, parameters = []) {
      return database.prepare(sql).run(...parameters);
    },
    async lockWorkspace() {},
  };

  let tail = Promise.resolve();
  async function queued(work, transaction) {
    const previous = tail;
    let release;
    tail = new Promise(resolve => { release = resolve; });
    await previous;
    try {
      if (transaction) database.exec("BEGIN IMMEDIATE");
      const result = await work(connection);
      if (transaction) database.exec("COMMIT");
      return result;
    } catch (error) {
      if (transaction && database.isTransaction) database.exec("ROLLBACK");
      throw error;
    } finally {
      release();
    }
  }

  return {
    kind: "sqlite",
    read: work => queued(work, false),
    transaction: work => queued(work, true),
    async close() {
      await tail;
      database.close();
    },
  };
}

async function postgresConnection(url) {
  const { Pool } = await import("pg");
  const pool = new Pool({ connectionString: url });

  function connection(client) {
    return {
      async get(sql, parameters = []) {
        return (await client.query(postgresSql(sql), parameters)).rows[0];
      },
      async all(sql, parameters = []) {
        return (await client.query(postgresSql(sql), parameters)).rows;
      },
      async run(sql, parameters = []) {
        return client.query(postgresSql(sql), parameters);
      },
      async lockWorkspace(id) {
        await client.query("SELECT id FROM workspaces WHERE id = $1 FOR UPDATE", [id]);
      },
    };
  }

  return {
    kind: "postgresql",
    async read(work) {
      const client = await pool.connect();
      try {
        return await work(connection(client));
      } finally {
        client.release();
      }
    },
    async transaction(work) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await work(connection(client));
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

/** Opens the durable workspace store at a SQLite file or PostgreSQL URL. */
export async function openStore(urlOrFile) {
  if (typeof urlOrFile !== "string" || urlOrFile.length === 0) {
    throw new TypeError("A database file or PostgreSQL URL is required.");
  }
  const store = /^(?:postgres|postgresql):\/\//.test(urlOrFile)
    ? await postgresConnection(urlOrFile)
    : sqliteConnection(urlOrFile);
  try {
    await migrate(store);
    return store;
  } catch (error) {
    await store.close();
    throw error;
  }
}
