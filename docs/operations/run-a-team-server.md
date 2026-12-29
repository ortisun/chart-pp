---
title: "Run a team server"
type: guide
area: operations
date: 2026-12-29
summary: "Start a local team workspace, connect a trusted sign-in proxy, and back up the database."
---

# Run a team server

Use this service when several people need to discuss the same revision or follow a presenter.
It serves the team page and its API at one origin. An offline story still works by itself.

## Start on one computer

Use Node.js 24 or later and pnpm in the repository root. The repository carries the compiled
player and compiler. Generate a fresh credential for each person. Keep the database outside
the checkout on persistent storage.

```sh
pnpm install --frozen-lockfile
umask 077
mkdir -p "$HOME/.lonely-chart"
export LC_DB_FILE="$HOME/.lonely-chart/teams.sqlite"
export LC_TEAM_KEYS="$(node -e 'console.log(JSON.stringify({alice:crypto.randomUUID(),bob:crypto.randomUUID()}))')"
pnpm --filter @chart-pp/api start
```

Open <http://127.0.0.1:4781/>. For this local test, use a second terminal tab with the
same exported keys or pause before the last command and read Alice's key privately with
`node -p 'JSON.parse(process.env.LC_TEAM_KEYS).alice'`. Paste that value in the dialog.
Create a workspace and grant `bob` a role. Use a separate window for Bob. Never share
the whole map. Store production credentials in a secret manager. Restart with a replacement
map to rotate or remove a key. Each key must be unique and use 32 to 256 visible ASCII
characters. Without a map or proxy secret the service refuses to start.

## Navigate a story by keyboard

Tab to the selected view or detail tab. Use the left and right arrows to move between
tabs, Home to select the first or End to select the last. Press Tab again to leave the
tab list. In the source view, this lets you reach the editor without switching views.

## Put the service behind single sign-on

1.  Set `LC_ORIGIN` to the public HTTPS origin without a path. Keep the listener on
    loopback or restrict network access to the proxy. Set `LC_HOST` and `LC_PORT`
    only when changing the default listener. Keep the service at the root of the site.
2.  Set a separate random `LC_PROXY_SECRET` on the proxy and the service. Omit
    `LC_TEAM_KEYS` when all users must go through single sign-on.
3.  Authenticate every request in the proxy. Strip incoming `Authorization` and
    `X-Forwarded-User`. Supply `Authorization: Bearer <proxy secret>` and
    `X-Forwarded-User` with the stable, unique account identifier from the verified session.
    Preserve the browser's Origin header. Never put the proxy secret in a browser.
4.  Limit requests and concurrent connections at the proxy. Restrict log access and exclude
    headers, bodies and secrets. Check that an anonymous browser cannot reach the service
    and that an authenticated viewer cannot save a revision.

## Run in a container

Build from the repository root. The image includes the installed asset sets, WebAssembly
compiler and player. It runs as the Node user. Set the public origin to the actual HTTPS
origin of your proxy. Export its secret in the shell before starting the container.

```sh
docker build -f deploy/teams.Dockerfile -t chart-pp:teams .
docker run --rm --read-only -p 127.0.0.1:4781:4781 \
    -e LC_ORIGIN=https://team.example.com -e LC_PROXY_SECRET \
    -v lonely-chart-data:/data chart-pp:teams
```

The named volume persists after the container stops. To use PostgreSQL, pass
`-e LC_DATABASE_URL` from the environment instead of mounting the SQLite volume.

## Run shared editing

Keep everyone editing the same story on one service process for live pointers. The process
holds positions in memory. A restart clears positions and clients report them again.
Allow authenticated requests to the draft, live and canvas endpoints through the proxy.
The container builds the drawing module with the Studio controls, themes, runtime and
SVG renderer. A checkout builds it on the first request to `/drawing.js`. Install the
workspace dependencies from the repository root. The canvas uses existing roles and the
draft table added by [migration 2](#upgrade-the-team-database). No additional service is required.
The service bundles Yjs on the first editor request. Install the locked production
dependencies, including Yjs and Rolldown (both MIT), on the target platform.

## Back up and restore

SQLite defaults to `teams.sqlite` in the service directory. Stop writes and the service
before copying the database and any companion files together. For PostgreSQL set
`LC_DATABASE_URL` to a connection URL for a dedicated database with table creation
rights. It takes precedence over the file. Use encrypted transport for remote connections.
Back up with `pg_dump -Fc` and restore with `pg_restore` into a new database.

Include the `story_drafts` table in backups. It can contain unpublished source. To check
recovery, open a story with a known draft as an editor and verify the last synced edit.
A viewer should see only the last saved revision.

Protect backups as carefully as the originals. Start an isolated instance with the restored
data, open a known revision, read a comment and check a viewer's permissions before
switching traffic. The two stores have separate data. Changing the setting does not copy it.

## Upgrade the team database

For **0.1.0 to 0.2.0**, the team database starts without a ledger. Keep the 0.1.0
image and its backup together. Expect rows 1 and 2 in `chart_migrations` after
the first 0.2.0 startup. Standalone offline presentations need no migration.

The operator owns the maintenance window and the decision to reopen traffic. The
service upgrades its own database before listening. The wiki has a separate database,
migration history and release. Neither upgrade replaces the other. Keep the same
storage engine during this change.

| Version | Change | What happens to existing data |
|---|---|---|
| 1 | Record the original team tables and indexes | Create missing objects and adopt existing tables in place |
| 2 | Add `story_drafts` keyed by story | Keep existing checkpoints. Published revisions stay unchanged. A story needs no draft until an editor opens it |

An empty database runs both versions. A pre-release database without a ledger also
runs both, using `IF NOT EXISTS`. Verify the database identity and known data first.
An empty volume at the wrong path can look like a successful install.

### Before the window

1.  Record the current and target image digests, configuration, database identity,
    storage location and expected versions. Agree on the longest outage and reserve
    time for a tested restore. Record who can stop the rollout.
2.  Restore a recent backup into an isolated database. Block external traffic and
    outbound integrations. Start one target instance there with schema privileges.
    Check versions and data as below, then restart. Record elapsed upgrade and
    restore times. Postpone if either exceeds its budget or any check fails.
3.  Ask editors to finish syncing. Block new requests, drain and stop every writer.
    Keep a copy of the previous image, secrets and storage. Record the counts below
    and one known story revision, comment and membership. Take a fresh protected
    [backup](#back-up-and-restore). Verify the restore before changing production.

For PostgreSQL use a distinct, empty restore database. Use service profiles that
supply credentials outside the command line. Set the two profile names explicitly.

```sh
set -eu
umask 077
PGSERVICE=chart_source pg_dump -Fc -f "$BACKUP/teams.dump"
PGSERVICE=chart_restore pg_restore --exit-on-error --single-transaction -d teams_restore "$BACKUP/teams.dump"
```

For SQLite, stop the service, preserve the volume and its companion files and make
a consistent copy. Use a new private directory for each backup.

```sh
set -eu
test -s "$LC_DB_FILE"
test ! -e "$BACKUP/teams.sqlite"
sqlite3 "$LC_DB_FILE" ".backup '$BACKUP/teams.sqlite'"
test -s "$BACKUP/teams.sqlite"
sqlite3 "$BACKUP/teams.sqlite" 'PRAGMA integrity_check'
```

Expect `ok`. Restore to a fresh path, keeping the original backup untouched.

### Apply and verify

Start one target server behind the traffic gate. SQLite uses an immediate write
transaction. PostgreSQL takes a transaction advisory lock. Pending versions and
their ledger entries commit together. No operator SQL is needed to apply a version.
For a container or [Helm](kubernetes.md#upgrade-or-remove) keep the original volume
or database address. Only the service image changes.

Run these queries against the intended database. Before the first upgrade, omit
queries for tables that do not exist yet. With no other writes, the original counts
must match and an existing draft count must be unchanged.

```sql
SELECT COUNT(*) FROM workspaces;
SELECT COUNT(*) FROM workspace_members;
SELECT COUNT(*) FROM story_revisions;
SELECT COUNT(*) FROM comments;
SELECT COUNT(*) FROM story_drafts;
SELECT version, checksum, applied_at FROM chart_migrations ORDER BY version;
```

Expect exactly 1 and 2, with unchanged checksums and timestamps after a restart.
Open the recorded revision and comment, check the viewer's permissions, and open
an existing draft as an editor. Test simultaneous edits and a restart on a
disposable story in the rehearsal. Reopen traffic only if all checks pass.
Watch startup failures, HTTP errors, draft saves and database locks after reopening.

### Stop or recover

- If a statement fails, the transaction rolls back. A gap, changed checksum or
  newer version stops startup. Keep traffic closed. Check the image, database
  address, privileges and logs. Correct the cause and retry with one instance.
  Never delete ledger rows or edit a published migration to force a start.
- If verification fails after commit, stop the new service. Before writes resume,
  restore the last verified backup into a separate location, point the previous
  image there, repeat the checks for its version and only then reopen. A Helm
  rollback alone does not restore data.
- If users have written since reopening, stop writes and preserve the new database
  first. Prefer a corrective migration. Reconcile new revisions and drafts on a
  copy before restoring. Obtain the owner's decision on any unrecoverable edits.

### Prepare the next release

Append one numbered group in `apps/api/store.mjs`. Preserve the SQL of every
released group. First add compatible structures, then backfill in resumable batches
and verify counts. Remove obsolete fields only in a later release after the old
image is retired. Publish the supported starting versions, target, lock time,
required privileges, verification queries and recovery limits with each release.
Run `node --test apps/api/test/migrations.test.mjs` with SQLite and again with
`LC_TEST_DATABASE_URL` set to a disposable PostgreSQL database with schema creation
rights. The tests cover legacy installs, restarts, interrupted upgrades and
incompatible histories.

## Diagnose a refusal

A 401 calls for a new key or a verified proxy session. Check membership on 404.
For 409, keep the local edits and reopen the current revision before resubmitting.
A story must be a standalone XML document up to 1 MiB. The server resolves only installed
asset sets. OSI Model, Essence of Derivatives and Market Structure and Trading
each fit this boundary. For Kubernetes Internals, open the full bundle in the studio
so that its Mermaid files are available. Reduce the document on 422 and retry later
on 503. See the
[team API](../reference/team-workspaces.md) for roles, operations and limits.

## History

| Date | What changed |
|---|---|
| 2026-12-29 | Describe shared editing, numbered database upgrades, verification and recovery. |
| 2026-12-28 | Cover pointer lifetime, service dependencies and recovery of drafts. |
| 2026-12-27 | Describe local operation, single sign-on, backup and recovery. |
