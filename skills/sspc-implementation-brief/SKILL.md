---
name: sspc-implementation-brief
description: Prepare or revise a non-prescriptive technical brief for a behavioral Change using available implementation evidence. Identify likely touchpoints, blast radius, constraints and completion evidence; do not execute the change.
---

# SSPC Implementation Brief

Turn a behavioral Change into a technical goal and evidence-backed starting assessment. This supports Pillar 4 (execution); it is not an implementation workflow, detailed task plan or authorization to act.

## Inputs and ownership

Accept a selected Change, its approval state, explicit app/repository scope, relevant behavioral records and available Pillar 2 evidence. Resolve ownership from supplied context or verified workspace mappings, not matching names. Read applicable guides and relevant Git status/diffs. Reuse inspected context and valid approvals; ask only for missing choices that materially affect the brief. When composed, return unresolved choices to the caller.

Normally work from an approved behavioral Change. A requested preliminary assessment can use a draft, but label the brief provisional and name unsettled behavioral decisions. Never infer approval from a proposal's existence. If no behavioral Change is available, discuss the technical question or return a handoff to [sspc-change-proposal](../sspc-change-proposal/SKILL.md), rather than inventing product intent.

Default output: `implementation-brief.md` alongside the selected canonical Change, whether it lives in an Idea or a repository. Follow the app's declared brief convention or an explicitly approved destination when different. If the default home cannot safely hold the brief, ask for a private destination before saving. Do not move existing artifacts. A request for the brief permits saving that artifact within resolved scope, not application mutation. Discussion-only requests stay in chat. Check collisions and reread before revising an existing brief; preserve unrelated material. Use the owning guarded note-writing interface and keep private planning out of public repositories.

## Investigate with `sourcespec inspect` first

Use the standalone SourceSpec CLI (`~/.sourcespec/bin/sourcespec`) as your primary deterministic blast-radius map before falling back to broad repo search:

1. Run `~/.sourcespec/bin/sourcespec list` (or `list behaviors`, `list endpoints`, `list tables`) to see the repo's exact nodes.
2. Run `~/.sourcespec/bin/sourcespec inspect <target>` starting from the **affected Behaviors/Features** (to trace `Behavior → Tests/Steps → Endpoints → Functions → Tables`), then loop into any **shared Tables/Columns** (`table:Model` or `table:Model.column`), **Endpoints** (`endpoint:METHOD:/path`), and **Functions** (`file#name`) that will be modified.
3. Inspect the relevant source files only at the confirmed touchpoints to verify constraints, edge cases, and anything across boundaries that static analysis cannot see (e.g., frontend components calling an endpoint whose contract is changing, or dynamic SQL).

Distinguish edge provenance honestly in the brief:
- **Observed (`observed-runtime-http` / test run):** an actual execution demonstrated the connection (e.g., browser scenario hitting an endpoint).
- **Source-confirmed (`static`, `static-http`, `gherkin-match`):** compiler/AST analysis or direct source inspection established the call, route, table read/write, or step match statically.
- **Possible:** a hypothesis needing confirmation (for example, UI components across an HTTP boundary when runtime capture has not yet been run).

Show where evidence stops at mocks, browser/HTTP boundaries, or external systems. Do not infer semantic verification merely because a test or scenario executes a function or endpoint. Do not run tests, builds, or mutate application state merely to prepare a brief (the CLI's local `.sourcespec/cache/graph.json` auto-refreshes safely).

## Write the technical goal, not a script

Use [assets/implementation-brief-template.md](assets/implementation-brief-template.md). Keep only useful detail:
- Approved behavioral objective and preserved guarantees, by reference rather than duplicating the Change.
- Likely functions/components/artifacts and why each matters, with evidence and uncertainty.
- Potential blast radius across callers, consumers, shared behaviors, data and external boundaries.
- Technical constraints, relevant accepted ADRs and meaningful unresolved choices.
- Expected verification and reconciliation outcomes for Pillars 1 and 2, plus gaps.

No mandatory phases, checkboxes, exhaustive task decomposition, exact edit instructions, orchestration, TDD order, commit schedule or session-sized slices. Describe ordering only when an actual dependency requires it. Touchpoints are a hypothesis, not an exclusive file allowlist. The implementer may use manual development, pair programming, one agent session, subagents, or a detailed plan of their own; the brief grants none of those actions itself.

The brief evolves with discoveries. Technical discoveries may change its assessment; material changes to intended behavior or preserved guarantees return to the Change for human agreement. Consequential technical choices may warrant [sspc-adr](../sspc-adr/SKILL.md); identify the decision and return a handoff, not an automatic ADR-writing or execution chain.

## Completion expectations and return

Name the outcomes needed to complete the Change, not a mandated procedure: implemented approved behavior, appropriate fresh verification (including preserving unaffected existing scenarios), reconciled behavioral records, and explicit resolution of material discrepancies. Editing a Feature alone does not prove it implemented. Prefer executable evidence, with targeted human review for remaining gaps.

Return the path or chat-only brief, selected Change/approval state, likely touchpoints (with provenance), consequential blast radius/constraints (including shared-table readers/writers and affected endpoints/behaviors), unknowns, any ADR candidates, and any human decisions. Stop at the technical handoff: no changes to specs, code, tests, ADRs or Change approval; no implementation, commits, services or delegation automatically.

## First-pass checks

Review small and multi-app Changes, unavailable catalogs, mocked/async boundaries, provisional input, changed behavioral intent and a purely manual implementer. Each should yield a useful bounded assessment or precise missing decision without forcing a workflow. Check template/sibling-skill links and source/workspace parity. Static review does not establish live agent quality; refine through authorized use.
