# SourceSpec CLI (`@sourcespec/cli`)

Deterministic Behavior ↔ Test ↔ Endpoint ↔ Function ↔ Table graph CLI for TypeScript and JavaScript repositories.

## Usage

From a checkout (after `pnpm --dir cli build`), run `node cli/dist/sourcespec.js ...`, or install locally and run `~/.sourcespec/bin/sourcespec ...`:

```bash
sourcespec list [behaviors|endpoints|functions|tables|tests] [--app <path>] [--scope <dir>] [--match <query>] [--all] [--json] [--no-cache]
sourcespec inspect <target> [--app <path>] [--scope <dir>] [--json] [--no-cache]
sourcespec impact <target> [--app <path>] [--scope <dir>] [--all] [--json] [--no-cache]
sourcespec init [--app <path>] [--skill] [--skills-dir <dir>] [--force]
sourcespec update [--app <path>] [--skills-dir <dir>] [--force]
```

### Commands

- **`list [kind]`** — Lists discovered items across all five graph layers, or narrows to one kind (`behaviors`, `endpoints`, `functions`, `tables`, `tests`). Use `--match <query>` (`-m`) for case-insensitive substring filtering and `--all` to bypass compact truncation.
- **`inspect <target>`** — Looks up a behavior (`Feature` / `Rule` / `Scenario`), HTTP endpoint (`METHOD /path`), function, table, or `Table.column`. Shows forward `Behavior → Code` paths or local structural neighbors with explicit provenance tags (`[static]`, `[static-http]`, `[observed-runtime-http]`, `[gherkin-match]`). Exits `1` when no target matches.
- **`impact <target>`** — Reverse blast-radius query from a function, endpoint, table, or `Table.column` back to candidate user-facing `Rule:` / `Scenario:` entries to recheck. Summarizes high-fan-out hub endpoints by default; pass `--all` to expand hub-only rules inline. Exits `1` when no target matches.
- **`init`** — Initializes `.sourcespec/README.md`, `.sourcespec/.gitignore` (ignoring `cache/`), and builds the initial graph cache at `.sourcespec/cache/graph.json`. Does **not** install agent skills unless `--skill` is passed (default target `.agents/skills/sourcespec/SKILL.md`, overridable via `--skills-dir <dir>`). Keeps existing project notes and ignore rules unless you pass `--force`. Review both files before forcing an install.
- **`update`** — Refreshes an already-installed `sourcespec` skill in `--skills-dir` (default `.agents/skills`) without modifying `.sourcespec/README.md` or unrelated skills. Refuses edited or unverifiable copies unless you pass `--force`. See [skill updates](../skills/README.md#updating-an-installation).

### Common Flags

| Flag | Applies to | Behavior |
| --- | --- | --- |
| `--app <path>` | All commands | Target repository directory (defaults to current working directory). |
| `--scope <dir>` | `list`, `inspect`, `impact` | Restrict graph extraction to a subdirectory (e.g., `server`). |
| `--match <query>`, `-m` | `list` | Case-insensitive substring filter across listed targets. |
| `--all` | `list`, `impact` | Expand truncated list output or hub-only rules in `impact`. |
| `--json` | `list`, `inspect`, `impact` | Emit structured JSON output to stdout (includes `cacheHit`). |
| `--no-cache` | `list`, `inspect`, `impact` | Build in memory for this query. Skip graph cache reads and writes. Runtime observations still apply. |
| `--skill` | `init` | Opt in to installing the thin `sourcespec` agent skill. |
| `--skills-dir <dir>` | `init`, `update` | Override skill installation directory (default `.agents/skills`). |
| `--force` | `init`, `update` | Overwrite locally modified SourceSpec-managed files. |

## Cache & Runtime Bridge

You can query a project before running `init`. A normal first query creates `.sourcespec/.gitignore` with `cache/` if missing. SourceSpec preserves custom rules and skips graph writes with a warning when it cannot confirm that the cache directory is ignored. Keep a plain `cache/` rule at the end of this file. Use `--no-cache` for a one-off query without creating these files.

- **Graph cache:** Stored at `<app>/.sourcespec/cache/graph.json` and invalidated automatically when source files, `.feature` files, Prisma schemas, or `.sourcespec/cache/runtime-edges.json` change. Keep `.sourcespec/cache/` gitignored.
- **Runtime HTTP edges (optional):** Browser BDD suites can write observed per-scenario HTTP requests to `<app>/.sourcespec/cache/runtime-edges.json`:

```json
{
  "version": 1,
  "generatedAt": "2026-12-16T00:00:00.000Z",
  "scenarios": [
    {
      "feature": "features/example.feature",
      "scenario": "Scenario title",
      "requests": [
        { "method": "GET", "path": "/api/items", "status": 200 }
      ]
    }
  ]
}
```

Merge updates by `feature` path on targeted runs so previously captured features remain available to `inspect` and `impact`.

## Reading the evidence

Use these labels to decide what to check next.

- `[static]` marks a relationship found in source code.
- `[static-http]` matches an HTTP call in code to an endpoint.
- `[observed-runtime-http]` matches a request recorded during a scenario to an endpoint.
- `[gherkin-match]` matches a Gherkin step to a step definition.
- Seeing **"No mapped path"** or zero matching rules does **not** prove code is unused, untested, or safe to delete — dynamic dispatch, reflection, external callers, or unrun browser scenarios may exist outside the graph.

## Local Installation

From the SourceSpec checkout, use **Node.js 24+**, **npm** and **pnpm**.

```bash
pnpm --dir cli install --frozen-lockfile
node cli/scripts/install-local.mjs
```

`install-local.mjs` builds `@sourcespec/cli`, packs it into a temporary staging directory, and installs it under `~/.sourcespec/` with the executable linked at `~/.sourcespec/bin/sourcespec`. It refuses to overwrite unrecognized directories or executables and does not modify your shell config.

## Development & Verification

```bash
cd cli
pnpm typecheck   # TypeScript type-checking (tsc --noEmit)
pnpm build       # Compile TypeScript + bundle skill assets
pnpm test        # Build + unit graph tests + Cucumber BDD suite
pnpm bdd         # Run only the Cucumber BDD scenarios (after pnpm build)
```

Executable CLI behaviors live in `cli/features/`:

- [graph-list-and-inspect.feature](features/graph-list-and-inspect.feature)
- [graph-impact.feature](features/graph-impact.feature)
- [init-and-update.feature](features/init-and-update.feature)
