# Agent D — character qualification (issue #210)

## D1 increment
Base: cd55631c90d6c5dedc67c08b800dbe952681ff90 (#217). All existing B spell source changes retained. Completion captures every clone Item; only changed/new Items are readmitted, by asynchronously resolving their exact UUID at the existing DB boundary. Recheck the complete clone after source proof awaits. No alias, relaxed provenance, new write route or rule calculation. Build replays its observed advancement decision transcript before each native completion; recovered answers become explicit on replay. A drift is a refusal, not an automatic retry. This is not a full native persistence or UI equivalence proof; automatic manager steps outside the intercepted transcript, actor-level changes, DB payloads and transaction concurrency remain separate checks.

## First real slot (C + B + E)
Status: BLOCKED pending G1 authorization / G2 native source access. Operator alone provisions a disposable test world with distinct ID, private receipts, no production data writes, independently verified Node 26/Babele and zero boot writes. Do not start a parallel worker. Record candidate SHA, Foundry/dnd5e/module versions, source mode, synthetic account permissions and exact readable 2024 source UUIDs. Start with Fighter, select one species/background/class explicitly; no alias, no invented history. Use the exposed build and advancement tool schemas from the candidate's tools/list. Choose actual offered native option keys and explicit equipment/HP decisions; retain the exact arguments privately.
1. Capture authoritative world/actor and item counts and hashes plus receipt inventory. Run build preview; answer all required decisions and repeat until preview. Verify zero persistent writes (including no new actor/embedded docs).
2. Commit once with the same explicit decisions. If result uncertain, stop, reconcile receipt and persistent state; never retry automatically. Independently create a second synthetic actor through the actual Foundry UI with identical sources, scores and choices.
3. Compare level 1 persisted actors (not merely the tool's preview sheet). Record UUID lineage, native advancement values, feats, attributes, HP, proficiencies, skills, mastery, equipment/wealth, effects, and meaningful native derived fields. Normalize only generated identity/timestamps and remap actual embedded references; no ignoring unexplained mechanical differences.
4. For each of levels 2 and 3, preview next class level, verify zero writes, answer native decisions, commit once, perform the same UI operation. Level 3 explicitly choose offered subclass; compare after each level. Verify level, ownership and denied actions using synthetic non-owner. Then repeat with spellcasters, native spell options, acquisition and preparation, wizard book and pact magic; enforce the four-book policy. Test actual rest/preparation context; do not bypass restrictions.
5. Store evidence locally/private; publish only aggregate PASS/FAIL/BLOCKED/NOT RUN and code. Release the serial worker slot to C. No production deployment.

## Matrix (260 class-level checkpoints)
Each row has twenty distinct sequential checkpoints L01..L20, independently checked against the UI. Every checkpoint is NOT RUN until real evidence exists. Use separate synthetic actors; exact subclass choice, ASI/feat, traits, gear and spell decisions selected from live UI, not generated.
| Class | L01–L20 | Required extra cases |
|---|---|---|
| Artificer | 20 NOT RUN | spells, subclass, native resources |
| Barbarian | 20 NOT RUN | subclass, feats, mastery |
| Bard | 20 NOT RUN | spells, replacement |
| Cleric | 20 NOT RUN | order, spells, preparation |
| Druid | 20 NOT RUN | order, spells, preparation |
| Fighter | 20 NOT RUN | style, mastery, subclass, ASI |
| Monk | 20 NOT RUN | traits, subclass, resources |
| Paladin | 20 NOT RUN | spells, style, preparation |
| Ranger | 20 NOT RUN | spells, mastery, replacement |
| Rogue | 20 NOT RUN | expertise, subclass, caster variant |
| Sorcerer | 20 NOT RUN | spells, replacements, metamagic |
| Warlock | 20 NOT RUN | pact magic, invocations, replacement |
| Wizard | 20 NOT RUN | spellbook, acquisition, preparation |

Additional multiclassing and replacement tests: valid native options and explicit next class level, declined prerequisites/invalid option, repeatable and nonrepeatable feat, item replacement with no selection (no write) and exact offered replacement, insufficient source coverage and permission loss. Test preview/commit drift and lost responses; no replay of uncertain mutations.

## Eight historical comparisons
H01–H08 are private operator identifiers, not invented character records. All eight NOT RUN. For each record separately track legal reconstruction under current 2024 sources; faithful replay of evidenced choices; and missing/ambiguous decisions (including ASI, feats, origin, equipment and spells). Preserve evidence and use explicit user decisions where history is missing; a legal reconstruction is not evidence of historical fidelity. Record per-field differences and sources in private operator storage. No campaign names, IDs, exports or exact choices in Git.

## Remaining
Live parity, native no-advancement origin handling, initial equipment parity, subclass/feat availability, complete spell progression and native rest context, multiclass/replacement parity and all historical/260 checks still require qualification. Offline tests are synthetic and not proof of actual Foundry behavior. No production changes.

## D2 increment
Standalone advancement apply now first runs the same native manager without writes, then repeats the permission/source preflight and replays explicit plus preview-recovered decisions, with the transcript guard at completion. No retry on failure; outer transaction/receipt policy unchanged. Exact native browser alternatives are no longer collapsed by identifier, source ranking or unreviewed correction flags; exact duplicate UUIDs only are deduplicated. Source declarations and B's spell discovery filter apply to presented options, with existing operation-time checks retained. For equipment categories, reject inaccessible, mismatched and unadmitted alternatives individually rather than letting an unrelated candidate abort the entire group. Mandatory linked equipment is not relaxed. Native UI parity and runtime performance are still NOT RUN.

## D3 increment — history
Automatic historical recovery now requires exact embedded source, exact advancement identifier, compatible native step type and explicit value at that level. For ItemChoice/ASI feat, the recorded UUID must also match the actual embedded document source. Unsupported formats or ambiguous records remain decisions; inferred suggestions from names/final sheet or spell inventory are returned but never applied. Explicit current HP policy is labeled separately. "RECORDED" is only evidence of the individual stored choice and is not whole-character historical fidelity. B's spell discovery/source hunks retained; changed only recovery orchestration. No native rest context invented.

## D4 increment — spell plan replay
A valid preview now exposes a non-authorizing fingerprint over exact additions and preparation targets, including class/subclass and native ceiling. Build and standalone spellbook apply compare this with the re-derived plan before writes; generated embedded IDs are mapped only through exact source lineage. Selective changes outside the proven context remain blocked; preview explicitly marks apply_possible:false. This is not a new acquisition/rest proof or a complete incremental caster progression workflow. B's registry source admission remains unchanged.

## G3 executable stream
The existing 268-checkpoint compiler/runner is reused, not replaced. For the first authorized serial slot, set the private manifest's selected_paths to ["fighter"], level_limits to {"fighter":3}, source_mode to "native-declared" and catalogue_revision to null if no catalogue is configured; set candidate_sha and checkout_sha to the exact reviewed integrated commit (descendant of #217). Explicit private plan and exact UI macro choices are still required; none are supplied here. Run the existing scripts/prepare-character-qualification-stream.mjs with the private plan and scripts/test-character-qualification-stream-live.mjs --manifest <private-manifest> --evidence <new-private-directory> under C's authorized isolated staging procedure. Server environment source mode must match; no certified fallback. The full template remains 260+8, with 265 NOT RUN when only three checkpoints are selected. Declared comparison requires independently caller-read exact source identity/type/2024 metadata and four-book spell declarations, not catalogue admission or official equivalence; output explicitly DECLARED_PARITY_* / certification NOT_CLAIMED. Certified default and all runtime/security/receipt/oracle gates remain unchanged. The preview observer must show zero native persistent database calls, and independent actor identities/raw target and reference state must not change. Actual staging still BLOCKED; the offline compiler tests do not constitute G3.
