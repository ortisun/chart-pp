---
title: "Release a version"
type: guide
area: operations
date: 2026-12-11
summary: "How the owner releases a version of chart++: the version computed from the commits, the release branch, the changelog, the merge into main, the tag and the GitHub release."
---

# Release a version

A release turns what is on `develop` into a version on `main`, with a tag, a section of
`CHANGELOG.md` and a release on GitHub. This guide gives the steps for a release and for a
hotfix, the rules that compute the version, and what the tools and continuous integration
check at each step. The owner makes every release. An agent may run the commands that only
read, such as `next` and `notes`, and never creates the branch, the merge or the tag
([the roadmap](../project/roadmap.md#how-the-work-is-done)).

## Release artifacts

The [0.2.0 release](https://github.com/ortisun/chart-pp/releases/tag/v0.2.0) provides the source archive and the [Kubernetes chart](kubernetes.md). For each release, set the application and chart versions in `deploy/helm/chart-pp/Chart.yaml`, refresh workspace package versions and follow step 4 below. Package the chart with `helm package deploy/helm/chart-pp` from the tagged tree and attach the archive and its SHA-256 checksum to the GitHub release. Build the container in the destination registry's environment.

## How the version is computed

The version follows Semantic Versioning 2.0.0, by the rules of
[the development guide](../contributing/development.md#the-versions). `tools/release.py`
reads the commit messages since the last tag `v<version>` and takes the largest change they
announce.

| The commits since the last tag include | The version rises | Example |
|---|---|---|
| A breaking change (`!` and `BREAKING CHANGE:`), while the major number is 0 | Minor | 0.3.2 to 0.4.0 |
| A breaking change, from version 1.0.0 on | Major | 1.4.2 to 2.0.0 |
| A `feat` | Minor | 1.4.2 to 1.5.0 |
| A `fix`, a `perf` or a `revert` | Patch | 1.4.2 to 1.4.3 |
| Only `docs`, `refactor`, `test`, `build`, `ci` or `chore` | Nothing: no release | |

The owner may release a higher version than the one computed, such as 1.0.0 to promise
compatibility. The tool refuses a lower one, because a lower one would hide a break or a
new capability from the people who read the number.

## The changelog

`CHANGELOG.md` at the root follows Keep a Changelog 1.1.0: one section a release, newest
first, with the groups Added, Changed, Deprecated, Removed, Fixed and Security. It is written
for a person who uses the product, not for a person who reads the commits. The tool drafts
the section from the commits, and the owner rewrites the draft on the release branch:
merges a series of commits into one line, says what a user can do now, and deletes what a
user would not notice.

| Commit | Group of the draft |
|---|---|
| `feat` | Added |
| `fix` | Fixed |
| `perf`, `revert` | Changed |
| Any breaking change | Changed, with **Breaking.** and the text of its footer |
| `docs`, `refactor`, `test`, `build`, `ci`, `chore` | Not listed |

Text written by hand under `## [Unreleased]` before the release replaces the draft.

## Release a version

1.  See what would be released, on `develop`.

    ```bash
    git switch develop
    git pull
    uv run python tools/release.py next
    uv run python tools/release.py notes
    ```

    For the first release, read the version after `next`. If it reports no changes,
    wait until there is a user-visible change.

2.  Create the release branch with that version.

    ```bash
    git switch -c release/<version>
    ```

3.  Write the version into `Cargo.toml` and draft the section of `CHANGELOG.md`.

    ```bash
    uv run python tools/release.py prepare <version>
    ```

    ```text
    Cargo.toml: version 0.0.0 -> 0.1.0
    CHANGELOG.md: section 0.1.0 - 2027-03-01, drafted from 42 commits since the start
    Next: edit the section for a reader, run `make check`, and commit it as `build: release <version>`.
    ```

4.  Rewrite the section for a reader and update the package and Helm versions.
    Refresh `Cargo.lock` before rebuilding the embedded compiler. Studio reads the
    lockfile when it computes the source fingerprint, before it starts Cargo.

    ```bash
    pnpm install --frozen-lockfile
    cargo check --workspace
    pnpm studio
    make check
    git commit -am "build: release <version>"
    ```

5.  Push the branch and open a pull request into `main`. Continuous integration runs every
    check, and the job `release` runs `tools/release.py check <version>`, which fails when
    `Cargo.toml` or `CHANGELOG.md` does not carry the version. Only corrections are committed
    on the branch from now on.

6.  Merge the pull request into `main` with a merge commit, then tag the merge and push the
    tag.

    ```bash
    git switch main
    git pull
    git tag -a v<version> -m "chart++ <version>"
    git push origin v<version>
    ```

    The workflow `release` (`.github/workflows/release.yml`) checks that the tag is on `main`
    and matches the files, and publishes a GitHub release whose notes are the section of the
    changelog.

7.  Bring the tagged merge back into `develop`. The next version calculation finds
    tags reachable from the current commit. The original release branch ends before
    the tag, so advance it to the tagged merge before merging it back.

    ```bash
    git switch release/<version>
    git merge --ff-only v<version>
    git switch develop
    git merge --no-ff release/<version>
    git push origin develop
    git branch -d release/<version>
    uv run python tools/release.py next
    ```

## Repair a released version

A hotfix corrects a released version that cannot wait for the next release.

1.  Create `hotfix/<version>` from `main`, with the patch number raised.

    ```bash
    git switch main
    git pull
    git switch -c hotfix/<version>
    ```

2.  Commit the correction as a `fix`, with its test.
3.  Run `uv run python tools/release.py prepare <version>`, rewrite the section, run
    `make check` and commit as in step 4 above.
4.  Merge into `main`, tag and push the tag as in step 6, then merge into `develop` as in
    step 7.

## What each check refuses

| When | Check | It refuses |
|---|---|---|
| `prepare` | `tools/release.py` | A version lower than the commits require, a branch that is not `release/<version>` or `hotfix/<version>`, a changelog without `## [Unreleased]` or that already has the version. Both inputs are validated before either file changes |
| A pull request into `main` | Job `gitflow` of `ci.yml` | A branch that is not `release/*` or `hotfix/*` |
| A pull request into `main` | Job `release` of `ci.yml` | `Cargo.toml` or `CHANGELOG.md` without the version, empty release notes, a version not above the last tag |
| A pushed tag | Workflow `release.yml` | A tag that is not on `main`, or that does not match the files |

## Limits

*   The workflow publishes release notes and the source archive. Build the command line
    from the tag on the target platform.
*   The tool computes the version of the product only. The version of the language and of a
    content library is set by hand in its own file, by the rules of
    [the development guide](../contributing/development.md#the-versions).

## History

| Date | What changed |
|---|---|
| 2026-12-29 | Describe the 0.2.0 artifacts and refresh the lockfile before building Studio. |
| 2026-12-28 | Validate the changelog before writing and return the tagged commit to develop. |
| 2026-12-11 | First written, with `tools/release.py`, `CHANGELOG.md`, the job `release` and the workflow `release.yml`. |
