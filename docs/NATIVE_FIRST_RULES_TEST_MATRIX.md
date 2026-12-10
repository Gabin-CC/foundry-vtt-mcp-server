# Native First — rules compliance test matrix

Status: automated fixtures in scripts/test-rules-compliance.mjs, included by scripts/test-native-audit.mjs in npm run check. Run independently with node --test scripts/test-rules-compliance.mjs. Fixtures are synthetic, not a real Foundry test. Every real-world row remains NOT RUN until server evidence exists. Integration tests assert exact statuses/codes and persisted before/after state, not just absence of exceptions.

| ID | Positive / negative | Offline evidence | Required real recipe |
|---|---|---|---|
| M01 | Fighter STR or DEX 13; Paladin STR and CHA 13 | predicate | both class entry directions |
| M02 | Third existing class misses primary threshold | predicate | verify no class/item mutation |
| M03 | level 19→20 vs 20→21 | predicate | advance and progress_actor preview/apply |
| M04 | missing edition, score or primary metadata | predicate | unknown and no write; actor with temporary effect crossing threshold |
| M05 | Artificer INT 13, INT 12; both orders | synthetic metadata | exact 2024 Artificer class UUID, official entry/secondary proficiencies and data |
| M06 | initial class no prerequisite; existing-class gain | predicate | blank actor, initial vs secondary grants, class level/subclass timing |
| P01 | exact UUID and reviewed book/edition | predicate | approved native document and import |
| P02 | same ID in wrong pack; malformed UUID; ambiguous source | predicate/adapter | no fallback, caller scope |
| P03 | 2014 item passed off as 2024 | predicate + old-pack native evidence fixture | compare canonical source not just self-declaration |
| P04 | unknown edition or unreviewed content | predicate | 2024 technical conversion without evidence |
| P05 | reviewed correction vs unverified lineage | predicate | exact original UUID, version, maintained correction, content review |
| P06 | allowed spell books, WoW excluded, no policy leakage to feats | predicate | agent 6 canonical mapping and catalogue audit |
| F01 | native level/item prereq true/false/unknown | native Map mock | feat choices before commit, correct acquisition level |
| F02 | reviewed ability prerequisite below/at threshold | predicate | feat at actual decision point with official rule proof |
| F03 | repeatable feat, non-repeatable duplicate, cross-UUID aliases | predicate (canonicalCount input) | repeatable conditions incl Magic Initiate list restriction; exact alias mapping |
| F04 | legal increase, exceeds cap, epic exception | predicate (per-ability only) | native ASI points/pool, historic values and feat increments |
| F05 | origin/general/style/epic category restriction | predicate | native allowed category plus reviewed rule |
| F06 | unknown prerequisites | predicate | no certification; official source query |
| A01 | required feature present vs missing | predicate + native evidence fixture (recorded, missing, stale) | canonical native ItemGrant and embedded lineage |
| A02 | incomplete recorded advancement vs absent proof | predicate + native record-presence fixture | Trait, ASI, ItemChoice and Subclass step at actual level |
| A03 | importer-only content lacks expected grant | not wired | mark source defect, Agent 6, no synthesized feature |
| A04 | missing/forged/future record, optional vs mandatory | not wired | compare canonical config and actual advancement values |
| H01 | RECORDED/DETERMINISTIC versus missing | predicate | source actor exact value references |
| H02 | INFERRED/CONFLICTING | predicate | same names/traits or multiple possible histories |
| H03 | USER_SELECTED new decision | predicate | user selects explicitly, legal scenario not historical proof |
| H04 | eight characters, structural equality vs legal and historical coverage | not wired | run isolated NATIVE_FIRST_SERVER_RECIPE, record both separately |
| S01 | list member and eligible level vs wrong class/level | predicate | registry and native per-class model; shared slots insufficient |
| S02 | subclass/feat-granted spell exemption | predicate for verified grant | exact grant lineage and prep exception |
| S03 | prep exceeds native maximum | predicate/native audit | prepared counts include only relevant class |
| S04 | Wizard book, Warlock Pact/Mystic Arcanum, Eldritch Knight, Arcane Trickster, Artificer | not wired | native lists and official evidence, cantrip/replacement details |
| S05 | replacement on allowed rest/level trigger | predicate | rest state and exact allowed number |
| S06 | no rest / too many swaps / unknown trigger | predicate | edit_actor no mutation on refusal |
| S07 | always prepared spell and rest-specific choice | not wired | do not treat as ordinary prep |
| E01 | untrained equipment allowed, native penalties | predicate for known evidence | roll/attack and armor training restrictions, shield + two-handed context |
| E02 | conditions forbid spellcasting or activity | not wired | test real activity and native consequence; GM context |
| E03 | rest timing/resource unavailable | not wired | compare native manual result and eligibility |
| N01 | HP, AC, proficiency, slots, effects, rest calculations | existing native tests; no compliance recalculation | manual native parity, all classes |
| X01 | validation read-only and refusals do not mutate | mock adapter | compare actor/embedded docs, chat/resources before/after |
| X02 | owner vs observer, inaccessible canonical source | mock adapters (preflight and evidence) | user identity; no disclosure; direct calls and revocation |
| X03 | combined #178 transactions and concurrent browser edit | not run | inspect receipts/snapshots, refusal and race behavior |

Run on disposable world with Foundry 14.371, dnd5e 6.1.0, installed module versions, exact Git SHA. Use individual GM/player credentials; no production endpoint. Capture native UI oracle, canonical UUID/version, exact data before/after, request/diagnostics and source evidence. Report PASS/FAIL/BLOCKED/NOT RUN for each row; no blanket pass. A missing canonical source, rest proof or choice history is BLOCKED, never inferred. For official checks unavailable publicly, use server rules_search and rules_read_page for PHB 2024 Creating a Character/Feats/individual class, Forge of the Artificer class introduction/multiclass, Arcana Unleashed and Forgotten Realms spell entries, record book/page and evidence without publishing text. Extend server recipe rather than overwrite integration docs.


## Second increment update

See [current implementation, test matrix, catalogue and integration gates](NATIVE_FIRST_RULES_SECOND_INCREMENT.md) and [additional legacy guard review](NATIVE_FIRST_RULES_GUARDS.md). These supplement and supersede outdated first-increment implementation status; no live-server certification is implied.
