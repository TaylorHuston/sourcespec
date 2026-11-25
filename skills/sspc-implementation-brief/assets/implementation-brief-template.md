# Implementation Brief: <Change title>

> Technical goal and starting assessment, not a prescribed execution plan.
> Likely touchpoints may change as implementation reveals more. This brief does not authorize execution.

## Behavioral objective

- Change: <selected change.md reference and approval state; label provisional assessments explicitly>
- App(s) / repositories: <verified scope>
- Goal and preserved guarantees: <concise summary; reference the Change for authoritative behavioral deltas>
- Assessment baseline: <reviewed revision and relevant working-tree state/date>

## Likely implementation touchpoints

| Function / component / artifact | Why it matters | Evidence / confidence |
| --- | --- | --- |
| <existing reference or explicitly proposed artifact> | <role in the behavior> | <observed run, source-confirmed connection, or possible impact; supporting reference> |

This is a starting hypothesis, not an exclusive list of permitted edits. Cite functions by existing catalog ID or source symbol where available; do not invent catalog IDs for unwritten code.

## Potential blast radius

- <Related behaviors, callers, consumers, contracts, data, or cross-app/event boundaries potentially affected; distinguish confirmed connections from hypotheses.>
- <Where observation/investigation stops, including mocks or missing instrumentation.>

## Technical constraints and decisions

- Constraints: <compatibility, data preservation, security, architecture or operational boundaries>
- Accepted ADRs: <relevant references and binding consequences, or none identified within scope>
- Unresolved decisions: <consequential choices needing agreement; ADR candidate if warranted>

## Verification and reconciliation outcomes

- Behavior: <affected/new Scenarios and preserved guarantees to check; expected observable outcomes>
- Supporting verification: <relevant existing tests or additional test intent, not test implementation instructions>
- Pillar 1: <candidate behavior records must agree with the approved Change and verification evidence>
- Pillar 2: <available catalogs/maps/coverage/traces to refresh or inspect; no claim of automatic reconciliation unless supported>
- Evidence actually checked: <existing results or safe checks performed, with limits; separate from future work>

## Unknowns and handoff

- <Gaps or discoveries that could change this assessment; material behavioral changes return to the Change for agreement.>
- <Anything the implementer needs to know before choosing their own execution method.>

<!--
Default home: implementation-brief.md beside the selected canonical Change, subject to the app's convention and privacy boundaries.
No mandatory phases, task checkboxes, edit sequence, agent/session arrangement or commit schedule.
The implementer may choose a detailed plan, but this document does not require one.
-->
