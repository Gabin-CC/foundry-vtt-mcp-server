# Recentered integration candidate — 13 December 2026

This is a non-production candidate for combined CI and review, not a release or independent approval of the new namespace trust design.

## Pinned inputs

| Workstream | PR / ref | Head |
|---|---|---|
| Baseline | #206 / integration/native-first-recentered | 5b1f62a5380e5a15fac0997d5b56320d59190025 |
| A | #214 | 39ba1b3815d612af0e54180dc43f17df99fd00bc |
| B | #213 | 0b950bda71e7183f1318054375b45ac8e677a612 |
| C | #215 | 0238144b344d1a73e899d83472183acd1c8eddf6 |
| E | #216 | 78a5c7f58e85e7bd966952acbdcf6d68d4217fc9 |
| F (separate repository) | #60 | 96eab063247e358d860798b76913d079886e3687 |
| D | #210 / feat/recentered-characters | unchanged from baseline when checked |

Each published input PR above had green exact-head CI at inspection. The A/B/C/E heads were merged locally without conflict, preserving all parents. D has no published delta at inspection. Agent #60 was fetched into a distinct checkout; its earlier paired CI was against the baseline, not this integrated tree.

## Integration fixes and tests

- The worker now reports B's server-owned nativeSourcePolicyMetadata() rather than claiming spell_policy:"certified" in ordinary mode. Its existing administrator-only mode binding and no-fallback semantics are unchanged.
- The paired test accepts an explicit exact Agent SHA (default retains the #59 pin for historical workflows). New combined PR workflow pins Agent #60 and the candidate MCP merge checkout, testing both locales and Node 20/22/26.14.0. No live Foundry/provider access.
- Actual LXC Node 24.22.3: general check 455 passed, 0 failed, 1 live network test skipped, in each locale. Paired Agent #60 gateway/actual MCP dispatcher with synthetic Foundry transport: 3/3 tests in each locale. Do not equate this with real native parity.
- Prior production SHAs verified unchanged: MCP c83a2153069d499367acb93d51537299e3dafffc; Agent fd9aaab4094f6cacae2480834d0442685a805961. Foundry/MCP/Agent active; isolated staging inactive at inspection. No production service/configuration or private source data modified.

## Remaining integration and live gates

- C's root-witness design is included for combined synthetic review; NOT authorized for live execution by this commit. No witness created, no namespace or security settings changed. Prior overflow-owned nsfs refusal remains real evidence, not a successful preflight. Independent trust review and authorized isolated operator qualification are mandatory. The boot observer does not cover all startup mutations; independent boot-write evidence remains required.
- B's at-use authenticated raw metadata and ownership rechecks address earlier review. Ordinary spell list planning still accumulates whole-list unresolved/ambiguous findings before filtering maxLevel; distinguish unavailable independent choices from required exhaustive imports, without inventing options or admitting ambiguous documents. Owned spell mechanical fingerprints and exact historical provenance may still block valid ordinary operations. Inventory preflight in legacy give_loot may impose old book filters before native dispatch; E/B must coordinate.
- D's native completion change integrity, actual character build/level progression, equipment/choice and rest/preparation context require a reviewed contribution. No claim that the first fighter or caster is operational on the live engine.
- E's transaction, session and target hardening included for combined tests; actual concurrent-human writes, partial failures and UI parity remain unqualified. Canvas-dependent actions and staging-only world routes are not released. Existing qualification scope restrictions stay in place.
- F's result/decision/profile changes are paired on synthetic transport. Actual OpenCode/provider invocation, free models, player/MJ separation in a real world, and resource measurements remain NOT RUN.

G0: combined local tests PASS, combined exact-head CI/review pending. G1 BLOCKED, G2–G7 NOT RUN. See NATIVE_FIRST_INTEGRATION_CONTRACT.md and agent-specific handovers for acceptance matrix. No merge to main, deployment, paid model call or automatic restoration. No attempt to circumvent an execution refusal.

## Lead A handover — B/D consolidation

The common branch was fast-forwarded to `3716fc106ebb0fbf7ced1f199a87c7c3064da3e4` (#226), preserving #220, #221, D `b0ec45566e49bde7ab41154c33caff6a7cd01e7a`, and B through `a21af639b2389760b3fd453abdcf080ae6468b8d`. The exact published tree `92e5f9b3085aabe6646e446596263d67f2a5c38e` matched the local checkout. Resolved only the shared spellbook imports; retained scoped discovery, native plan fingerprint and exact recovery safeguards. Local Node 24.22.3: 480 general passes per locale, zero failures, one network test skipped per locale; paired Agent #60 3/3 per locale. GitHub Actions 49089977247 (6/6 paired) and 49089977281 (5/5 checks) succeeded at that exact SHA. The latest B contradiction-isolation delta `8b7fa40d76cf8b9d10dc67f99bce8352aa3b77a8` is added in this next candidate, requiring its own combined CI.

G1 remains BLOCKED: E's independent #215 review is not PASS, #224 witness and loader improvements remain under independent review; operator presence probe and pin are missing per C, and no independent boot-write observer is established. The unprivileged integration account cannot run the prepared Node 26 binary or read the approved private launch procedure. Do not start staging or change permissions to bypass these prerequisites. G2–G7 NOT RUN. #225 remains an independently reviewed candidate, not qualified by synthetic tests. Foundry GM/player connectors currently point to production and do not establish candidate parity. No production changes or model calls; keep the explicit administrator source mode and certified default. See issue #207 for subsequent exact SHA and CI updates.
