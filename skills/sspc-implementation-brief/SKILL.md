---
name: sspc-implementation-brief
description: Prepare or revise a non-prescriptive technical brief for a behavioral Change using available implementation evidence. Identify likely touchpoints, blast radius, constraints and completion evidence; do not execute the change.
---

# SSPC Implementation Brief

Turn a behavioral Change into a technical goal and evidence-backed starting assessment. This supports Pillar 4 (execution); it is not an implementation workflow, detailed task plan or authorization to act.

## Inputs and ownership

Accept a selected Change, its approval state, explicit app/repository scope, relevant behavioral records and available Pillar 2 evidence. Resolve ownership from supplied context or verified workspace mappings, not matching names. Read applicable guides and relevant Git status/diffs. Reuse inspected context and valid approvals; ask only for missing choices that materially affect the brief. When composed, return unresolved choices to the caller.

Normally work from an approved behavioral Change. A requested preliminary assessment can use a draft, but label the brief provisional and name unsettled behavioral decisions. Never infer approval from a proposal's existence. If no behavioral Change is available, discuss the technical question or return a handoff to [sspc-change](../sspc-change/SKILL.md), rather than inventing product intent.

Default output: `implementation-brief.md` alongside the selected canonical Change, whether it lives in an Idea or a repository. Follow the app's declared brief convention or an explicitly approved destination when different. If the default home cannot safely hold the brief, ask for a private destination before saving. Do not move existing artifacts. A request for the brief permits saving that artifact within resolved scope, not application mutation. Discussion-only requests stay in chat. Check collisions and reread before revising an existing brief; preserve unrelated material. Use the owning guarded note-writing interface and keep private planning out of public repositories.

## Investigate just enough

Start at the affected Features, Rules and Scenarios, then follow available test/step-definition links, function/test inventories, operation maps, data-model maps, traces or coverage. Inspect the relevant actual source and focused callers/consumers to corroborate likely touchpoints and impacts. No single map is required; missing or stale maps are explicit gaps, not a reason to fabricate precision or block a useful early assessment.

Distinguish:
- **Observed:** an identified run demonstrates this connection; record its revision/environment when available.
- **Source-confirmed:** inspected definitions, calls, registrations or contracts establish the connection statically, not that execution occurred.
- **Possible:** a hypothesis needing confirmation.

Catalog entries and coverage are not complete dependency graphs. Show where evidence stops at mocks, process/API/event boundaries or external systems. Include governing contracts, configuration and data rules when functions alone do not explain the behavior. Do not infer test success or semantic verification from a test link or a covered function.

Use targeted reads and existing evidence first. Non-writing catalog checks may help when freshness matters and the documented command is safe; they are not mandatory gates. Do not refresh catalogs, run tests/builds, read user database rows, install tools or start services merely to prepare a brief. Report those as later verification work unless separately authorized and appropriate.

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

Name the outcomes needed to complete the Change, not a mandated procedure: implemented approved behavior, appropriate fresh verification, reconciled behavioral records, refreshed implementation maps/links where supported, and explicit resolution of material discrepancies. Editing a Feature alone does not prove it implemented; writing code alone does not regenerate a map. Prefer executable/generated evidence, with targeted human review for remaining gaps. Do not require mechanisms an app does not have; name limitations and the necessary acceptance decision instead.

Return the path or chat-only brief, selected Change/approval state, likely touchpoints, consequential blast radius/constraints, unknowns and any human decisions. Distinguish checks actually run from future verification. Stop at the technical handoff: no changes to specs, code, tests, catalogs, ADRs or Change approval; no implementation, commits, services or delegation automatically.

## First-pass checks

Review small and multi-app Changes, unavailable catalogs, mocked/async boundaries, provisional input, changed behavioral intent and a purely manual implementer. Each should yield a useful bounded assessment or precise missing decision without forcing a workflow. Check template/sibling-skill links and source/workspace parity. Static review does not establish live agent quality; refine through authorized use.
