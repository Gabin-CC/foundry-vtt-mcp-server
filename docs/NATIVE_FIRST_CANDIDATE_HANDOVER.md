# Native First — candidate handover (2026-12-10)

Draft PR #182 (MCP) and #56 (Agent). No deployment, no main/common branch merge. Runtime qualification: NOT RUN. The manual native Foundry UI is the functional oracle. Independent CI is not runtime evidence.

## Pinned integration matrix

| Repo / contribution | Exact SHA |
|---|---|
| MCP #177 common | 40343975a4ec8db22a0c2712b3d19aa07f051ebd |
| MCP #178 transactions | 9795f40dc2b91c143b957f4c00a256cb0007ce24 |
| MCP #179 compliance | de911485e99fd1d15814e1a79a893d54f6163a85 |
| MCP #180 world | a2ed3adeded8978d195872583e90578e3439d99e |
| MCP #181 decisions | 26ed672d21b96151540c47637e6992b6397f889d |
| MCP combined initial | 1349445d7d2e5d419ee9c55375e856cf1ba24ef1 |
| Agent main | fd9aaab4094f6cacae2480834d0442685a805961 |
| Agent #49 | c4d8574608322b2906c0fadc42343871262288a7 |
| Agent #50 | 3e56a40ce2f049344c2b6fed676bef289a539f97 |
| Agent #51 | 8db73cc3d87fca2daa384b1d4481a9a11eefbb12 |
| Agent #52 | a5f5e2adb290421f5652299d91053e638418352e |
| Agent #53 | 8fcc8807f61f65e12231722abdc5963a3963ea38 |
| Agent #54 | 93f3aad4e3f3a0cb870ef8f061a7870ed66084af |
| Agent combined initial | ede3d0ff83541fe592177b51e38112cf15c83c5b |
| Agent candidate with receipt compatibility | c4f9440f081e2c0b673613a6c9961fe70bb30381 |

Both candidates are integration/native-first-candidate. The original source heads are preserved as merge parents. Agent stacks #50→51→53→54 and #49→52 are independent. Refresh via pinned refs and reviewed incremental commits, never overwrite the originals. Record the actual final MCP and Agent HEAD using git rev-parse HEAD; PR #182/#56 record the final CI pair.

## Transverse changes

- 2d291d8: durable operation_id, caller/world/request binding, replay refusal and outcome metadata. Persist terminal acknowledgement before clearing pending marker. No cached payload replay (confidentiality). Optional ID, not guaranteed model-supplied; no exactly-once claim.
- 0e1e664: typed gm_native_world staging route and native promise observer; no fallback. Added rules compliance tests to combined npm check (previously not invoked).
- bd7d022: server-owned catalogue; exact root source/edition/permission checks, partial build evidence and non-finalization on uncertain completion.
- d0ff215: reviewed spell acquisition/decision checks, automatic new spell clone preflight, separate audit compliance/history fields.
- 8b16e8b: restrict legacy/maintenance bypass to full GM; HTTP discovery focused unless explicitly configured. Raw full-GM maintenance remains an explicit trusted bypass, not rules certification.

## Dependencies / compatibility

| Layer | Producer → consumer | Current contract / gate |
|---|---|---|
| Native transaction | Agent 1 → 2/3/4/5 | FIFO, durable .mutation-* and .operations, structured foundry/operation metadata; uncertain = stop and reconcile |
| Validation | Agent 2 → 1/4 | exact native document, declared 2024 metadata, independent diagnostics; no full legality certification |
| World API | Agent 3 → 1/5 | staging-only gm_native_world; exact full-GM and disposable-world guard; old routes not removed |
| Decisions | Agent 4 → 1/2/5 | stable step keys / exact native option UUIDs; Cast selection; revalidation at execution; no persistent revision/continuation guarantee |
| Agent | Agent 5 → MCP | candidate c4f9440 understands #178 + operation metadata; model may not retain ID; parser is not an interceptor |
| Sources | Agent 6 / operator → 2/4 | actual reviewed catalogue and exact installed source mapping still missing; must supply before spell tests |

MCP #177 alone supports baseline native workflow, not receipts or staged world; Agent #50–54 against baseline cannot assume durable IDs or new compliance schema. MCP #178 alone supplies uncertainty receipts but not journal deduplication. Combined MCP + combined Agent is the intended test pair; legacy Agent clients may omit operation_id and not recognize structured metadata, so are not qualified for mutating workflows. No client/server runtime compatibility has been proven.

## Cross-review findings

The five overlapping MCP files are src/native-actions.mjs (#178/#179/#181), native-client/actions.mjs (#179/#181), src/tool-definitions.mjs and src/tool-english.mjs (#178/#181), scripts/test-native-actions.mjs (#178/#181). Hunk merges preserve transaction, validation, decisions and both test additions. Agent heads did not overlap. Both combined branches passed offline CI before later hardening. Review was targeted to conflicts, contracts, mutation paths, handovers and changed tests, not exhaustive independent security certification.

- #178 changed restoration expectations intentionally: online restore prohibited. Local FIFO cannot protect external clients or independent processes; separate snapshot paths do not share pending receipts. No verified server CAS. modifiedTime in v14.371 DatabaseUpdateOperation is a timestamp, not a documented compare predicate.
- #179 compliance predicates were not all wired before integration; its rules-compliance test suite was not included in combined check until 0e1e664. Explicit choice pool could skip native prerequisite checks; corrected for submitted choices. Build/advance root edition and exact source checked. Audit scope remains partial: native acceptance, independent compliance and historical fidelity are distinct. Source metadata alone is not certified provenance.
- #180 previously unreachable adapters now have a gated typed staging entry. Combat, tables, cards, playlist, preparation of item/scroll, ordinary item import; preparation does not persist. End combat and unsafe Cast cache paths remain refused where adapter refuses them. Existing world APIs remain legacy until per-path qualification; do not silently fall back.
- #181 recovery test expectations updated for explicit decisions rather than former heuristics; do not treat recovery inference as historic truth. Native choices are regenerated/rechecked, but no persisted continuation or optimistic revision token, and no comprehensive automatic nonspell grant validation. All complex/interactive activities not implemented remain blocked or out of scope.
- Agent #50 surface and #52 guards change acceptance expectations; review alongside stacked PRs, not against separate base. #54 model traces/qualification are not a real-model execution. c4f9440 adds structured uncertain/replay recognition, still post hoc. Require transport-level stable IDs and write-stop enforcement before claiming exactly once.
- Direct legacy profile tool visibility and character write checks tightened for players/assistant GMs. Full-GM legacy/maintenance generic writes are intentionally trusted maintenance, not a route for player compliance. Test role revocation during request; check before/after is not atomic.
- Mutations through native and raw MCP transports have receipt protection; hook-internal, delayed, foreign socket/client mutations do not automatically inherit it. Chat reply bridge, direct Foundry UI, macros, module hooks and separate MCP processes are outside the local serialization scope. Snapshot coverage remains partial for composite world/chat/item/damage effects; no restore promise.

## Operation contract / asynchronous effects

Stable client operation_id is 8–128 safe characters. Same user/world/ID + same digest is refused after registration; changed digest refused too. Journal entries under SNAPSHOT_DIR/.operations survive restart. Pending marker created before transport; terminal state recorded before removal. Acknowledged means native transport acknowledged, not all side effects proven. Unknown/partial => no blind retry, preserve receipts and original snapshots. Do not remove acknowledged journal entries casually; retention/compaction policy not yet implemented. No per-request result replay because permissions and confidential information may change. Different IDs are not deduplicated.

Known upstream sources: https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/documents/combat.mjs#L23 and https://github.com/foundryvtt/dnd5e/blob/release-6.1.0/module/data/item/templates/activities.mjs#L410. Local observer instruments existing DB and known lifecycle promises in isolated staging only; drains tracked promises, no arbitrary sleep as proof. Rejects read-mode DB mutations. Flags known recoveries and item create lifecycle as unqualified; preserve pending receipt. Delayed unobserved work, initialization hooks and other clients remain outside. No online restore.

Performance: FIFO across reads/writes yields head-of-line blocking, worker initialization/RSS overhead; no new live measurements. Collect queue wait, native request duration, total latency, p50/p95, worker cold/warm RSS, saturation and cancellation. Consider separating demonstrably pure static rules reads only after audit; do not shard by actor while combat, item and hook dependencies span actors/world.

## Sources

FOUNDRY_NATIVE_CATALOGUE_PATH must point to operator-reviewed local JSON (not provided by user/model): {version:1, world_id, revision, entries:[{uuid,kind,edition:"2024",origin:"official"|"verified_import"|"verified_correction",book,replaces,reviewRef}]}. No private book content in repo. Exact spell books: PHB2024, FR, AU, EFA. The manifest's authenticity, completeness, corrections and source mapping require Agent 6 review; missing catalogue blocks spell acquisition/caster construction. Do not fake completeness by narrowing available spell lists. Existing owned spell use/preparation and automatic nonspell grants still need full policy coverage.

## Remaining release blockers

1. Live Foundry 14.371/dnd5e 6.1.0 validation, exact core backend interfaces and lifecycle observation, permissions and external writers.
2. End-to-end operation identity persisted at caller/bridge, response loss, partial operation recovery, record retention, no cross-process exactly-once.
3. Full reviewed catalogue, all spell acquisition/use/preparation paths, all class/feat/multiclass constraints and provenance, unknown history never guessed.
4. Durable stale-choice/continuation protocol, remaining activity/advancement types, actual engine decisions.
5. Native world route parity and old route retirement only after qualification.
6. All snapshot domains and operator reconciliation; no online restore until atomic guarantee.
7. Actual agent model, end-to-end identities, write-stop and performance qualification.
8. No server test, no production deployment, no merge. CI success alone does not close these gates.

See NATIVE_FIRST_CANDIDATE_SERVER_RECIPE.md for required test matrix.

### Compatibility refinement
Initial legacy restriction caused combined CI failures in privacy and old player loot/upload tests. Preserve explicit legacy read-only get_compendium_entry/search_text/find_references with existing permission filtering and bilingual errors; retain loot/upload as GM operations. Existing positive mutation fixtures now run as GM and a player-denial regression is added. No privacy assertions removed. Focused discovery unchanged.

Spellbook shortage guard: when the reviewed options are fewer than the required native/declared count, refuse as NON_VERIFIABLE instead of silently reducing the requested count. Full-list completeness still depends on catalogue coverage. The legacy GM-only notification fixture now asserts GM-only delivery, not player receipt.
