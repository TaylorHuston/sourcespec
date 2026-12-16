---
name: sourcespec
managed-by: sourcespec
description: Query the deterministic SourceSpec Behavior ↔ Code graph (`list`, `inspect`, `impact`) and wire per-feature browser runtime-edge capture.
---

# SourceSpec CLI

Use the SourceSpec CLI to inspect mapped relationships between `.feature` behaviors, tests, REST endpoints, functions, and database tables/columns.

## Commands

- **Orient / find targets:** `sourcespec list [behaviors|endpoints|tables|functions|tests] [--match <substring>] [--json]`
- **Inspect structure (`Behavior -> Code` or local code neighbors):** `sourcespec inspect <target> [--json]`
- **Check blast radius (`Code/Endpoint/Table.column -> candidate Rules to recheck`):** `sourcespec impact <target> [--all] [--json]`

## Interpreting output honestly

- Edges carry explicit provenance (`[static]`, `[static-http]`, `[observed-runtime-http]`, `[gherkin-match]`).
- **"No mapped path" does not prove code is unused or untested** (dynamic dispatch or unrun browser scenarios may exist).
- High-fan-out hub endpoints are summarized in `impact`; pass `--all` to expand hub-only rules inline.

## Browser BDD runtime bridge (optional)

When Playwright/Cucumber drives the app over HTTP, record each scenario's observed requests into `.sourcespec/cache/runtime-edges.json` (`{ version: 1, generatedAt, scenarios: [{ feature, scenario, requests: [{ method, path, status }] }] }`).
When running a targeted `.feature` file, **merge** updates by `feature` path instead of overwriting entries for other features so `inspect` and `impact` stay complete.
