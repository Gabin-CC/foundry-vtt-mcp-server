# Character qualification — R01/R02 (staging only)

**Status: live NOT RUN.** Based on #182 abbbb31674777d43f5720c1d917ffb66b1b35fd7. The final candidate may move: rebase this test-only branch onto the final integration head, repeat offline CI, use the resulting checkout SHA in the manifest. The test reuses the candidate's #179 compliance predicate and #181 recovery/resolution/action regressions; it does not merge or alter either feature branch.

## Safety and execution model

The existing integration-guard protects the parent socket, not the native worker's independent connection. The runner is deliberately **read-only**, using the existing disposable-world exact ID/title/GM/consent guards plus the candidate native read completion observer. It permits only world_info, actor_sheet, validate_actor, compare_actors and the native sheet read; exact read-only socket queries obtain source and advancement evidence. No apply=true, raw writes, cleanup, restoration or automatic retries. Native startup/module hooks are outside the observer, so use an isolated loopback instance, dedicated credentials, a dedicated data directory and verified backup; no production endpoint/credentials reachable. The confirmation variables activate existing observer staging, not authorization for this runner to write. Do not remove pending receipts to advance the test. The runner makes its own private temporary snapshot/report directory; preserve the actual mutation service's original receipts separately.

## Fixture preparation (operator, on isolated staging only)

1. Use Foundry 14.371/dnd5e 6.1.0, exact installed module set, reviewed local catalogue (including Artificer and all class/subclass grants, spells and equipment). Record candidate SHA, module versions, catalogue revision and source UUIDs. Missing Artificer or other content is BLOCKED, never replace a class.
2. For each of the 13 classes, prepare one explicit legal scenario for levels 1–20: initial six scores, species/background/class, HP mode, each native step key/decision, subclass, ASI/feats, mastery, class-specific spells (including pact and wizard book), quantities, equipped/attuned state. Keep decision log locally. At level 1 use public build_actor preview and commit only after operator review; at levels 2–20 use progress_actor for exactly one level, then complete_actor where owed. Use edit_actor/give_loot only through approved native candidate routes for required equipment/preparation. Use exact source UUIDs. Never use raw document writes as a fallback. Each mutation has its own stable operation_id; retain actual acknowledged receipts and snapshot IDs. If uncertainty, partial outcome, timeout or unresolved decision: stop mutation workflow and reconcile on isolated staging, no blind replay.
3. Independently build the same scenarios through the actual Foundry UI (not MCP, not a clone of the MCP result). Preserve each checkpoint as a distinct actor on both paths, with synthetic names beginning [MCP TEST]. This first runner expects all 520 checkpoint actor IDs available together; no final-level substitution for earlier checkpoints. Preserve complete state via independent staged builds or verified checkpoint copies. A copy with altered source/advancement state cannot pass. Record the native UI reference immediately at each level.
4. For eight original characters, work only from local private IDs on an isolated copy. Read historical evidence and distinguish RECORDED, DETERMINISTIC, INFERRED, USER_SELECTED, MISSING, CONFLICTING. Do not invent a historical choice. Choose an explicit scenario when history is missing. Build an independent native UI actor and an MCP target with the same decisions, spells and equipment; neither may be the historical actor. The original actor is only read. Do not copy player names into fixtures or commit IDs. Historical fidelity remains separate from scenario parity; matching available recorded documents is not full reconstruction certification.
5. For each UI reference, load scripts/character-qualification-ui-oracle.js in the browser developer console on staging and run captureMcpCharacterOracle("LOCAL_REFERENCE_ID"). Save returned JSON in row.oracle, locally only. This reads the independent UI runtime, not MCP output. The scenario is recorded independently beforehand: decisions.advancements is the expected normalized advancement evidence (source UUID, advancement id/type/level/value, embedded IDs normalized to source UUID), spells is the expected array of {uuid,level,prepared,method}, equipment the expected array of {uuid,quantity,equipped,attuned}. Use actual recorded source identifiers, not localized names. Compare the scenario record to the independent UI and MCP observations; do not generate the scenario by copying the oracle after the fact. The script cannot cryptographically prove the operator used manual UI; retain UI evidence and mutation receipts locally for review.

## Commands

From the exact staging qualification checkout, with a modern Node version supporting the existing worker permission flags:

```sh
npm ci
npm run test:characters:offline
npm run check
umask 077
node scripts/test-character-qualification-live.mjs --template > "$HOME/character-qualification.local.json"
# Fill the private manifest; use git rev-parse HEAD for candidate_sha.
chmod 600 "$HOME/character-qualification.local.json"
# Export FOUNDRY_AUTH securely using the existing dedicated GM Basic credential.
export FOUNDRY_URL=http://127.0.0.1:30001
export FOUNDRY_TEST_WORLD_ID='<exact disposable world ID>'
export FOUNDRY_TEST_WORLD_TITLE='[MCP TEST] Character qualification'
export FOUNDRY_NATIVE_ADVANCEMENT=1 FOUNDRY_NATIVE_WORLD_STAGING=1
export FOUNDRY_TEST_WRITE=yes
export FOUNDRY_TEST_CONFIRM_WORLD_ID="$FOUNDRY_TEST_WORLD_ID"
export FOUNDRY_NATIVE_CATALOGUE_PATH="$HOME/reviewed-catalogue.local.json"
npm run test:characters:staging -- --manifest "$HOME/character-qualification.local.json"
```

The example below is deliberately incomplete and not runnable as a successful test; the template generates exactly 260+8 rows. Use the existing staging service's real configuration (including source catalogue and module allowlist). Never export production credentials. Report is private in a new temporary directory and contains only row keys, status, reason codes, SHA and timings (no actor names/IDs). Exit 0 requires all 268 scoped comparisons PASS; exit 1 otherwise. Missing inputs/comparison => BLOCKED; interrupted remaining rows => NOT_RUN; discrepancy => FAIL. No automatic replay. The full rules certification is still a separate release gate; unknown independent predicates are surfaced as rules_status, not a claim of full legality. Native audit warnings/entitlement shortages block. Exact canonical provenance is required for every embedded item; generated/unmapped or ambiguous items block rather than guess. The runner checks actual canonical source document type/edition and reviewed catalogue, and compares normalized advancements and contents independently of localized names. Duplicate embedded references that cannot be distinguished block. Only current HP/spent resources are intentionally excluded from structural comparison; maxima, prepared counts and capacities are checked. Snapshot/receipt and manual UI provenance remain operator evidence, not automatically verified by this read-only runner.

## Synthetic manifest row excerpt

```json
{
  "key": "fighter-01",
  "class": "fighter",
  "level": 1,
  "target_id": "1111111111111111",
  "reference_id": "2222222222222222",
  "scenario": {
    "decisions": {
      "advancements": [{
        "uuid": "Compendium.synthetic.classes.Item.abcdefghijklmnop",
        "advancements": [{"id":"synthetic","type":"HitPoints","level":1,"value":{"1":"max"}}]
      }]
    },
    "spells": [],
    "equipment": []
  },
  "oracle": null
}
```

Expected status: BLOCKED, because the independent native oracle is absent. Eight R01–R08 rows additionally require historical_id and history.evidence, e.g. [{"key":"asi-8","status":"MISSING"}]. No private data is included. This fixture is illustrative, not official class content.

## Offline vs live

Existing regression commands explicitly include scripts/test-rules-compliance.mjs and scripts/test-native-audit.mjs (#179), scripts/test-native-recovery.mjs, scripts/test-native-resolution.mjs, scripts/test-native-actions.mjs (#181) and completion observer tests, plus the new matrix assertions. Offline CI does not qualify any actual character. This PR only adds tests/recipe; it does not change the production engine, candidate guards or permissions.
