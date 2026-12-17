# SourceSpec

SourceSpec is a standalone, deterministic **Behavior ↔ Code graph CLI** for TypeScript and JavaScript applications. It builds an automatic, gitignored local index connecting executable Gherkin specs (`features/*.feature`), tests, HTTP endpoints, functions, and database tables/columns so humans and coding agents can trace structure and blast radius without maintaining committed YAML catalogs.

SourceSpec is **methodology-agnostic** and technically independent of [Story-Driven Development (SDD)](https://github.com/TaylorHuston/sdd-skills), OpenSpec, or any planning workflow. This repository is an active `0.1.0` tool and playground — see the [one-page guide](https://taylorhuston.me/sourcespec/) or [CHANGELOG.md](CHANGELOG.md) for current release details.

## What it does

- **Zero committed catalogs:** SourceSpec builds and auto-refreshes a local gitignored cache at `.sourcespec/cache/graph.json`. Nothing generated needs to be committed or reconciled by hand.
- **Forward & local inspection (`inspect`):** Trace from a Gherkin `Feature` / `Rule` / `Scenario` down to step definitions, endpoints, functions, and touched tables — or inspect local callers, callees, and schema touches around any symbol.
- **Reverse blast radius (`impact`):** Given a function, HTTP endpoint, table, or `Table.column`, surface candidate user-facing `Rule:` / `Scenario:` entries to recheck before editing. High-fan-out hub endpoints are summarized by default and expandable with `--all`.
- **Fast discovery (`list`):** Enumerate discovered `behaviors`, `endpoints`, `functions`, `tables`, or `tests`, with substring filtering via `--match`.
- **Honest provenance:** Every link reports how it was derived (`[static]`, `[static-http]`, `[observed-runtime-http]`, `[gherkin-match]`). **"No mapped path" never proves code is unused or untested** — dynamic dispatch, indirect clients, or unrun browser scenarios can still exercise it.

## CLI Commands

```bash
# Discover targets in a repository (all kinds, or one specific kind)
sourcespec list [behaviors|endpoints|functions|tables|tests] [--match <query>] [--all] [--json]

# Inspect structure (Behavior -> Code, or local neighbors of a symbol/endpoint/table)
sourcespec inspect <target> [--app <path>] [--scope <dir>] [--json] [--no-cache]

# Reverse blast radius (Code/Endpoint/Table.column -> candidate user-facing Rules)
sourcespec impact <target> [--app <path>] [--scope <dir>] [--all] [--json] [--no-cache]

# Initialize .sourcespec/ (README, .gitignore, initial cache) — optionally add the thin agent skill
sourcespec init [--app <path>] [--skill] [--skills-dir <dir>] [--force]

# Refresh an installed SourceSpec agent skill without touching unrelated skills
sourcespec update [--app <path>] [--skills-dir <dir>] [--force]
```

See [cli/README.md](cli/README.md) for full flag descriptions, exit codes, and cache/runtime-edge formats.

## What the graph extracts (`0.1.0`)

| Layer | How SourceSpec discovers it |
| --- | --- |
| **Behaviors** | Parses `.feature` files (`Feature`, `Rule`, `Scenario`, `Scenario Outline`, `Background`) with `@cucumber/gherkin` and matches step definitions with `@cucumber/cucumber-expressions`. |
| **Tests** | Statically inventories JS/TS test blocks (`describe`/`test`/`it`) and Cucumber step definitions (`Given`/`When`/`Then`). |
| **HTTP Endpoints** | Extracts Next.js App Router (`app/api/**/route.{ts,js}`) and Express-style `router.<method>` / `app.<method>` routes (including `router.use` mounts and HOF/barrel-wrapped handlers). |
| **Functions** | Walks TypeScript/JavaScript call graphs via the TypeScript compiler API. |
| **Tables & Columns** | Extracts Prisma models (`prisma/schema.prisma` or `schema.prisma`) and decorator-based models, plus static read/write field references. |
| **Browser BDD HTTP Bridge *(optional)*** | Reads `.sourcespec/cache/runtime-edges.json` emitted during Playwright/Cucumber runs to connect browser scenarios to observed server endpoints (`[observed-runtime-http]`). |

## Optional Browser BDD Runtime Bridge

When end-to-end browser tests (such as Playwright + Cucumber) drive an application over HTTP rather than importing server functions directly, record observed requests per scenario into `.sourcespec/cache/runtime-edges.json`:

```json
{
  "version": 1,
  "generatedAt": "2026-12-16T00:00:00.000Z",
  "scenarios": [
    {
      "feature": "features/books.feature",
      "scenario": "Add a book to a shelf",
      "requests": [
        { "method": "POST", "path": "/api/books", "status": 201 }
      ]
    }
  ]
}
```

When running a single targeted `.feature` file, **merge** updates by `feature` path rather than overwriting the file so `inspect` and `impact` retain runtime edges for other features.

## Optional Agent Skill

SourceSpec is CLI-first and works without any agent skill. If you want coding agents to know when and how to query it, install the single thin skill ([skills/sourcespec/SKILL.md](skills/sourcespec/SKILL.md)) explicitly:

```bash
sourcespec init --skill
```

Refresh it later with `sourcespec update`. See [skills/README.md](skills/README.md) for details.

## Local Installation & Development

Requires **Node.js 24+** and **pnpm**.

```bash
# Install CLI dependencies and run checks (typecheck + unit + Cucumber BDD suite)
pnpm --dir cli install --frozen-lockfile
pnpm --dir cli typecheck
pnpm --dir cli test

# Install the local executable to ~/.sourcespec/bin/sourcespec
node cli/scripts/install-local.mjs
```

The installer writes only into `~/.sourcespec/` and does not modify your shell configuration. Run `~/.sourcespec/bin/sourcespec` directly or add `~/.sourcespec/bin` to your `PATH`.

## Repository Layout

```text
cli/                    # @sourcespec/cli TypeScript source, BDD suite (cli/features/), and tests
skills/sourcespec/      # Single optional thin agent skill
site/                   # Zero-build static GitHub Pages guide (deployed via .github/workflows/pages.yml)
CHANGELOG.md            # Version history (0.1.0)
AGENTS.md               # Repository guide for coding assistants
```

The repository also retains earlier experimental artifacts (`example-apps/`, `experiments/`, and `schema/`) as historical reference while the CLI evolves.
