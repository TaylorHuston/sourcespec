---
name: sspc-adr
description: Assess, draft or record a consequential technical decision and its rationale as an ADR, independent of SDD or any execution workflow. Preserve human decision authority, privacy and supersession history.
---

# SSPC Architecture Decision Records

ADRs explain why a consequential technical direction was chosen, the alternatives and consequences, and when to reconsider. They contribute durable context to Pillar 2 and may originate before or during Pillar 4. They are not behavioral specifications, implementation inventories, progress ledgers or proof the code follows a decision.

## Resolve the request

Accept a decision question or selected direction, explicit repository scope, relevant constraints/evidence, and requested mode: assessment, discussion, draft, or capture. Reuse a caller's known Change/Implementation Brief references and valid human decisions. Read repository guidance and inspect relevant Git state before writes. No SDD setup, CLI, project registration or prescribed implementation workflow is required.

Follow the repository's declared ADR location, naming and status conventions. Otherwise use `docs/adrs/YYYY-MM-DD-short-decision-name.md` and Proposed / Accepted / Superseded / Rejected. Create directories only for an authorized ADR write. Do not migrate or rename existing ADRs automatically.

Discussion/assessment is read-only. An explicit draft/capture request permits a bounded ADR write, not implementing the decision. If a composed caller lacks the required choice or write authority, return it to the caller; do not assume you can contact a human or accept a decision on their behalf.

## Decide whether an ADR helps

Use an ADR when the choice establishes a durable constraint or tradeoff that future maintainers are likely to question or would struggle to reconstruct: boundaries, ownership/persistence, security, integration, platform/dependency, deployment or cross-cutting conventions.

Routine implementation details, easily reversible tactical choices and decisions already clearly recorded usually need no new ADR. Do not invent alternatives to satisfy a template. A consequential externally imposed constraint may still warrant a record even if only one option is currently viable; explain why alternatives are excluded.

Inspect only the evidence necessary to understand the choice: relevant guidance, source/contracts, existing ADRs and supplied observations. Distinguish verified facts, assumptions and undecided questions. Where current external product/library facts materially affect the choice, verify them against owning documentation; do not run an evaluation, install dependencies, access secrets or activate services as an unapproved shortcut.

Compare real alternatives and decisive tradeoffs, recommend a direction when supported, and ask for the unsettled human choice. Do not silently select an architecture or mark it Accepted. A clear selection already supplied in the current authorized context counts; do not ask twice. If evidence is insufficient, return the precise gap rather than a confident decision.

## Record one decision

Use [assets/adr-template.md](assets/adr-template.md), adapting to local conventions. An explicitly requested undecided draft stays Proposed. Accepted requires an explicit decision and capture authority; it does not assert implementation or verification.

Keep the ADR concise: context, decision, honest alternatives, consequences, validation intent/evidence and reconsideration triggers. Reference relevant accepted ADRs and repository-owned behavioral/code/contract evidence without copying their inventories.

Repository ADRs may be public. Do not copy private planning, populated Changes/briefs, private paths or strategy into them. Use a non-sensitive Change identifier only when appropriate; omit private links and keep any private cross-reference in the owning planning artifact. If the necessary rationale cannot safely be separated from private material, hold the repository write and ask about an authorized private destination or public-safe wording.

Check destination collisions and reread before writing; preserve unrelated/concurrent work. For supersession, retain the original decision/rationale and add a replacement ADR, updating only the approved status and reciprocal supersession links on the predecessor. Obtain scope for both files before changing either. Do not rewrite history to pretend the new choice was always accepted. Minor corrections/revisions remain limited to the user's requested scope.

Read back the exact saved content and review its diff, status, links and privacy. Do not modify the Change, brief, current behavior, implementation or catalogs from this skill. Return the selected decision, constraints and ADR reference so the caller can update its own artifacts if authorized.

## Return and stop

Return an ordinary concise result:
- Assessment/no-op, proposed draft, recorded decision, needs human decision, or blocked evidence/write.
- Repository-relative ADR path and status if present.
- Selected/unresolved direction, decisive tradeoffs and constraints.
- What validation is proposed versus actually evidenced, and the next decision/owner if one remains.

No-op is valid when an existing ADR suffices. Stop at this boundary: no automatic implementation, delegation, Change planning, commits, publication or next workflow. An accepted ADR is not execution authorization.

## First-pass checks

Review cases: a requested undecided draft; an already selected decision; a routine no-op; one viable option under an imposed constraint; conflicting accepted ADRs; privacy-sensitive rationale; and supersession requiring two-file scope. Check that capture never fabricates approval/evidence, public output excludes private context, history is retained, and caller-owned artifacts remain untouched. Verify template/sibling links and source/workspace parity; refine live judgment through authorized use.
