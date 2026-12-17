# SourceSpec Repository Guide

Guidance for assistants working in this repository.

## Purpose

SourceSpec (`@sourcespec/cli`, `0.1.0`) is a standalone, public, local-first CLI that builds and queries a deterministic **Behavior ↔ Test ↔ Endpoint ↔ Function ↔ Table** graph for TypeScript/JavaScript repositories, alongside one optional thin agent skill (`skills/sourcespec/SKILL.md`).

Keep SourceSpec **methodology-agnostic and independent of SDD**: do not add SDD workflows, planning skills, or workflow coupling into `sourcespec init`, `sourcespec update`, or `skills/sourcespec/`.

## Read First

- [README.md](README.md) — overview, supported layers, commands, and local setup.
- [cli/README.md](cli/README.md) — CLI flags, cache/runtime-edge contract, installation, and tests.
- [CHANGELOG.md](CHANGELOG.md) — release history.
- [skills/README.md](skills/README.md) — optional thin agent skill packaging.

## Git & Working-Tree Safety

- This directory is its own Git repository, separate from any parent workspace. Confirm the branch, status, and diffs before modifying or reporting on files.
- **Do not commit, push, amend, rebase, branch, merge, tag, or release** unless the user explicitly asks in the current conversation.
- Never commit `.env*`, credentials, `node_modules/`, `cli/dist/`, `cli/assets/`, SQLite databases, or `.sourcespec/cache/` runtime state.
- Keep private workspace planning outside this public repository.

## Repository Shape

```text
cli/
  src/
    sourcespec.ts       # CLI entrypoint (list, inspect, impact, init, update)
    init.ts             # CLI-first init/update with opt-in --skill
    graph/              # TS/JS extractor, Prisma parser, official Gherkin parser, cache, query/impact
  features/             # Executable Cucumber BDD specifications for CLI behavior
  test/                 # Graph unit tests and BDD step definitions
  scripts/              # Local installer (install-local.mjs), asset copy, BDD runner
skills/
  sourcespec/           # Single optional thin agent skill (SKILL.md)
site/                   # Zero-build static GitHub Pages guide
CHANGELOG.md            # Version history
```

Retained historical/experimental material (`example-apps/`, `experiments/`, `schema/`) should be left untouched unless explicitly requested.

## Core Invariants

1. **Zero committed catalogs:** Generated graph data belongs exclusively in gitignored `.sourcespec/cache/graph.json`. Never reintroduce mandatory committed YAML function/test catalogs.
2. **Official Gherkin parsing:** Parse `.feature` files and match step definitions via `@cucumber/gherkin` and `@cucumber/cucumber-expressions` rather than ad-hoc regex parsing.
3. **Honest provenance and negative evidence:** Preserve explicit provenance tags (`[static]`, `[static-http]`, `[observed-runtime-http]`, `[gherkin-match]`) and never claim code is unused or untested merely because the graph has no mapped path.
4. **Standalone CLI & opt-in skill:** `sourcespec init` initializes `.sourcespec/` and the cache only; `--skill` is opt-in and installs only `sourcespec/SKILL.md`. Keep `skills/sourcespec/SKILL.md` synchronized with the CLI's real commands and flags.
5. **BDD-backed CLI changes:** Behavior changes to `list`, `inspect`, `impact`, `init`, or `update` should be reflected in `cli/features/*.feature` and verified with the full CLI suite.

## Validation

```bash
pnpm --dir cli typecheck
pnpm --dir cli test
```
