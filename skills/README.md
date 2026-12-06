# SourceSpec skills

`sspc-functions-catalog`, `sspc-tests-catalog`, and `sspc-data-model-catalog` are agent-facing wrappers around the [SourceSpec CLI](../cli/README.md). They carry instructions and review boundaries, not their own dependencies, generators, tests, or schema copies. Humans can run the same CLI commands without the skills.

## Idea-level planning

- [`sspc-idea-brief`](sspc-idea-brief/SKILL.md) owns lightweight elevator-pitch assistance and its [template](sspc-idea-brief/assets/idea-brief-template.md), saved as `<Idea>/idea-brief.md`. It is useful before an app or PRD exists.
- [`sspc-prd`](sspc-prd/SKILL.md) owns a later living product definition at `<Idea>/prd.md`, using its [template](sspc-prd/assets/prd-template.md). Synthesize current direction and link supporting thinking; do not duplicate detailed research, implemented behavior or initiative plans.
- [`sspc-explore`](sspc-explore/SKILL.md) owns discussion and bounded Idea-specific notes: [explorations](sspc-explore/assets/exploration-template.md) under `<Idea>/explorations/`, and [evidence/analysis notes](sspc-explore/assets/research-note-template.md) under `<Idea>/research/`. Start with one research directory and descriptive filenames; do not create topic subdirectories or empty scaffolds upfront. Existing records keep their locations.

All three distinguish discussion/review from authorized writes, support composed callers and stop before downstream artifact changes. Broader reusable reports remain with the existing vault research-report capability and are linked, not copied or rerouted to Idea research/. No new research pipeline, SDD setup, Idea registration or CLI commands are required. Install full skill directories including assets and keep workspace copies synchronized; an Idea creation scaffold may keep an exact copy of the source-owned Brief template.

## Current-state behavioral baseline

- [`sspc-behaviors`](sspc-behaviors/SKILL.md) guides establishing and maintaining executable current-state Gherkin specifications under `features/*.feature`, bootstrapping the stack's idiomatic BDD runner (such as `@cucumber/cucumber` for Node/TS) when absent, and reconciling approved Changes back into Concern 1 and Concern 2 catalogs. It keeps `.feature` files domain-focused and free of code symbols, file paths, and SQL.

## Change-planning pilot

[`sspc-change`](sspc-change/SKILL.md) turns a plain-language outcome into one behavioral Change proposal in the app's declared Change home, with a verified private Idea's `proposals/sspc/` as the fallback. Inactive SDD stores are not used. It consults Pillar 1 records, preferably `.feature` Features/User Stories, Rules and Scenarios, and proposes **add / modify / remove / preserve** deltas. The [template](sspc-change/assets/change-template.md) tracks lightweight lifecycle `status` (`draft`, `approved`, `completed`, `abandoned`) in frontmatter and records why, outcome, baseline, constraints/non-goals, open questions/assumptions and review. Legacy/missing baselines are explicit evidence or gaps, not an automatic migration.

[`sspc-close-change`](sspc-close-change/SKILL.md) concludes one completed (or explicitly abandoned) behavioral Change: it verifies Concern 1 (`.feature`/BDD) and Concern 2 (catalogs/ADRs) reconciliation, updates `status` and appends a concise closeout record in `change.md`, and moves the Change directory into the sibling `archive/` folder so active Changes remain distinct from history.

This pilot leaves current specs, tests, code and catalogs untouched. It does not prescribe implementation or require catalog checks/test runs. Approval accepts the behavioral proposal, not execution authorization. There is no dedicated Change CLI command or validator; `workflow: sspc-change` is a pilot marker, not an SDD schema or lifecycle.

Install the skill directory **with its `assets/` directory** when copying it into an agent's skills directory, or run `~/.sourcespec/bin/sourcespec init` inside the target repository to install all bundled SourceSpec skills into `.agents/skills/` (configurable via `--skills-dir`), and `~/.sourcespec/bin/sourcespec update` later to refresh them. Keep workspace copies synchronized with this source. Do not copy populated private Change notes into this public repository.

## Implementation Brief and ADR support

- [`sspc-implementation-brief`](sspc-implementation-brief/SKILL.md) uses a selected behavioral Change and available implementation evidence to prepare a technical goal: likely touchpoints, blast radius, constraints/ADRs, verification/reconciliation outcomes and unknowns. Its [template](sspc-implementation-brief/assets/implementation-brief-template.md) defaults to `implementation-brief.md` beside the canonical Change, subject to the app's convention and privacy boundaries. It stops at handoff; it does not prescribe phases, checkboxes, test order, agent arrangements or execution.
- [`sspc-adr`](sspc-adr/SKILL.md) assesses, drafts or captures consequential technical choices independently of SDD. Its [canonical ADR template](sspc-adr/assets/adr-template.md) records rationale, alternatives, consequences, validation and reconsideration, including supersession links. Default output is repository-owned `docs/adrs/<date-slug>.md`, subject to local conventions and privacy. No ADR is required for routine choices; accepted decisions require explicit human agreement.

Both skills can be used directly or by a caller, return missing decisions to that caller, and stop before modifying caller-owned artifacts or implementing. Install each full directory including `assets/`, and keep workspace copies synchronized. ADR rationale may be durable Pillar 2 context; brief preparation supports Pillar 4 but does not own its execution workflow. No dedicated brief/ADR CLI or SDD activation is required. Existing ADRs, proposals and disabled SDD skills are not migrated.

## Shared tooling

Schema templates live in [`../schema/`](../schema/); the installer places them alongside the CLI at `~/.sourcespec/schema/`, and all apps validate against those shared installed schemas. Edit and test CLI behavior in [`../cli/`](../cli/); update the installed workspace skill instructions when their command or review workflow changes. Catalog IDs and links require review even when a generated inventory passes its checks. The SQLite data-model skill requires an explicitly initialized disposable schema database; it never reads user rows or treats the generated catalog as authoritative DDL. One-off reconciliation scripts belong outside the skills and CLI.
