# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- Queries now protect the graph cache even before `init`. They preserve custom ignore files and skip cache writes when the cache might be tracked.
- `sourcespec update` now checks the installed skill for local edits before replacing it. Older copies that differ from the bundle require review and an explicit `--force`.

## [0.1.0] - 2026-12-16

### Added

- Standalone deterministic Behavior ↔ Code graph CLI (`@sourcespec/cli`) with five commands:
  - `sourcespec list [behaviors|endpoints|functions|tables|tests]` with `--match` / `-m`, `--all`, `--scope`, `--json`, and `--no-cache`.
  - `sourcespec inspect <target>` for forward and local structural lookup across behaviors, endpoints, functions, tables, and `Table.column` targets.
  - `sourcespec impact <target>` for reverse blast-radius lookup from code, endpoints, tables, or columns back to candidate user-facing `Rule:` / `Scenario:` entries, with automatic high-fan-out hub summarization and `--all` expansion.
  - `sourcespec init [--app <path>] [--skill] [--skills-dir <dir>] [--force]` for CLI-first repository setup (`.sourcespec/README.md`, `.sourcespec/.gitignore`, and initial gitignored graph cache), with opt-in installation of the single thin `sourcespec` agent skill via `--skill`.
  - `sourcespec update [--app <path>] [--skills-dir <dir>] [--force]` for refreshing an installed `sourcespec` skill without touching unrelated skills or user docs.
- Official `@cucumber/gherkin` and `@cucumber/cucumber-expressions` parser integration for `Feature:` / `Rule:` / `Scenario:` / `Scenario Outline:` / `Background:` extraction and step-definition matching.
- Local auto-refreshing gitignored graph cache at `.sourcespec/cache/graph.json` (zero committed YAML catalogs).
- Explicit provenance labeling on graph edges (`[static]`, `[static-http]`, `[observed-runtime-http]`, `[gherkin-match]`) and honest negative-evidence wording ("no mapped path" never implies unused or untested).
- Optional browser-BDD runtime HTTP bridge via `.sourcespec/cache/runtime-edges.json` supporting per-feature merging on targeted runs.
- Single optional thin agent skill at `skills/sourcespec/SKILL.md` with zero coupling to SDD or any workflow methodology.
- Executable Cucumber BDD test suite covering `list`, `inspect`, `impact`, `init`, and `update` (`cli/features/*.feature`) alongside graph inspection and static site tests (`pnpm --dir cli test`).
- Zero-build static GitHub Pages documentation site under `site/` with automated Pages deployment workflow (`.github/workflows/pages.yml`).
