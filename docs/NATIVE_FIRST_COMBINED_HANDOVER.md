# Combined Native First candidate — staging only

## Pinned inputs (2026-12-11)
| PR | Head | Successful source CI |
|---|---|---|
| 186 | b03f0c01bc4c4e02bd7e0b63e6f0948a6eda24b7 | 48649836982 |
| 188 | b8e643322eb16e512c9fed5b4595f3b21fc86aae | 48743457647 |
| 190 | 42b1f077e7a852894aeb7f8967603300a13ee66e | 48747199660 |
| 191 | 46142af1c5acdc7d7764cfcfa576fcff6cfe2dda | 48802776621 |
| 189 | 137c343347ac49677756a12e406e1ee6f6ada7f3 | 48742149905 |
| 192 | ce1f86e8d03cce6685507a93f5fe283deb38ad3a | 48803581193 |
| workspace 32 | 55439db428081dbb091c1d9137e80458c8c6546c | 48798568732, 48798568442 |
| agent 58 | 2f8950360dcd0bb76ffec2cf813ea5f9b5628794 | 48649032597 (reported in PR) |

Merge acdc0a7aed2fdab59271303053606622cff404b8 preserves both parents. Only overlapping files are worker.mjs and package.json. Worker retains qualification network checks before and after boot, socket fence and scope cleanup, caller binding, native profile digest and completion provenance wrapper. Package check includes both suites. No worker permission changes. Source CI does not certify combined checkout.

## Contract and operator sequence
1. Fetch dedicated branch, record exact PR head, verify clean detached checkout and both parent SHAs in ancestry. Run npm ci, npm run check and MCP_LOCALE=en npm run check before isolation. Check CI jobs and logs on exact head; do not infer success from source CI. Record actual Node version and native runtime feature availability separately from Node 20/22 synthetic tests.
2. Follow NATIVE_FIRST_TYPED_PACK_PROOF.md, NATIVE_FIRST_RAW_NATIVE_PROJECTION.md and NATIVE_FIRST_WORKSPACE_PROOF_CONSUMER.md. Replay pinned workspace #37 producer 08e974fb30ca15aa09c4c02f82ffb161d1c5d5d2 using WORKSPACE_37_CHECKOUT. Independently validate latest workspace #32 output against same contract. No offline preview, metadata-only v1, unreviewed alias or split admission. Measure private files and peak RSS; no cap increase without review. Actual raw envelope, projection and completeness remain unverified.
3. Follow NATIVE_FIRST_CHARACTER_CANDIDATE186.md for root-owned initial netns pin and isolated non-root parent/worker. Use disposable staging world only, no production secrets, no permission relaxation. Run live no-write namespace probe before harness. Keep candidate_sha pinned to #186 as required by harness; checkout_sha is exact combined HEAD. Run prepare then stream commands documented there. Require 260 level checkpoints plus eight historical comparisons for FULL_PASS; missing paths remain NOT_RUN. Do not waive socket envelope/selector or uncertainty guards.
4. Follow NATIVE_FIRST_CANDIDATE_SERVER_RECIPE.md and NATIVE_FIRST_WORLD_SERVER_RECIPE.md for independent world staging, receipt reconciliation and native UI parity. Actor import remains refused by provenance gate; item/scroll/container/Cast require reviewed source and live caller proof. Qualification socket fence is a local fixture guard, not server ACL; test mismatched outer/inner action envelopes, permission revocation, actual raw get response and late writes. No atomic CAS claim. Do not run world mutation matrix through character-only scope.
5. Agent #58: retain sticky uncertainty, durable operation identity and personal credentials. Compare public tool metadata and receipt semantics with exact MCP checkout; real OpenCode 2.4.2 and model qualification pending. No automatic replay, raw bypass or production calls.

## Status / blockers
Combined offline CI pending at publication; no live tests executed here. Static review is limited to overlap and key boundaries, not exhaustive call graph. Check raw read through qualification socket (get envelope), scope cleanup after observer/provenance failure, both permission layers, transaction uncertainty after parent proof loss, imports and cached/uncached Cast with actual installation. Full Actor import intentionally unsupported. Verify all real runtime prerequisites, private evidence, external concurrency, user permissions and memory limits before release. Preserve pending receipts, no automatic online rollback. Existing legacy outside explicit staging remains until demonstrated parity. No deployment or main merge.
