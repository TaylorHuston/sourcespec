---
name: sspc-behaviors
description: Establish and maintain a repository's current-state executable behavioral baseline in Gherkin features/*.feature, bootstrapping the stack's BDD runner when absent and reconciling approved Changes back into Concern 1.
---

# Current-state behavioral baseline

Maintain executable current-state behavior in Gherkin (`features/*.feature`) and keep it reconciled with the running application. Use this skill when establishing a repo's behavioral baseline for the first time, implementing an approved Change, or verifying that documented behavior matches the app.

## Boundaries

- `features/*.feature` owns **current accepted behavior**, not planned or unimplemented Changes. Draft proposed deltas with `sspc-change-proposal` first; apply them here only when implementing or reconciling accepted behavior.
- If a repository declares YAML Requirements (`.sourcespec/requirements/*.yaml`) or another behavioral owner instead of Gherkin, follow that declared convention rather than creating a parallel baseline.
- **Anti-test-weakening guardrail:** If an existing scenario fails during implementation and the approved Change did **not** explicitly authorize retiring or narrowing that user-facing transition/guarantee, **stop and surface the conflict to the human** rather than rewriting or weakening the existing `.feature` scenario to keep the suite green.
- Do not commit, push, or activate external services without explicit authorization.

## Bootstrap an executable BDD runner (first-time setup)

If the repository does not yet have an executable Gherkin runner when implementing its first behavioral Change:

1. Check the repository's language, runtime, package manager, and existing test/dev setup (`AGENTS.md`, `.sourcespec/README.md`, `package.json`, etc.).
2. Install and wire the idiomatic Gherkin runner for that stack (for example, `@cucumber/cucumber` for Node/TypeScript, `behave` for Python, `godog` for Go), adding a single clear command to run the suite (such as `npm run bdd`).
3. Keep step definitions and test-harness support (HTTP client, browser driver, disposable test database/fixtures) cleanly separated from `.feature` files (for example, `features/step_definitions/` and `features/support/`). Keep each `.feature` file self-contained (independent of execution order or leftover state from other `.feature` files) and allow passing a specific `.feature` path to the BDD command for fast targeted runs.
4. Prefer driving the real application boundary (HTTP API, CLI, or UI) against disposable test state rather than mocking core domain logic.
5. **Runtime HTTP bridge for browser BDD (recommended):** When scenarios drive the app through a real browser (e.g., Playwright), attach a lightweight `page.on("request", ...)` recorder in Cucumber's `Before`/`After`/`AfterAll` hooks that records observed same-origin API requests per scenario into `.sourcespec/cache/runtime-edges.json` (`{ version: 1, scenarios: [{ feature, scenario, requests: [{ method, path }] }] }`). Merge updates by feature rather than overwriting unrelated features so targeted `.feature` runs don't drop previously captured edges. That lets `sourcespec inspect` deterministically trace browser scenarios into server endpoints, functions, and tables with zero manual mappings.

## Authoring and updating `.feature` files

- Write Features, User Story narratives, Rules, and Given/When/Then Scenarios strictly in **domain language**.
- Keep `.feature` prose free of code symbols, file paths, HTTP implementation details, and SQL; step definitions own the executable translation.
- **Keep specs readable as a normative contract:**
  - Use Gherkin's free-text description under `Rule:` to state explicit normative bounds and invariants (for example, valid rating increments, integer minimums, or role restrictions).
  - Avoid burying concrete test fixtures or invalid inputs behind opaque step wording (*"has varied statuses"*, *"invalid inputs are rejected"*); prefer explicit values or `Examples:` tables, and keep scenarios focused instead of chaining many unrelated checks into one mega-scenario.
- Group scenarios coherently by domain capability, preserving existing stable filenames, scenario names, and tags where behavior is unchanged.
- When implementing an approved Change, reconcile every **add / modify / remove / preserve** delta into the affected `.feature` files and step definitions:
  - Add scenarios for newly introduced behavior and important failure/permission paths.
  - Update modified scenarios only where the approved Change explicitly changed the accepted outcome.
  - Remove scenarios only for deliberately retired behavior.
  - Keep preserved scenarios passing untouched.

## Verify

1. During active iteration, run the new and directly affected `.feature` files for fast feedback; run the full BDD suite before handoff when practical, or rely on `sspc-change-close` / CI to run the full regression sweep before merging. Report explicitly which scope ran and any skipped or unrun checks.
2. Run the repository's existing unit/integration tests and typecheck/lint checks.
3. No committed YAML catalog refresh is required; `sourcespec inspect` automatically updates `.sourcespec/cache/graph.json` (and reads `.sourcespec/cache/runtime-edges.json` when captured).
4. Note honestly what passing scenarios prove (the exercised examples, not exhaustive proof of all paths).
