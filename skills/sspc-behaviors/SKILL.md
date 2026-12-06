---
name: sspc-behaviors
description: Establish and maintain a repository's current-state executable behavioral baseline in Gherkin features/*.feature, bootstrapping the stack's BDD runner when absent and reconciling approved Changes back into Concern 1 and Concern 2.
---

# Current-state behavioral baseline

Maintain executable current-state behavior in Gherkin (`features/*.feature`) and keep it reconciled with the application and its catalogs. Use this skill when establishing a repo's behavioral baseline for the first time, implementing an approved Change, or verifying that documented behavior matches the running app.

## Boundaries

- `features/*.feature` owns **current accepted behavior**, not planned or unimplemented Changes. Draft proposed deltas with `sspc-change` first; apply them here only when implementing or reconciling accepted behavior.
- If a repository declares YAML Requirements (`.sourcespec/requirements/*.yaml`) or another behavioral owner instead of Gherkin, follow that declared convention rather than creating a parallel baseline.
- Do not commit, push, or activate external services without explicit authorization.

## Bootstrap an executable BDD runner (first-time setup)

If the repository does not yet have an executable Gherkin runner when implementing its first behavioral Change:

1. Check the repository's language, runtime, package manager, and existing test/dev setup (`AGENTS.md`, `.sourcespec/README.md`, `package.json`, etc.).
2. Install and wire the idiomatic Gherkin runner for that stack (for example, `@cucumber/cucumber` for Node/TypeScript, `behave` for Python, `godog` for Go), adding a single clear command to run the suite (such as `npm run bdd`).
3. Keep step definitions and test-harness support (HTTP client, browser driver, disposable test database/fixtures) cleanly separated from `.feature` files (for example, `features/step_definitions/` and `features/support/`).
4. Prefer driving the real application boundary (HTTP API, CLI, or UI) against disposable test state rather than mocking core domain logic.

## Authoring and updating `.feature` files

- Write Features, User Story narratives, Rules, and Given/When/Then Scenarios strictly in **domain language**.
- Keep `.feature` prose free of code symbols, file paths, HTTP implementation details, and SQL; step definitions own the executable translation.
- Group scenarios coherently by domain capability, preserving existing stable filenames, scenario names, and tags where behavior is unchanged.
- When implementing an approved Change, reconcile every **add / modify / remove / preserve** delta into the affected `.feature` files and step definitions:
  - Add scenarios for newly introduced behavior and important failure/permission paths.
  - Update modified scenarios to reflect the new accepted outcome.
  - Remove scenarios only for deliberately retired behavior.
  - Keep preserved scenarios passing untouched.

## Verify and reconcile

1. Run the repository's BDD suite and confirm all relevant scenarios pass (and report any skipped or unrun checks honestly).
2. Run the repository's existing unit/integration tests and typecheck/lint checks.
3. Refresh and check the applicable Concern 2 catalogs (`sspc-functions`, `sspc-tests`, and `sspc-data-models` where SQLite is used) so code, tests, and schema inventories stay aligned with the behavioral baseline.
4. Note that passing scenarios prove only the exercised examples, not exhaustive coverage; static JS/TS test catalogs do not inventory Gherkin scenarios.
