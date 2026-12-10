# Native First — reproducible server acceptance

All live runs are **pending for PR #177**. Run only on an isolated disposable copy, never against a live campaign. Prior results in NATIVE_FIRST_TEST_MATRIX.md and NATIVE_FIRST_ACCEPTANCE.md are historical, not transferable to a changed SHA/module version. No private actor names, PDFs, credentials or GM content in public reports.

## 0. Preflight and offline checks

Pin MCP commit (approved integration head; if qualifying #178, its exact SHA), agent commit(s) including #49/#50, Foundry 14.371, dnd5e 6.1.0, Plutonium, Babele, correctifs 1.6.2 candidate, OpenCode V2 and provider/model identifier. Record installed manifests, hashes, active modules, world identifier, locale, system settings, editions and test accounts. Compare with production inventory read-only only if authorized. Use a disposable world ID and distinct test identities; assert these before every write, not just loopback. Abort if any human is connected to that test world or if endpoint/credentials map to production. Backup and prove restore of the copy before mutation; disable production destinations and automatic deployment.

Offline checkout commands (run from respective repositories, on staging host or CI):
```sh
git fetch origin integration/native-first-p7
git switch --detach <approved-MCP-SHA>
git rev-parse HEAD
npm ci --ignore-scripts
npm run check
MCP_LOCALE=en npm run check
bash deploy/test-ci-gate.sh
```
For the agent, check out an approved SHA containing #49 and #50, run npm ci, npm test and npm run check:opencode:v2. For private content, run make check and make correctifs-verify; compare installed artifact hash. Do not rebuild over maintained translations. Follow repository deployment instructions only for the isolated instance. Verify native enabled (FOUNDRY_NATIVE_ADVANCEMENT=1), allowlisted modules, separate credentials and worker permissions. Verify disabled native rejects operations before writes on a separate test service. Existing scripts test:foundry-readonly and test:foundry-v14 require their documented environment and disposable-world guard; consult their source before execution.

## 1. Oracle and evidence

For every scenario create two isolated actors/world copies from identical starting snapshots: one operated manually in the actual Foundry UI, one via the MCP with exactly the same choices, UUIDs, level order, equipment, effects, and settings. Record UI decisions and native results, not the legacy MCP. Record raw persisted document data and prepared native sheets before/after, source UUIDs and chosen advancement values. Normalize generated IDs, timestamps, order-insensitive collections and localization via canonical source identity. Do not normalize away mechanics (AC, max/current HP, resources, effects, prepared state, spell origin, prerequisites, choice history). Random rolls: compare formula, modifiers, consumption, effects and bounds; use deterministic recorded inputs if supported, not equality of independent random outcomes. Capture call arguments, status, side effects, actor diff, snapshot ID, sanitized logs, exact SHA, expected/actual, result PASS/FAIL/BLOCKED/NOT RUN. A preview must not persist any actor or chat changes. A PASS requires evidence of the corresponding assertion, not merely HTTP success.

## 2. Eight reference characters

Use anonymized PC1–PC8 from NATIVE_FIRST_ACCEPTANCE.md. Verify actual current levels and sources before testing, as the historical table may be stale. Keep originals immutable. Export their recorded choices, list what is proven vs inferred/missing, and obtain explicit player choices for 2014 replacement, missing history or order. Where no answer exists, use a separately labeled reproducible candidate scenario or mark historical fidelity BLOCKED. No auto-fill or certification of unknown history.
For each actor: search canonical 2024 sources; build_actor preview with explicit base scores, source UUIDs, choices_from only for evidence; answer native decision_required steps; review all recovered entries; commit to new test actor; progress_actor level-by-level in explicit class order; complete_actor; equip explicit inventory; validate_actor; compare against manual native reference and separately against original. Record differences and reason. Negative fixtures: two origin feats competing for one choice; repeated Skilled from species/background; duplicated skill grant; 2014 subclass or background; missing ASI; invalid choice. Eight legal scenarios and eight historically exact reconstructions are different deliverables.

## 3. Class and multiclass matrix

For Barbarian, Bard, Cleric, Druid, Fighter, Monk, Paladin, Ranger, Rogue, Sorcerer, Warlock, Wizard, test every level 1–20 (240 level checkpoints), with at least one 2024 subclass each, plus generated and manually corrected subclasses. Use manual native oracle and document class-specific choices at each transition. Validate HP, ability increases, level caps, features/scales, proficiency, mastery, resources, class spell list, spellbook, prepared count, always-prepared/granted spell origins, Pact Magic and Mystic Arcanum. Test legal replacement choices at level-up and illegal options. Add separate Artificer 1–20 (20 checkpoints) with 2024 source and at least one subclass; test half-caster slot progression, prepared spells, replicated magic item choices and subclass activities; if data is missing, mark BLOCKED and route to content owner. No fallback to 2014 Artificer.
Multiclass: martial/martial, two full casters, full + half caster, Pact Magic + spellcasting, Artificer + caster, three-class build. Test both entry orders, proficiency grants, shared vs per-class spells, Extra Attack, prerequisites (valid/invalid), level cap, repeated choices. Failed prerequisites must not mutate; verify strict official rules separately if UI allows illegal choices.

## 4. Gameplay and world

Exercise roll/check (skill, save, tool, initiative, advantage, disadvantage, effects), item attack, versatile, upcast, save spell, critical, heal, resistance/vulnerability/immunity, temp HP, concentration, damage proposal confirmation, nonowned target save, self effects, short/long rest incl hit dice, death saves, resources, exhaustion. Verify roll visibility and chat recipients. Test multiple activities, enchant, summon, transform, templates, starting equipment, replacement and cancellation: known unsupported must be explicit, bounded and non-mutating; required functionality stays BLOCKED until supported. For world operations, compare native Combat turns/initiative, RollTable, Cards, Playlist, Scene, CRUD, imports and Cast cache once migrated. No legacy implementation counts as native coverage.

## 5. Permissions, concurrency, restoration

Use individual GM, assistant GM, player owner, observer, limited and no-access accounts. Check discovery AND direct calls in focused, maintenance, legacy discovery profile; shared GM player audience must expose only rules. Attempt hidden token, off-scene token, secret journal/pack, unauthorized choices_from, unauthorized mutation, snapshot read/restore, generic CRUD bypass, stale/retired tool, invalid engine flag, arbitrary input. Check no disclosure in errors, chat, pages, logs or AI messages. Revoke ownership mid-flow, rotate credentials, change users; test worker cache cannot cross identity. Test native disabled with no snapshots/writes.

For #178, follow the mandatory [transaction safety supplement](NATIVE_FIRST_TRANSACTION_SAFETY.md). Compare pre/post observations of concurrent same-process native and raw writes against sequential native reference. Include overlapping browser edits, separate services, role changes, queue saturation, worker crash, lost acknowledgement, restart, cancellation and reconnection. Test durable receipts, preservation of uncertain snapshots, and no new mutation until operator reconciliation. `snapshots.restore` is advisory with `dry_run=true`; actual online restoration must be refused with zero writes, even when the observed state matches. Verify exact isolated backup recovery independently; a safe general actor-level online restore remains BLOCKED until an atomic server mechanism is proven. No deletion of original actors.

## 6. Agent and real model

On the disposable environment only, set FOUNDRY_MCP_URL, E2E_GM_USER/PASSWORD and E2E_PLAYER_USER/PASSWORD via protected environment, never command-line literals or logs. Verify world identity and endpoint yourself first. Run `npm run e2e:native` from the agent checkout containing #49; optional E2E_RESTART_CMD only after verifying it targets the disposable service. This harness exercises HTTP/tools; it is not proof of actual model behavior.
Run actual OpenCode V2 with selected real model for both personal player and GM: rules question requiring 2024 citation, read own actor, forbidden actor/GM rules request, build/level with explicit decisions, native use and damage confirmation, uncertain commit handling, long request, interruption, private response. Save sanitized trace of tool discovery/calls, evidence citations, response privacy and side effects. Include a difficult task and refusal to invent historical choices. Confirm exact actor/item in edit test (not first arbitrary item), compare result.identical on self comparison, and verify cleanup, not only lack of protocol error. Use maintenance only for authorized test fixture setup/cleanup; do not elevate player profile.

## 7. Release gate

Report each case with ID, exact versions and SHA, manual oracle evidence, actual evidence, discrepancy, status and owner. PASS requires complete evidence; FAIL is a discrepancy; BLOCKED means missing content/decision/capability; NOT RUN means no execution. All security, data integrity, no-fallback and strict-2024 gates must pass; required functionality not covered remains a release blocker. Historic exactness cannot be certified without source evidence. Review all cross-repo PRs, pin tested artifacts, retain rollback bundle, request explicit authorization before merging or deploying. No production action from this plan.


For combined candidate #182/#56, apply the additional [consolidated recipe](NATIVE_FIRST_CANDIDATE_SERVER_RECIPE.md). All new cases are NOT RUN until real evidence exists.
