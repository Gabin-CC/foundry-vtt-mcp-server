# Native First — ordinary native execution versus certification

Base #205 6e8e818284001305a24f6d718ba1b787dc9ce8c3. Candidate only.

## Objective and boundary

An authorized AI should invoke the same Foundry/D&D5e mechanisms as an authorized human. Native APIs remain the mechanical authority. Certification is a separate statement of independently reviewed content, not a synonym for permission to operate. Preserve the existing role/ownership checks, world/worker isolation, transaction receipts, uncertainty quarantine, explicit choices and no homebrew policy. The four-book spell policy remains mandatory. No change to production or to the failed network preflight.

## Audit

The previous source-policy gate is shared by build, advancement, selected and automatic grants, initial equipment, imports (including nested documents), actions with embedded items, Cast and spellbook. Missing catalogue, pending domain coverage or missing reviewed native projections blocked them before native execution. Spellbook additionally requires catalogue availability and uses reviewed exact list options; that is a distinct policy with its own coverage and ambiguity concerns. Existing actor permission checks, completion proof, class constraints, exact decisions, snapshots and operation receipts must not be deleted with the certification gate.

The first increment provides a server-owned FOUNDRY_NATIVE_SOURCE_MODE configuration:
- certified (default): existing behavior unchanged.
- native-declared: for non-spell sources only, require exact typed compendium UUID, exact pack, caller and world binding, pack and document visibility, explicit 2024 edition, matching expected type, supported domain. Return native_source_declared with certified:false and runtimeAdmission:false. This is eligibility to invoke native mechanics, not proof of authenticity or official mechanical equivalence.
- All spells, including spells in grants/imports, remain under the existing certified four-book policy. This is deliberately incomplete; do not broaden the older declaration helper (which still lists FRAiF) to authorize spells. Design the ordinary spell policy separately and test actual registry selection, allowed books, ambiguous duplicates and acquisition.
- Embedded non-spell documents still need exact source lineage and ownership. No invented historical choices or automatic reconciliation.
- Invalid configuration or a configured invalid catalogue refuses; never fall back from certified to declared after a failure. The parent chooses the mode, never a tool argument. Worker binds the mode for its lifetime, refuses changes, retains existing network/transaction constraints. Diagnostic capture remains on the certified profile. Native-declared response metadata explicitly says non-spell certification not claimed.
- This is not a new game rules engine or a route for public players to select a security policy. It is not a release authorization.

## Ten-workstream status at this increment

1. Recenter: shared gates identified, objective documented; full audit of all feature paths still required.
2. Decouple: first non-spell mode implemented, end-to-end live validation pending.
3. Provenance: exact declaration and certified scopes distinguished; spell and historical reconciliation pending.
4. Runtime: Node26 automated tests and Babele candidate exist; real qualification blocked on initial namespace ownership in unprivileged LXC. Preserve its refusal. A separately authorized trust design/environment is needed.
5. Real minimum: NOT RUN. Staging inactive at latest check.
6. Native choices: existing adapters remain, live verification pending.
7. Functional parity: existing adapters/tests remain, real parity pending.
8. Security: unchanged network and transaction requirements; test new policy and perform independent review before any release.
9. Agent: #59 synthetic pairing; actual model sessions NOT RUN.
10. Global acceptance: NOT RUN; no production deployment or automatic merge.

Next qualify an exact non-spell source and a level-one non-caster build in the authorized isolated environment, verify native decisions and zero preview writes, compare with native UI, then level 2/3. Do not equate unit tests with parity. Once actual evidence exists, extend to spellcasters, the eight historical comparisons, 260 class-level checkpoints and world-action matrices. No paid model calls without owner approval.
