---
workflow: sspc-change
status: draft
---
# Change: <short title>

> Draft behavioral proposal. Not approved; awaiting human review.
> Approval accepts the proposed behavior, not implementation authorization.

## Why

<The problem or opportunity, who is affected, and why it matters.>

## Desired outcome

<Plain-language request and what should be observably different. Do not prescribe how to build it.>

## Behavioral baseline

- Product / app(s): <explicit scope and owning app roots>
- Idea: <verified private planning owner, if applicable; omit private paths from public records>
- Current behavior: <relevant .feature paths and named Features, Rules and Scenarios; existing tags/IDs where available>
- Evidence / gaps: <reviewed baseline revision/date where available, supplied observations/results if relevant, missing or legacy records, and any uncertainty>

Paths below are relative to the named app unless qualified. Distinguish accepted behavior from intended direction (such as a PRD) and the behavior proposed here. Missing documentation does not establish that behavior is absent. Label new names/paths as proposed.

## Proposed behavioral changes

Use only as many entries as needed. Briefly note categories with no identified delta; do not invent changes to fill the template. Proposed wording stays here, not in current-state records.

### Add

- <Proposed Feature, Rule or Scenario; new user outcome or guarantee. Include concise Story or Given/When/Then wording where useful.>

### Modify

- <Existing Feature/Rule/Scenario reference; current outcome → proposed outcome.>

### Remove

- <Existing behavior reference; what is deliberately retired and its user-facing consequences.>

### Preserve

- <Existing guarantee/reference that must remain true, including within otherwise modified Features.>

## Constraints and non-goals

- Constraints: <compatibility, privacy, data preservation, or other behavioral boundaries>
- Out of scope: <explicit exclusions>

Keep these observable and outcome-oriented. Function/file edits, migrations, step-definition code, test architecture and implementation sequencing belong to later execution planning.

## Open questions and assumptions

- Questions / conflicts: <human decisions that materially affect the behavioral proposal>
- Assumptions: <unconfirmed expectations, clearly labelled>
- Baseline gaps: <missing/incomplete behavioral records or uncertain current behavior; no claim of exhaustive discovery>

## Review / approval

Not approved. <Record explicit human approval or requested revisions only when supplied. Unresolved decisions remain visible.>

<!--
Resolve one canonical home using the skill: authorized destination, app convention, or verified private Idea fallback.
This pilot is not an SDD schema; do not put it in inactive SDD Change stores.
Leave existing specs, tests, implementation and catalogs unchanged.
-->
