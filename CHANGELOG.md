# Changelog

Every change of chart++ that a user of the product would notice, by release, newest
first. The format follows [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/) and
the versions follow [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html).

`tools/release.py prepare` drafts each section from the commit messages on the release
branch, and the owner rewrites the draft for a reader before the merge. How a release is
made is in [the release guide](docs/operations/release.md).

## [Unreleased]

## [0.2.0] - 2026-12-29

### Added

- Open a team story to see other editors' pointers and edit the same XML draft.
  Follow a collaborator, preview changes and undo your own edits. Readers see the
  published revision until an editor saves the shared draft.
- Create boxes and text, change labels, and move, resize or rotate objects together
  on the canvas. Live previews show what another editor is doing.
- Choose from 60 new motion presets and browse more assets in Studio.

### Upgrade from 0.1.0

The team server now applies numbered migrations before serving requests. Version 1
adopts the existing SQLite or PostgreSQL schema. Version 2 adds draft storage.
Stop writers and verify a backup before starting one 0.2.0 instance. Check both
ledger rows and the original revisions before reopening traffic. For recovery,
restore the matching data and image. Offline files need no database upgrade.

Read the [upgrade and recovery plan](https://github.com/ortisun/chart-pp/blob/v0.2.0/docs/operations/run-a-team-server.md#upgrade-the-team-database)
and the [Kubernetes instructions](https://github.com/ortisun/chart-pp/blob/v0.2.0/docs/operations/kubernetes.md).
The attached Helm package requires a separately built team image.

## [0.1.0] - 2026-12-28

### Added

- Install chart++ on Kubernetes with a Helm chart, persistent storage and optional TLS Ingress.

- Build, validate and play interactive stories from LCL in XML or YAML. Share a
  self-contained offline presentation, a portable package or an exported diagram.
- Edit a story visually or in its source in Studio. Explore diagrams, timelines,
  formula steps and code in the same presentation.
- Use reusable components and asset sets, including the mathematics library for
  polynomial studies with high powers.
- Trace claims back to repository evidence. Review an agent's proposed edits through
  MCP before applying them.
- Work together in a team workspace with roles, comments and revision history.

### Changed

- The project is now **chart++**. Use `chart-pp` for the command and MCP server and
  `@chart-pp` for package imports. Existing XML namespaces and library names still work.

### Fixed

- Navigate the team workspace tabs with the keyboard and identify the active panel
  with a screen reader.
- Keep the browser compiler within the input buffer when splitting large byte ranges.
- Validate the changelog before updating the release version and reject empty notes.

[Unreleased]: https://github.com/ortisun/chart-pp/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/ortisun/chart-pp/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/ortisun/chart-pp/releases/tag/v0.1.0
