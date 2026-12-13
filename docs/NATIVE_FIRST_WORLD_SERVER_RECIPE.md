# Native world staging recipe (Agent 3)

NOT RUN on real Foundry. Agent 1 must execute on disposable cloned world only. Never production. Use the post-185 integrated draft #186; do not merge common or main. Record commit, Foundry 14.371, dnd5e 6.1.0, installed module versions and distinct GM/player identities. Use fresh snapshot directory outside production. Configure existing service environment with:

```sh
FOUNDRY_NATIVE_ADVANCEMENT=1
FOUNDRY_NATIVE_WORLD_STAGING=1
FOUNDRY_TEST_WORLD_ID=<exact-disposable-world-id>
FOUNDRY_TEST_WORLD_TITLE='<exact title starting with [MCP TEST]>'
FOUNDRY_TEST_WRITE=yes
FOUNDRY_TEST_CONFIRM_WORLD_ID=<same-exact-disposable-world-id>
FOUNDRY_NATIVE_WORLD_APPROVED_ITEMS=<comma-separated exact approved fixture UUIDs>
SNAPSHOT_DIR=<dedicated isolated receipt/snapshot directory>
```

Use existing service launch recipe and native enablement config; do not bypass MCP. Full GM (role 4) only. Discover the existing public tools; gm_native_world is retired. A failed native request never falls back to raw writes. Unsupported staged mutations are refused; outside explicit staging, existing legacy behavior is not a native qualification. The approved fixture list includes exact Item or Actor roots; it is not a #34 proof catalogue. Do not load an offline_only preview. Wrong/missing world ID, missing #178 or no active transaction must refuse before write. Do not set these variables on production. Run npm run check and native world routing tests, including the combined #178 durable receipt test.

For each test W01–W18, create fresh isolated fixture and record persisted docs, identity, roles, active GM, module logs and transport calls. Perform the equivalent UI action on matching fixture, compare native hooks and outcome (random tests compare properties or fixed deterministic table). Then reset fixture using isolated backup before the MCP action; no automatic restore. Examples of tool name/arguments (replace IDs with fixture IDs):
- gm_combat {action:"create",scene:"<id>",tokens:["<id>"]}; then separately test add, initiative, begin, next, next_round, end with confirm:true and delete.
- roll_table {action:"draw",table:"<uuid>",count:2,chat:false}; show/reset/roll and recursive/private fixtures separately.
- cards {action:"draw",from:"<deck>",to:["<hand>"],number:1,chat:false}; deal/pass/discard/shuffle/recall/flip with exact IDs.
- gm_music {action:"play",playlist:"<id>"}; track, volume, repeat, next and stop on separate fixtures.
- add_from_compendium {entries:[{uuid:"<exact compendium UUID>"}],actor:"<non-character id>"}; world actor/container and scroll with entries:[{scroll:"<spell UUID>"}].
- give_loot existing preview then one quantity-1 exact source with apply:true.
- gm_scene {action:"activate",scene:"<id>"}.

Every staging mutation intentionally returns an error with uncertain receipt even when native operation returned. Capture observed data, persisted world independently and receipt; never treat it as permission to repeat. Ordinary list_documents read path remains available; native world reads are conservatively guarded by #178. Stop service/worker and follow #178 explicit operator reconciliation procedure before another write; fresh isolated fixture per mutation recommended. Never clear receipt solely because local promise completed. Record partial writes, timeout, lost response, role revoked, simultaneous external edit, same-user browser and active-GM tests. Capture both local lifecycle observation and real persistence, not just hook count.

Exit criterion: actual parity and security evidence, explicit integration review of mutation classification/receipt retirement, no silent fallback, legacy removal and regression tests; not just npm CI success.
