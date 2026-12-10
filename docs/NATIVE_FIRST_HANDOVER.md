# Native First — integration handover (2026-12-09)

**Status: draft, no deployment authorization.** The purpose is to let AI use Foundry, not reproduce it. This document contains no campaign data, credentials, private book text or production topology. See [server acceptance](NATIVE_FIRST_SERVER_RECIPE.md) and [migration](NATIVE_FIRST_MIGRATION.md).

## Reproducible baseline

- MCP main: `c83a2153069d499367acb93d51537299e3dafffc`; #173 head: `31dd775527f3d457980cde4faee26dc2e577fd61`.
- Integration branch `integration/native-first-p7`, [draft PR #177](https://github.com/Gabin-CC/foundry-vtt-mcp-server/pull/177). Initial merge `1c2c6c3eb256a86cff6ef32b960485df7edd46e0`; both parents retained. Main and #173 remain untouched.
- #174/#175 already ancestors of #173. #176 contributes the exact native driver, recovery and recovery test blobs from main plus the resolved README hunk. The four paths were checked against the three-way merge base.
- Initial merge GitHub Actions push run 48408513809 and PR run 48408553627 succeeded; later commits require their own CI. CI is mocked/static, not live Foundry evidence.
- Agent main `fd9aaab4094f6cacae2480834d0442685a805961`; #49 (E2E) `c4d8574608322b2906c0fadc42343871262288a7`; #50 (single engine) `3e56a40ce2f049344c2b6fed676bef289a539f97`. #50 reports 15/15 staging checks on #173 plus reconnect: prior report, not this integration's certification.
- Content: 1.6.2 candidate, 1.6.0 production reported, not independently verified. Pin exact installed module manifest and artifact hashes before staging. Private sources stay private.
- Dispatcher follow-up `58824a5f0c14a6caf24b3e49227e2cb2ebfd6050`: retired tool calls are protocol errors in every applicable profile, before Foundry access; initialization instructions distinguish native checks from full legality and forbid retrying uncertain commits.

## Ownership and dependencies

Branch new MCP tasks from the **exact integration SHA supplied by the integrator**, not main or #173. PRs target integration/native-first-p7 until an authorized merge. Existing work may be cherry-picked after inspecting conflicts. Agent and content PRs stay in their own repositories. Integrator owns tool schemas, descriptions, profiles, dispatcher, worker IPC, session/queue lifecycle, shared snapshots, migration and cross-repo release order. Never edit these concurrently without an agreed patch.

| Stream | Owns (proposed boundary) | Depends on | Delivers / integration gate |
|---|---|---|---|
| A — 2024 legality | New native-data policy/diagnostic module and fixtures; no stat calculators | Prepared actor, source provenance and advancements; content stream | Typed diagnostics for multiclass prerequisites, source edition, equipment, preparation timing, choice audit; explicit official-rule evidence |
| B — world APIs | Domain modules for Combat, RollTable, Cards, Playlist, Document CRUD, import, native permission adapters | Worker typed operations and caller identity; integrator registers operations | Native parity fixtures, visibility, rollback; no generic eval |
| C — complex advancement/activity | native-client/advancement-driver.mjs, recovery.mjs, build.mjs, spellbook.mjs, actions.mjs (coordinate B on actions) | Native option model, content data, A for rules gates | Replacement, starting equipment, activity decisions; no inferred historical certification |
| D — AI agent | Agent repository; AGENTS.md, discovery, model tests, prompts, E2E scripts | Integration contract, #49 before/alongside #50 | Real-model MJ and player tests, safe retry/decision loops, fresh discovery, no retired options |
| E — compendiums/translations | Private content workspace, generators, packs, translations, native UUID/replacement metadata | Correct installed system and source versions; feedback from A/C | Verified native advancements, origin feats, Artificer and activities; no runtime synthetic items |

B/C must agree on separate action modules or submit typed operations to the integrator. A should return diagnostics, not mutate actors. E owns corrected content, not copied game mechanics. No public fixtures containing private content. Suggested order: pin base → A/B/C/E in parallel → integrator registers contracts and tests → D aligns discovery → staging with matching versions → explicit release authorization. #49 may be reviewed independently (harness), #50 must not be deployed against the old contract. Never merge #173 separately after #177.

## Contract

- 48 registered tools; focused player 22, focused GM 41, full maintenance 48 (as asserted by test-tool-dispatch). The **legacy profile name is a discovery profile, not a legacy engine**.
- Native-only 13: advance, progress_actor, build_actor, complete_actor, actor_sheet, validate_actor, compare_actors, edit_actor, roll, check, rest, use_item, apply_damage. Require FOUNDRY_NATIVE_ADVANCEMENT=1; disabled returns explicit error. No engine argument or fallback.
- Retired five: multiclass_actor → progress_actor/class_source; rebuild_actor → build/progress/choices_from + compare_actors; advancement_blueprint and migration_blueprint_2024 → typed native choices + explicit source decisions; diagnose_2024_sources → data/provenance checks, not a runtime spell parser.
- Use explicit source UUID, actor/item identifiers, typed native step keys and choices; preserve existing response aliases unless versioned. Preview/decision_required is not committed; do not infer missing history, and distinguish recorded recovery from proposed reconstruction. #176 still chooses an unrecorded feat in some cases (general before origin, and ordered surplus choices); legal candidate ≠ evidence of original choice. Strict reconstruction must solicit explicit confirmation for ambiguous recovery.
- Session-bound worker only, separate from restricted MCP session. Permissions must be enforced both before dispatch and by native Foundry, not by prompting. Shared GM credentials with player audience are rules-only. Worker allowlist, Node permissions, no arbitrary JS, no Chromium by default. Keep rules retrieval, privacy, snapshots, transport, orchestration, metrics, provenance, paging outside rules computation.
- Errors after a possible write are uncertain, not a retry signal. Inspect the actor, chat, snapshot and server log before any further mutation. No automatic replay after ambiguous commit.

## Regression register and release blockers

| Area | Classification | Remaining work / owner |
|---|---|---|
| Derived HP/AC/slots/resources, rolls, rests, damage | Delete duplicated calculators; native output is reference | C: parity on manual native fixture; never compare against old calculator as oracle |
| Multiclass prerequisites (ability 13), strict source edition and audited historical choices | Lost rule gates, not redundant mechanics | A: use official 2024 evidence + native data. Do not silently legalize forbidden multiclass or 2014 source. Release blocker |
| validate_actor | Reduced read-only scope: native warnings, prepared max, owed spells; status passed_native_checks is not certification | A: audit recorded advancement coverage, legality and unverified fields. Old certification scripts deleted; replace with native parity tests |
| edit_actor | Removed proficiency/equipment conflict checks, timing/swap rules; prep cap remains | A/C: distinguish proficiency consequences from true rules prohibitions, timing/one-swap as applicable |
| Starting equipment and replacements | Native feature not mapped; give_loot workaround is not automatic starting equipment | C/B: native choices, resources, purchases, swaps; do not fake outcomes |
| Complex activities | Dialog/canvas-dependent enchant, summon, transform, teleport, order, multi-activity cast; templates not placed | C: explicit typed choices or unsupported, never hang |
| Content | Some importer-only docs lack native advancements; correctifs 1.6.2 includes native Human/Versatile, Artificer data exists but options/activities need coverage | E: correct native data, resolve duplicates; no runtime synthesis |
| Native world lifecycle | roll_table/cards/gm_combat/gm_music still MCP implementations; CRUD, imports, Cast cache, scrolls and translation/unit paths are partly nonnative | B/E: native APIs, with permission parity; not new D&D calculators |
| Snapshots / concurrency | PR #178 serializes complete MCP calls, re-reads in the transaction, persists receipts before native/raw writes and preserves uncertain evidence. Online restore refused; use_item/apply_damage/build still lack full actor snapshots. | Integrator: live validation of receipts/ack contracts, external-writer races, session changes and recovery on isolated copy. No release while external atomic restoration and required recovery coverage remain unqualified |
| Worker session | one worker per service, keyed by user, idle/max age; reconnect policy and same-user session rotation need proof | Integrator: no ambiguous retries, separate sessions, cancellation, stale worker; test with real users |
| Agent | #49 harness is not a real-model test; loopback alone does not prove staging; #50 result not for #177 | D: assert disposable world identity, exact target, permission and effects, actual provider/tool calls, no secret logs |
| Documentation | historical test matrix references module 1.3.0; acceptance older than 1.6.2; audit roadmap has legacy comparison language | Integrator: preserve historical evidence but do not claim it applies to this SHA; use new recipe |

No certification or deployment from this handover alone. CI green means code passes its automated checks, not that Foundry behavior is correct. Native execution also does not by itself guarantee strict D&D 2024 legality. Historical unknowns remain unknown.

## Integration follow-up — PR #178

[PR #178](https://github.com/Gabin-CC/foundry-vtt-mcp-server/pull/178), branch `integration/native-first-transactions`, starts at `40343975a4ec8db22a0c2712b3d19aa07f051ebd` and targets `integration/native-first-p7`. Do not merge main. The code changes are integration-only; inventory and proposal edits are confined to snapshot/receipt lifecycle, not game rules. Other agents continue from the common branch until the integrator explicitly updates it.

- [Transaction safety and server supplement](NATIVE_FIRST_TRANSACTION_SAFETY.md): actual guarantees, operational recovery, staging cases and known limitations.
- [P7 review register](NATIVE_FIRST_P7_REVIEW.md): all 107 changed paths, retired checks and ownership. Automated/static audit is not proof of parity.
- Contract for D: `snapshots.restore` requires `dry_run=true` (advisory only); do not suggest generic writes as rollback. An uncertain receipt is a stop condition; operator reconciliation is required. Do not retry mutating requests automatically.
- A/C/E: retain explicit rule/provenance/historical diagnostics as described in the review register; native UI acceptance alone is not certification.
- B: all new mutation transports must execute within the dispatcher transaction and durable receipt envelope. Do not add detached writes or parallel raw writes inside one request; native lifecycle still belongs to Foundry.


## Combined candidate (2026-12-10)
See [consolidated candidate handover](NATIVE_FIRST_CANDIDATE_HANDOVER.md) and [consolidated server recipe](NATIVE_FIRST_CANDIDATE_SERVER_RECIPE.md). Draft MCP #182 and Agent #56; no live qualification.
