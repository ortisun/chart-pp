---
title: "Upgrade a restored team database"
type: record
area: verification
date: 2026-12-29
---

# Upgrade a restored team database

## Procedure and result

Create an SQLite file and a PostgreSQL 17 database with the team store of
commit `b5a22f41`. Insert one workspace, one story and one revision. Stop the
writers. Follow the [database upgrade plan](../operations/run-a-team-server.md#upgrade-the-team-database)
with an SQLite backup and a PostgreSQL custom dump. Use fresh destinations for
the restores. Open each restored database twice with the new store.

The SQLite integrity check returned `ok`. Both databases retained the previous
revision title. Each ledger held versions 1 and 2. The second start preserved
both checksums and both application times.

## Failure and retry

Run `node --test apps/api/test/migrations.test.mjs` with `LC_TEST_DATABASE_URL`
set to a disposable PostgreSQL database. All four cases passed. A draft table
missing its checkpoint column rolled back the ledger and earlier table creation
on both engines. Correcting the test column allowed startup and kept the draft.
Two simultaneous PostgreSQL starts shared the same history. A gap, a changed
checksum or an unexpected version stopped startup.

The rehearsal used small synthetic databases on one computer. Repeat it on a
protected copy of the installation to measure the maintenance and restore windows.
