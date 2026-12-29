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
existing draft table. No database migration or additional service is required.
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
| 2026-12-29 | Describe how the server supplies the shared canvas. |
| 2026-12-28 | Cover pointer lifetime, service dependencies and recovery of drafts. |
| 2026-12-27 | Describe local operation, single sign-on, backup and recovery. |
