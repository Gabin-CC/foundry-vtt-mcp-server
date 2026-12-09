# Native First — P0 audit inventory

> **Status:** reviewed 2026-12-07. Code references are to `fd89cc3`; the statuses of §1.2, §2.5 and §6
> are updated for the fixes merged since (#155 persistent worker, #156 target visibility, #157 worker hardening).
> **2026-12-09 (P7): the legacy engine is retired.** The inventory below is kept as the historical P0 baseline; the
> current state of every tool and of the §7 list is in [§8](#8-status-after-the-retirement-of-the-legacy-engine-p7).
> **Principle under audit:** give the AI the ability to **use** Foundry, not to **reproduce** Foundry.
> Every business mechanism (advancement, HP, AC, spell slots, rests, damage, rolls…) should be
> executed by Foundry core, the dnd5e system or an installed module — not re-implemented in the MCP.

## 0. Scope, method and conventions

- **MCP server** `foundry-vtt-mcp-server` at `fd89cc3` (`main`, includes the experimental native
  advancement engine merged in #154). All 53 tools, the dispatcher and every module under `src/` were
  read. `native-client/` and `src/native-advancement.mjs` were skimmed and classified (they are reviewed
  in detail elsewhere).
- **Agent** `foundry-ai-agent` at `cfea36d`: `AGENTS.md`, `opencode.json`, `lib/`, `docs/`.
- **Reference engine:** dnd5e 6.1.0 sources (prefix `dnd5e:` = `module/…`) and the Foundry v14 client
  bundle cached by the runtime proof of concept (prefix `core:` = `scripts/foundry.mjs`). Foundry is
  proprietary: only class/method names are cited; `core` line numbers are for orientation only and no
  code is reproduced here.
- Paths without a prefix are relative to `foundry-vtt-mcp-server/src/`. `L` = line.
- **Facts reused, not re-proved:** an unmodified Foundry v14 client + dnd5e 6.1.0 + modules boots in
  Node/jsdom and runs the real dnd5e `AdvancementManager` (decisions fed programmatically, preview then
  commit; ~12 s boot; ~0.7–1 GB RSS). The Foundry server only persists documents; no dnd5e logic runs
  server-side; derived data is computed client-side.
- **What "native" means.** Writing documents through the `modifyDocument` socket is *persistence*, not
  execution. System DataModel validation/migration, derived data (`prepareData`) and document lifecycle
  handlers (`_preCreate`, `_onCreate`, `_onUpdate`, `onUpdateHP`…) only run in Foundry clients, and their
  "originating user" branches only run in the client that issued the operation. A tool that computes
  HP/AC/slots/DCs/modifiers itself is **DUPLICATED** even when its output is correct.
- No D&D book text, no player or character names, no secrets and no Foundry code are included.

### Classification legend

| Class | Meaning |
|---|---|
| NATIVE | Already executes Foundry core / dnd5e / module code (or emits the exact native protocol event). |
| WRAPPER | Legitimate adaptation around native data or APIs (I/O shaping, transport, guards). May still use a raw executor to swap for the native one. |
| DUPLICATED | Reproduces (fully or partially) a feature that Foundry, dnd5e or an installed module provides. |
| MCP SPECIFIC | MCP-only capability to keep (protocol, paging, snapshots, rules corpus, guardrails, policy). |
| GAP | Needed behaviour not covered by Foundry/dnd5e/installed modules. Keep, but run it on native data. |
| UNKNOWN | Needs investigation before deciding (listed in §6). |

Migration verbs: **keep** · **wrap native** · **replace by native client call** · **delete after migration**.

---

## 1. Summary

### 1.1 Counts by classification

| Classification | MCP tools (53) | Internal modules / function groups (67) |
|---|---:|---:|
| NATIVE | 2 | 2 |
| WRAPPER | 15 | 7 |
| DUPLICATED | **22** | **33** |
| MCP SPECIFIC | 9 | 15 |
| GAP | 5 | 10 |
| UNKNOWN | 0 | 0 |
| **Cross-cutting open questions (UNKNOWN, §6)** | | **8** |
| **Agent-instruction items (§5)** | 21 (12 engine-owned, 4 gap policies, 4 MCP policies, 1 test artefact) | |

`advance` was counted DUPLICATED because its default engine was the MCP re-implementation; its
`engine: "native"` branch was NATIVE. Since P7 it has only the native path; §8 gives the current state of the tools counted here.

### 1.2 Headline findings

1. **22 of 53 tools compute dnd5e mechanics themselves**, including every player-facing game action
   (`roll`, `check`, `use_item`, `apply_damage`, `rest`) and every character-progression tool.
2. **Shared calculators fan out:** `slotMax` is used by 9 modules, `sheet` by 5, `fetchUuid` by 12,
   `sanitizeItemData` by 10, `spellLists` by 6. A native "prepared actor" read model removes most of the
   duplicated arithmetic at once.
3. **MCP writes bypass the dnd5e client lifecycle** (details §2.1): cached Cast spells, spell
   `sourceItem`/`method`, original class, bloodied/downed/prone status and concentration checks on
   damage, encumbrance/exhaustion effects — each re-implemented or simply missing.
4. **Data-shape drift is already visible:** the MCP reads and writes the legacy `system.sourceClass` in
   11 files, while dnd5e 6.1 stores `system.sourceItem` (`class:<identifier>`). Spells created by a
   dnd5e 6.1 client are likely invisible to MCP class-scoped counts (needs a parity test).
5. **Information exposure:** `use_item`/`apply_damage` resolve targets through the unfiltered session,
   so hidden tokens can be found by name/ID and target AC/HP/save/resistance outcomes are returned to
   players, bypassing dnd5e `attackRollVisibility` / `challengeVisibility`. **Fixed in #156:** players
   target like in Foundry and read results through those settings.
6. **The native path exists and uses the right identity** (the caller's own Foundry session, native
   permission checks), but it boots one worker per call behind a global lock and executes all installed
   module code with Node privileges (§2.5, §6). **Mitigated:** #155 keeps one client per user (under
   1 s per call after boot); #157 runs only allowlisted modules under the Node permission model.

---

## 2. Cross-cutting findings

### 2.1 dnd5e client lifecycle skipped by raw `modifyDocument` writes

| Native handler | Location | Effect for a client write | What the MCP does instead | Affected tools |
|---|---|---|---|---|
| `Item5e#_preCreate` | dnd5e:documents/item.mjs:1141 | derives `system.identifier`; group restrictions | nothing | create_documents, add_from_compendium, give_loot, advance (legacy) |
| `Item5e#_onCreate` → `ActivitiesTemplate#onCreateActivities` | dnd5e:documents/item.mjs:1156; dnd5e:data/item/templates/activities.mjs:407 | creates cached spell copies for Cast activities (originating user only) | re-implemented in `cast.mjs:56` (polls 4 × 2 s for a same-user browser, then dedupes) | advance, add_from_compendium |
| `SpellData#_preCreate` | dnd5e:data/item/spell.mjs:809 | default `prepared`, `sourceItem` and `method` for class spells | writes legacy `sourceClass` (`advancement.mjs:808`, `spells.mjs:254`, `class-spell-access.mjs:75`) | advance, build/multiclass spells, complete_actor |
| `ClassData#_onCreate` / `_preUpdate` / `_onDelete` | dnd5e:data/item/class.mjs:288 / 306 / 335 | assigns original class, sets spellcasting ability; clamps class/character level to `CONFIG.DND5E.maxLevel` | sets `details.originalClass` itself (`tools/advancement.mjs:163-166`); own level checks | advance, delete_documents |
| `AttributesFields.onUpdateHP` | dnd5e:data/actor/templates/attributes.mjs:685 | bloodied/downed status, fall prone, concentration challenge (`Actor5e#challengeConcentration` dnd5e:documents/actor/actor.mjs:1242, DC `getConcentrationDC` :551), damage/heal hooks | none | apply_damage, rest, use_item, update_documents |
| `Actor5e#_preUpdate` / `_onUpdate` / `_onUpdateExhaustion` | dnd5e:documents/actor/actor.mjs:3477 / 3489 / 3681 | encumbrance and exhaustion effect sync | none | rest (exhaustion −1), update_documents |
| `ActiveEffect5e#_preCreate` / `_onCreateOperation` | dnd5e:documents/active-effect.mjs:749 / 778 | origin and duration normalisation; originating user collects enchantment riders and prompts concentration end | hand-built enchantment and rider copies (`tools/compendium.mjs:163-217`); hand-built effect copies (`targets.mjs:158`) | add_from_compendium (enchant), apply_damage (effects) |
| `ChatMessage5e#_preCreate` | dnd5e:documents/chat-message.mjs:645 | popout flag; initiative roll → `check` message type | hand-built cards | roll, check, use_item, rest |
| `Combat5e` overrides and turn events | dnd5e:documents/combat.mjs:21 / 30 / 131 / 139 / 147; core `Combat#_manageTurnEvents` L52575 (active GM only) | encounter/turn/round use recovery, hooks | own turn arithmetic | gm_combat |

Note: if the same Foundry user also has a browser open, that browser *is* an originating-user client for
MCP writes (`userId === game.user.id`), so some handlers do run there — racing the MCP (hence the
`cast.mjs` dedupe). Options that only the issuing client sets (e.g. the HP snapshot stored by
`_preUpdate`) are still missing, so the concentration challenge never fires for MCP HP writes.

### 2.2 Data-shape drift

- **`system.sourceClass` → `system.sourceItem`** (dnd5e:data/item/spell.mjs:57; client migration
  :420-427). The MCP reads/writes `sourceClass` in `spells.mjs` (L39, 79, 139, 171, 185, 229, 254+),
  `actor-validate.mjs`, `class-spell-access.mjs:75`, `actor-edit.mjs`, `actor-build.mjs`,
  `actor-multiclass-spells.mjs`, `advancement.mjs:808`, `choice-recovery-2024.mjs`,
  `character-certification.mjs`, `tools/character-build.mjs:123`, `tools/character-progress.mjs:215`.
  Raw socket reads see unmigrated source data; a dnd5e 6.1 client never writes `sourceClass`.
- **Legacy `system.preparation.mode`** → `method`/`prepared`: normalised by hand
  (`advancement.mjs:755`) instead of by the dnd5e DataModel.
- **Invalid embedded IDs:** the v14 client rejects a whole item with one invalid ID (header of
  `repair.mjs`); the MCP can persist data a client would refuse, and compensates with
  `sanitizeItemData` / `gm_check_ids`.

### 2.3 World settings ignored by MCP calculators

dnd5e:settings.mjs — `rulesVersion` (L101; only read for legacy species, `advancement.mjs:519`),
`criticalDamageModifiers` (L519), `criticalDamageMaxDice` (L528), `restVariant` (L686),
`attackRollVisibility` (L720), `bloodied` (L734), `challengeVisibility` (L748), and
`disableConcentration` (read in dnd5e:data/actor/templates/attributes.mjs:704).

### 2.4 Rule drift found by reading (each needs a parity test)

- **Multiclass slot rounding:** the MCP floors 2014 half/third casters when several classes cast
  (`dnd5e.mjs:249-253`); dnd5e 6.1 config marks half-casters `roundUp`
  (dnd5e:config.mjs:3243-3244, applied by `SpellcastingModel#computeProgression`
  dnd5e:data/spellcasting/spellcasting-model.mjs:225).
- **Critical damage:** regex doubling of every dice term (`dnd5e.mjs:691`) vs `DamageRoll` critical
  handling and the two critical-damage settings.
- **HP gain on level-up:** delta of an MCP-computed maximum (`tools/advancement.mjs:185-189`) vs
  `HitPointsAdvancement#apply` (dnd5e:documents/advancement/hit-points.mjs:167).
- **Armor Class:** fixed formula set (`dnd5e.mjs:196-214`) vs `AttributesFields.prepareArmorClass`
  (dnd5e:data/actor/templates/attributes.mjs:271) incl. custom formulas, effects and
  `_preparationWarnings`.
- **Active effects:** simplified mode arithmetic on raw data (`dnd5e.mjs:97-129`) vs
  `Actor5e#applyActiveEffects(phase)` (dnd5e:documents/actor/actor.mjs:392; core `Actor#applyActiveEffects`
  L47759) incl. phases, suppression, statuses, enchantments and module behaviour.
- **Roll data:** `actorRollData` (`uses.mjs:35`) vs `Actor5e#getRollData` (actor.mjs:590).

### 2.5 Security model: current vs native

- **Current:** each MCP request logs into Foundry with the caller's own credentials
  (`http-server.mjs`, `http-session.mjs`, `foundry.mjs:38`). Writes are authorised by the Foundry server
  for that user. Reads are not filtered by the server (it ships the world to every client), so the MCP
  re-implements client-side visibility (`access.mjs`) — a security boundary built on duplicated logic.
- **Exposure:** `tool-dispatch.mjs:106-109` passes the unfiltered session to `use_item` / `apply_damage`
  target resolution (`targets.mjs:34`, `tools/combat.mjs:38, 42-43`); see §1.2.5.
- **Native path** (`native-advancement.mjs:6-51`, `native-client/run.mjs:3-39`): reuses the caller's
  session cookie, verifies `game.user.id`, checks `actor.canUserModify(user, "update")` (core L15043) and
  `source.testUserPermission(user, "OBSERVER")` natively — the right identity model. New risks:
  (a) the worker executes every system/module script served by the Foundry origin with Node privileges
  (`native-client/foundry-client.mjs:33-43`); the environment is stripped to `PATH`/`LANG`, but the host
  filesystem and network remain reachable; (b) a same-user browser and the worker are both
  originating-user clients (double side effects); (c) a GM or assistant-GM caller boots a GM client that
  may become `game.users.activeGM` (core L47308) while it runs; (d) one global lock
  (`native-advancement.mjs:22`) serialises all native operations; (e) `disableAdvancements` is
  overridden for the worker only (`native-client/advancement-driver.mjs:42`) — a deliberate policy that
  must stay scoped.
- **Status after #155–#157:** (a) allowlisted modules only (translations by default) and Node permission
  model (read-only access to the client directory, no writes, no processes); (b)/(c) automation, socket
  and UI modules no longer run in the worker; core turn events of a GM worker remain a residual risk
  while it is alive (idle stop 2 min); (d) one worker per user, reused between calls.

---

## 3. Tool inventory (53 tools)

Columns: **Code** (file:function, lines) · **Behaviour** · **Native equivalent** · **Deps** (technical
dependencies) · **Security** · **Migration** · **Parity test** · **Class**.

### 3.1 World, documents, snapshots (8)

| Tool | Code | Behaviour | Native equivalent | Deps | Security | Migration | Parity test | Class |
|---|---|---|---|---|---|---|---|---|
| `world_info` | `tools/documents.mjs:13` runDocuments; join data `foundry.mjs:57` | World id/title/system/core version, connected account and role, user list (id, name, role, character) | `game.world`, `game.user`, `game.users` (`User#role`, `User#character`) | socket `getJoinData`, `get User`; `access.mjs` public user fields | Players get public user fields only (`access.mjs:33, 111`) | keep (read native collections once a runtime exists) | Per role, output equals projection of `game.users` | WRAPPER |
| `list_documents` | `tools/documents.mjs:19-62`; `access.mjs:151` restrictedSession; `chat-history.mjs`; chat cache `foundry.mjs:96-143` | List a type (world, pack, embedded) with filters, stable cursor paging, incremental ChatMessage since a timestamp | `game.collections.get(type)`; `CompendiumCollection#getIndex({fields})` (core L28327); visibility `Document#testUserPermission` (core L15015), `CompendiumCollection#testUserPermission` (L28443) | `get`; `access.mjs`; `paging.mjs` | Non-GM visibility computed by the MCP; GMs unfiltered | keep; replace visibility computation by native permission API | Per role × type: same ids and limited/stub semantics as native visibility | WRAPPER |
| `next_page` | `tools/documents.mjs:63-70`; `paging.mjs:102` render, `:124` nextPage | Server-side pages of oversized responses (30 min) | none (MCP transport) | in-memory store | Cursor bound to world/user/role/audience (`tool-context.mjs:109`); players cannot page cached world documents | keep | Unit: foreign cursor refused | MCP SPECIFIC |
| `get_document` | `tools/documents.mjs:71` → `document-read.mjs:9` readDocument | Read a document or sub-path; `translate=true` for a root compendium entry | `fromUuid` (core L40113) / `CompendiumCollection#getDocument` → `toObject()`; translation by Babele when active | `get`; `dnd5e.mjs:828` translateDoc (Babele emulation) | Restricted session; limited documents refused (`access.mjs:270`) | keep; delegate translation to Babele in the runtime | Raw read equals `toObject()`; translated read equals Babele output | WRAPPER |
| `create_documents` | `tools/documents.mjs:72-118`; `repair.mjs:51` sanitizeItemData, `:219` planKeepIds, `:101` itemWarnings | Generic create (world, pack, embedded), ID sanitisation, keepId planning, "no activity" source hints | `Document.createDocuments(data, {parent, pack, keepId})` (core L15229) with dnd5e DataModel cleaning and lifecycle (§2.1) | raw `create` | Server checks create permission; focused profile blocks character writes (`character-write-boundary.mjs:25`); raw data skips system validation | keep tool; replace executor by native `createDocuments` | `toObject()` equals native creation; lifecycle side effects present | WRAPPER |
| `update_documents` | `tools/documents.mjs:119-132`; `snapshots.mjs:51` diffUpdates, `:93` saveSnapshot | Dotted-path batch update, dry-run diff, mandatory recovery snapshot | `Document.updateDocuments` / `doc.update(changes, {diff, recursive})` → `Actor5e#_preUpdate/_onUpdate` (actor.mjs:3477/3489), `onUpdateHP` (attributes.mjs:685) | raw `update`; snapshot files | Snapshot files (0600) hold prior values; boundary blocks character mechanics in focused profile | keep + snapshot; native executor | Same final source and same side effects as a client update | WRAPPER |
| `delete_documents` | `tools/documents.mjs:133-145` | Delete with full-document snapshot | `Document.deleteDocuments` → `_preDelete/_onDelete` (e.g. `ClassData#_onDelete` dnd5e:data/item/class.mjs:335) | raw `delete`; snapshots | as above | keep + native executor | Deleting the original class reassigns it as natively | WRAPPER |
| `snapshots` | `tools/world-actions.mjs:20-28`; `snapshots.mjs:144` list, `:160` show, `:185` restore; `actor-progress.mjs:73` restoreActorState | List/show/restore recovery snapshots (generic or actor-state with conflict detection) | none — no document history/undo for these operations | local JSON (`SNAPSHOT_DIR`), raw writes | `canSee` (`snapshots.mjs:118`): players only their own actor-state snapshots on actors they still own; restore re-checks the write boundary | keep; route restore writes through the native executor | Restore makes the state hash equal the pre-operation hash | MCP SPECIFIC |

### 3.2 Character state — read (3)

| Tool | Code | Behaviour | Native equivalent | Deps | Security | Migration | Parity test | Class |
|---|---|---|---|---|---|---|---|---|
| `actor_sheet` | `tools/character-build.mjs:17-22` → `dnd5e.mjs:276` sheet (+ `:158` derive, `:175` checkBonus, `:196` armorClass, `:220` slotMax, `:110` withEffects, `:320` usesLabel, `:333` speedSummary, `:359` estimateHpMax); `character-hp.mjs:7`; `uses.mjs:35` | Level, proficiency, abilities/mods, saves, AC ("estimated"), HP max (stored / reconstructed / estimated), initiative, passive Perception, skills, spell attack/DC, slots, spells, item uses, speeds | Prepared actor data: `system.details.level`, `attributes.prof`, `abilities.*` (`prepareAbilities` dnd5e:data/actor/templates/common.mjs:313), `skills.*.total/passive` (`prepareSkills` creature.mjs:233), `attributes.ac` (`prepareArmorClass` attributes.mjs:271), `attributes.hp` (`prepareHitPoints` :471), `attributes.init` (:490), `attributes.movement` (:540), class `spellcasting.attack/save` (`SpellcastingField.prepareData` dnd5e:data/item/fields/spellcasting-field.mjs:41), `system.spells.*` (`Actor5e#_prepareSpellcasting` actor.mjs:649), `system.uses` (`UsesField.prepareData` dnd5e:data/shared/uses-field.mjs:44) | `dnd5e.mjs`, `uses.mjs`, `character-hp.mjs`, `formula-numeric.mjs` | Read-only; restricted session | replace by native client call (serialise prepared data) | Fixtures (single/multiclass, armour/shield/unarmoured, effects, exhaustion, NPC): field-by-field equality | DUPLICATED |
| `compare_actors` | `tools/character-build.mjs:50-54` → `advancement-replay.mjs:264` compareAdvancementSheets over `sheet()` | Structural diff of two computed sheets | diff: none; inputs: native prepared data | `sheet` | Read-only | keep the diff, feed native snapshots | Diff of two identical actors is empty; known deltas reported | DUPLICATED |
| `validate_actor` | `tools/character-build.mjs:23` → `actor-validate.mjs:48` validateActor2024 (+ `advancement-audit.mjs:33`, `subclass-spells.mjs:29-102`, `book-sources.mjs:48`, `root-sources-2024.mjs:57`, `actor-complete.mjs:44`, `dnd5e.mjs:220`) | Read-only 2024 audit: provenance of roots and spells, prepared/cantrip limits, list membership, always-prepared grants, recorded ASI/feat choices, equipment conflicts, slot sanity, missing entitlements | Partial: `Actor5e#_preparationWarnings` (actor.mjs:360; multiple armour/shields attributes.mjs:248-252), `FeatData#assertPrerequisites/validatePrerequisites` (dnd5e:data/item/feat.mjs:343/400), class `spellcasting.preparation.max/value` (spellcasting-field.mjs:41; counting spell.mjs:511-513), `SpellListRegistry.forSpell` (dnd5e:registry.mjs:704). Provenance/legality certification: none found | `fetchUuid`, `spellLists`, `slotMax`, synth | Read-only | keep as GAP auditor; replace inner calculators with native data; retire `missing_entitlement` once grants are native | Native warnings ⊆ findings; limits equal native `preparation.max` | GAP |

### 3.3 Rolls and combat actions (5)

| Tool | Code | Behaviour | Native equivalent | Deps | Security | Migration | Parity test | Class |
|---|---|---|---|---|---|---|---|---|
| `roll` | `tools/combat.mjs:12-17` → `dnd5e.mjs:13` rollFormula; `tool-context.mjs:69` postChat, `:55` whisperFor | Own dice parser/evaluator (NdX, kh/kl, + − × ÷, crypto RNG); serialised roll in a chat message | `new Roll(formula, data)` → `Roll#evaluate` (core L34807) → `Roll#toMessage(data, {messageMode})` (L35460); dnd5e `BasicRoll` (dnd5e:dice/basic-roll.mjs:16) | crypto; raw ChatMessage create | Author = caller; whisper/blind modes computed by the MCP; formula size limits | replace by native client call (keep input limits) | Formula matrix (modifiers, parentheses, @data), message `rolls` round-trip as `Roll`, distribution | DUPLICATED |
| `check` | `tools/combat.mjs:18-33` → `dnd5e.mjs:175` checkBonus + rollFormula; initiative written to active combats (L25-31) | Ability/save/skill/initiative d20 with MCP bonus, adv/dis flag, chat; initiative stored on matching combatants | `Actor5e#rollAbilityCheck` (actor.mjs:1602), `#rollSavingThrow` (:1625), `#rollSkill` (:1363), `#rollToolCheck` (:1392), `#rollInitiative` (:2003) / `Combat5e#rollInitiative` (dnd5e:documents/combat.mjs:63); `D20Roll` (dnd5e:dice/d20-roll.mjs:15) with effect/condition roll modes, exhaustion reduction, roll minimums, hooks | `dnd5e.mjs`, chat | Any actor visible to the caller (Observer+) can be rolled and spoken for; initiative written to every active combat containing the actor | replace by native client call (`{configure: false}`, explicit advantage) | Per fixture × check type: (native total − die) equals MCP bonus; condition-driven adv/dis; initiative on the right combatant | DUPLICATED |
| `use_item` | `tools/combat.mjs:34-62` → `dnd5e.mjs:603` useItem, `:466` consumeTargets, `:370-459` formula helpers; `targets.mjs:34` resolveTarget, `:93` propose | Pick activity; consume slots/uses/quantity/materials/attributes; attack with MCP bonus; save DC; damage/healing incl. cantrip scaling, upcast, crit doubling; utility rolls; custom HTML card; per-target proposal (hit vs AC, target save, resistances) held 1 h in memory | `Item5e#use` (dnd5e:documents/item.mjs:751) → `Activity#use` (dnd5e:documents/activity/mixin.mjs:218) → `#consume` (:328) with `ConsumptionTargetData` (dnd5e:data/activity/fields/consumption-targets-field.mjs:27); `AttackActivity#rollAttack` (activity/attack.mjs:83); `#rollDamage` (mixin.mjs:866; heal.mjs:72; save.mjs:86) with `DamageData#scaledFormula` (dnd5e:data/shared/damage-field.mjs:108); `UtilityActivity#rollFormula` (utility.mjs:68); `CastActivity#use` (cast.mjs:71); `Actor5e#beginConcentrating` (actor.mjs:1149); visibility rules (dnd5e:data/chat-message/attack-message-data.mjs:81/131; chat-message.mjs:74) | `dnd5e.mjs`, `uses.mjs`, `formula-numeric.mjs`, `targets.mjs` | Targets resolved with the **unfiltered** session (`tool-dispatch.mjs:106-109`): hidden tokens findable; target HP/AC/save/resistance outcomes returned to players | replace by native client call (usage config: activity, slot/scaling, consumption); optional GM-confirm wrapper only | Weapon/spell/cantrip/upcast/consumable/feature/Cast fixtures: attack bonus, damage formula, crit per settings, consumption, concentration effect, chat message system data | DUPLICATED |
| `apply_damage` | `tools/world-actions.mjs:14` → `targets.mjs:195` applyDamage, `:144` applyHp, `:158` applyEffects, `:138` ensureDelta | Apply proposal or manual values: temp HP first, healing capped at MCP max, non-stacking temp HP, copy activity effects, unlinked-token deltas | `Actor5e#applyDamage(damages, options)` (actor.mjs:786) + `#calculateDamage` (:856; resistances, immunities, vulnerabilities, bypasses, multipliers, hooks :817/:839); `#applyTempHP` (:1119); `onUpdateHP` side effects (attributes.mjs:685) | unfiltered reads; caller writes | Writes authorised by Foundry (players cannot damage unowned NPCs, as natively); reads unfiltered; proposals bound to their creator | replace by native client call | Damage vectors × trait sets → identical hp/temp; concentration save requested; bloodied/unconscious status; unlinked token delta | DUPLICATED |
| `rest` | `tools/combat.mjs:63-138`; `rest-hit-dice.mjs:6/8/34`; `uses.mjs:125` spentAfterRest; `dnd5e.mjs:220` slotMax; `character-hp.mjs:7` | Long: HP to reconstructed max, temp 0, all slots, lr/sr/day uses, all class hit dice, exhaustion −1. Short: pact slots, sr uses, optional ordered hit-die spending. MCP preconditions (≥ 1 HP, 2024 classes). Snapshot on the hit-die path | `Actor5e#shortRest/longRest` (actor.mjs:2345/2356) → `initiateRest` (:2273) → `_getRestHitDiceRecovery` (:2592), `_getRestHitPointRecovery` (:2627), `_getRestResourceRecovery` (:2653), `_getRestSpellRecovery` (:2673), `_getRestItemUsesRecovery` (:2695; `UsesField.recoverUses` uses-field.mjs:187); `CONFIG.DND5E.restTypes` (dnd5e:config.mjs:3005); `Actor5e#rollHitDie` (:2049); `autoSpendHitDice` (:2567) | `dnd5e.mjs`, `uses.mjs`, `rest-hit-dice.mjs`, snapshots | Caller must own the actor (server) | replace by native client call (`dialog: false`); keep the ≥ 1 HP rule only as an explicit policy (not enforced natively) | Short/long per fixture: HP, hit dice per class, slots, item and activity uses (incl. formula recovery), exhaustion, expired effects, chat summary | DUPLICATED |

### 3.4 Compendium and imports (7)

| Tool | Code | Behaviour | Native equivalent | Deps | Security | Migration | Parity test | Class |
|---|---|---|---|---|---|---|---|---|
| `list_packs` | `tools/compendium.mjs:20-28`; `pack-catalog.mjs:3` | Installed packs: id, label, type, package, entry count, French translation available | `game.packs` (`CompendiumCollection#metadata`, index size, `testUserPermission` core L28443); Babele registration | `world` socket request (rate-limited, `foundry.mjs:149`) | Pack visibility via restricted session / `packLevel` | keep (wrap native) | Same visible pack list per role | WRAPPER |
| `diagnose_2024_sources` | `tools/compendium.mjs:29-55`; `advancement.mjs:144` spellLists | Compare PHB 2024 spell-list journal pages with the MCP's own parsed lists | `dnd5e.registry.spellLists.forType("class", id)` (dnd5e:registry.mjs:717), `SpellList#uuids` / `getSpells` (:863 / :914) | journal reads | Read-only | delete after migration (diagnoses a duplicated parser) | Until then: parsed set equals registry set per class | DUPLICATED |
| `search_compendium` | `compendium-search.mjs:15`; `pack-catalog.mjs:10` packIndex | Name search (FR/EN) with type/level/rules filters, ranking, edition hint | `CompendiumCollection#getIndex({fields})` (core L28327); `CompendiumBrowser.fetch(documentClass, {types, filters, indexFields})` (dnd5e:applications/compendium-browser.mjs:1127); Babele-translated index | Babele JSON over HTTP; per-session caches | Restricted session; pack permission | keep (search UX); wrap native index/fetch | Same hits as native index with the same filters | WRAPPER |
| `get_compendium_entry` | `tools/compendium.mjs:57` → `document-read.mjs:9` (translate) | Read one compendium entry, translated | `CompendiumCollection#getDocument` + Babele | as `get_document` | Restricted session | keep | as `get_document` | WRAPPER |
| `localize_actor` | `tools/compendium.mjs:58-90`; `dnd5e.mjs:985` localizeItem, `:1034` actorTranslationContext, `:913` plutoniumSource, `:805/:817` metric updates | Re-apply French translations to an actor's items/effects/activities from their source pack; convert units when dnd5e metric settings are on | Babele runtime translation and dnd5e_fr-FR converters (API for already-embedded items unverified, U5); `dnd5e.utils.convertLength/convertWeight` (dnd5e:utils.mjs:867/936) | Babele files; snapshots | Writes on the caller's actor items, snapshot | replace by module-native translation in the runtime, or delete if import-time translation suffices | Sample items equal Babele output; units equal module conversion | DUPLICATED |
| `add_from_compendium` | `tools/compendium.mjs:91-225`; `scroll.mjs:18`; `cast.mjs:56`; `patches.mjs:61`; `repair.mjs:51`; `edition.mjs:90` resolveImportEntry; `dnd5e.mjs:828` translateDoc; `advancement.mjs:32` fetchUuid | Import entries to an actor or the world; for classes sets `levels`, HP advancement values and save proficiencies **without** running advancements; builds scrolls; applies enchantments and riders; runtime data patches; cached Cast spells | `WorldCollection#fromCompendium` / `importFromCompendium` (core L40477 / L40448); `Document.createDocuments({parent})`; items with advancements: `AdvancementManager.forNewItem` (dnd5e:applications/advancement/advancement-manager.mjs:241); scrolls `Item5e.createScrollFromCompendiumSpell` (dnd5e:documents/item.mjs:1549) / `createScrollFromSpell` (:1416); `EnchantActivity#applyEnchantment` (dnd5e:documents/activity/enchant.mjs:152); cached spells `onCreateActivities` (activities.mjs:407) | translateDoc, synth (via fetchUuid), patches, repair, cast | Focused profile forbids character targets (`character-write-boundary.mjs:73`); `fetchUuid` same-ID cross-pack fallback (`advancement.mjs:45-48`) can import another pack's document | replace by native client calls; keep edition resolution (`edition.mjs`) as policy | Imported `toObject()` equals a native drop (ids aside); class import equals AdvancementManager result; scroll/enchant equal native | DUPLICATED |
| `give_loot` | `tools/world-misc.mjs:11-41`; `inventory-acquisition.mjs:17/56`; `tool-context.mjs:93` lootWeight | Currency add (clamped ≥ 0), descriptive loot creation, or GM exact-source 2024 acquisition (book-verified, preview, snapshot); chat note | `Award.awardCurrency` (dnd5e:applications/award.mjs:215); `CurrencyManager` (dnd5e:applications/currency-manager.mjs:335); `Document.createDocuments({parent})`; `convertWeight` (utils.mjs:936) | translateDoc, sanitizeItemData, snapshots | GM-only exact acquisition; focused profile limits character loot to descriptive items and integer currency | wrap native (Award, createDocuments); keep provenance policy | Currency and created items equal native award/import | WRAPPER |

### 3.5 Character workflows (9)

| Tool | Code | Behaviour | Native equivalent | Deps | Security | Migration | Parity test | Class |
|---|---|---|---|---|---|---|---|---|
| `advance` | `tools/advancement.mjs:14-201`. Legacy (default): `advancement.mjs:345` plan / `:765` apply; `spells.mjs:99/254`; `class-spell-access.mjs:42/63`; `cast.mjs:56`; HP/slot deltas via `sheet`/`slotMax` (L153-195). Native branch L16-20 → `native-advancement.mjs:6` | Legacy: MCP replay of HitPoints, ItemGrant, ItemChoice, Trait, ASI, Subclass, Size and starting-equipment flows; writes items with `advancementOrigin/Root` flags and advancement values; adds HP gain and new slots; whole class list (policy) and Cast spells; preview returns `choix_requis`. Native: dnd5e AdvancementManager in a headless client, one advancement per call, preview by default | `AdvancementManager.forNewItem` (:241), `.forLevelChange` (:386); flows and `Advancement#apply` (hit-points.mjs:167; item-grant.mjs:102; item-choice.mjs:113 + `_evaluatePrerequisites` :227; trait.mjs:100 + `availableChoices` :260; ability-score-improvement.mjs:176; subclass.mjs:65; size.mjs:83); `#complete` (:893) with `dnd5e.preAdvancementManagerComplete` | legacy: synth, translateDoc, patches, repair, spells, sheet/slotMax; native: `native-client/` | Both run as the caller. Legacy can resolve a same-ID document from another pack. Native checks `canUserModify` / `testUserPermission` and overrides `disableAdvancements` for its own client only | make native the default after parity, then delete the legacy engine | Per class × level fixture (single, multiclass, subclass, nested feat choices, species, background): identical final actor source (items by compendiumSource, advancement values, abilities, traits, HP, slots) | DUPLICATED (default); native branch NATIVE |
| `progress_actor` | `tools/character-progress.mjs:55-134` (routes to `multiclass_actor` L79-85; `choice-recovery-2024.mjs:278`; `actor-progress.mjs:9/41`; snapshots) | Canonical public progression: one level (or legacy bulk), preview, snapshot, post-write level verification, choices recovered from another actor | `AdvancementManager.forLevelChange(actor, classId, 1)` (:386) | `advance` (legacy engine), `multiclass_actor` | Write boundary; snapshot; caller permissions | keep as orchestrator; switch engine to native | As `advance`, plus snapshot restore | DUPLICATED (through its engine) |
| `multiclass_actor` | `tools/character-progress.mjs:135-247`; `actor-multiclass.mjs:5` PRIMARY, `:15` planMulticlass; `actor-multiclass-spells.mjs:35`; slot projection `slotMax` (L185) | One multiclass level: prerequisite table, level cap, per-class spell picks/limits, third-caster replacements, projected shared slots | `AdvancementManager.forNewItem/forLevelChange`; class `system.primaryAbility` (dnd5e:data/item/class.mjs:53) — prerequisite enforcement: none found (GAP); slots `Actor5e#_prepareSpellcasting` (actor.mjs:649); limits `spellcasting.preparation.max` | `advance`, `spells.mjs`, `slotMax` | as `progress_actor` | replace calculators; keep the prerequisite gate but read `primaryAbility` | Projected slots equal native after apply; PRIMARY equals installed classes' `primaryAbility` | DUPLICATED |
| `edit_actor` | `tools/character-progress.mjs:17-54`; `actor-edit.mjs:55` planActorEdits, `:9` preparedMax, `:28` checkEquipment | Equip/unequip with armour/shield/two-handed constraints and proficiency warnings; quantity changes (GM may increase); prepare/unprepare class spells within per-class limits and class change policy | `Item#update`; limits `system.spellcasting.preparation.max/value` (spellcasting-field.mjs:41; class.mjs:212; spell.mjs:511-513); `EquipmentData#proficiencyMultiplier` (dnd5e:data/item/equipment.mjs:180), `WeaponData#proficiencyMultiplier` (weapon.mjs:373); `_preparationWarnings` (attributes.mjs:248-252). When a class may swap prepared spells is not tracked natively (GAP) | snapshots | Caller must own the actor | replace calculators; keep the timing policy as an explicit guard | Limits equal native; warnings ⊇ native warnings | DUPLICATED |
| `complete_actor` | `tools/character-build.mjs:24-47`; `actor-complete.mjs:44` planCompletion, `:115` stepsOf, `:130` applyCompletion; `synth.mjs:380/395/409`; `class-spell-access.mjs` | Add what is owed at the current level: missing granted features, unmade choices, parent-scale uses, whole class list (policy) | `AdvancementManager.forNewAdvancement(actor, itemId, advancements)` (:194), `.forModifyChoices(actor, itemId, level)` (:286); lists via `SpellListRegistry` | legacy plan/apply, synth | Writes with snapshot | replace by native (after data corrections of imported entries) | Completion equals native `forNewAdvancement` / `forModifyChoices` on corrected data | DUPLICATED |
| `build_actor` | `tools/character-build.mjs:55-153`; `actor-build.mjs:17` planActorBuild, `:116` equipStartingItems; `choice-recovery-2024.mjs:278`; `spells.mjs:157` | New 2024 character: preflight, create with pre-origin scores, run `advance` per root, select spells, auto-equip, scoped validation | `Actor.create` + `AdvancementManager.forNewItem` per root. Starting equipment is described by `EquipmentEntryData` (`keyOptions` dnd5e:data/item/templates/starting-equipment.mjs:239) but no native application flow was found in 6.1 (GAP); auto-equip heuristic GAP | `advance`, spells, validation | Creates a new actor (caller needs create permission) | replace engine; keep orchestration and the equipment GAP | Built actor equals a native-built actor with the same decisions | DUPLICATED |
| `rebuild_actor` | `tools/character-build.mjs:154-235`; `actor-rebuild.mjs:15/97/148/175/220`; `advancement-replay.mjs:178` | Rebuild a single-class character from a source actor: replay recorded decisions, copy residual items/effects, restore session state, compare sheets | decisions replayed through `AdvancementManager.forNewItem`; residual copy via `createDocuments` | `advance`, `sheet` | Source read; new actor created | replace engine; keep orchestration | Rebuilt native snapshot equals source on all compared domains | DUPLICATED |
| `advancement_blueprint` | `tools/character-build.mjs:49`; `advancement-replay.mjs:178` advancementBlueprint, `:110` recordedActorChoices | Extract recorded decisions, class source and pre-class ability scores | reads natively persisted `Advancement#value` (no native "blueprint") | none | Read-only | keep (feeds native replay) | Extracted decisions reproduce the source when fed to the native manager | MCP SPECIFIC |
| `migration_blueprint_2024` | `tools/character-build.mjs:48`; `actor-migration-2024.mjs:42`; `migration-chronology.mjs:8`; `ability-reconstruction.mjs:90`; `ability-constraints.mjs:91`; `reviewed-feat-rules.mjs:6`; `choice-recovery-2024.mjs:15` | Read-only plan to move a 2014/mixed character to 2024 sources; chronology skeleton; bounded ability-score solving | none found (no actor edition migration in dnd5e) | root/book sources | Read-only | keep; read primary abilities and feat prerequisites from item data where modelled | Deterministic output on fixtures | GAP |

### 3.6 Rules corpus (3)

| Tool | Code | Behaviour | Native equivalent | Deps | Security | Migration | Parity test | Class |
|---|---|---|---|---|---|---|---|---|
| `rules_list_sources` | `tools/rules.mjs:8` → `rules-api.mjs:145` rulesQuery; `rules/rules-access.mjs:46` visibleRulesIndex | Indexed books with edition, filtered by role | none (dnd5e ships SRD rules journals, not an indexed corpus of other books) | local index (`RULES_DIR`) | GM-only books hidden from players; shared GM credentials restricted to rules tools when audience = player (`tool-context.mjs:107`) | keep | existing tests | MCP SPECIFIC |
| `rules_search` | `tools/rules.mjs:9`; `rules-api.mjs:145/193`; `rules/rules-search.mjs:72` rankSearchData; `rules/rules-glossary.mjs:291` loadGlossary | BM25 passages with edition filter; FR→EN glossary from installed translations | none | index + Babele files | as above | keep | existing tests | MCP SPECIFIC |
| `rules_read_page` | `tools/rules.mjs:10`; `rules-api.mjs:145` | Bounded page windows | none | index | as above | keep | existing tests | MCP SPECIFIC |

### 3.7 Search and translation audit (3)

| Tool | Code | Behaviour | Native equivalent | Deps | Security | Migration | Parity test | Class |
|---|---|---|---|---|---|---|---|---|
| `audit_translation` | `tools/world-actions.mjs:17` → `corpus.mjs:153`; `texts.mjs:65` textFields, `:137` applyBabele, `:39` detectLang | Untranslated/mixed-language fields in world and packs; coverage | none (no translation audit in Babele); `applyBabele` emulates Babele for packs | corpus reads, Babele files | GM profile; restricted reads | keep; consume module-native translations when available | n/a | MCP SPECIFIC |
| `search_text` | `tools/world-actions.mjs:18` → `corpus.mjs:213` | Accent/case-insensitive full-text search over original and translated text | none found (core search is name/index based) | corpus | Restricted session | keep | n/a | MCP SPECIFIC |
| `find_references` | `tools/world-actions.mjs:19` → `corpus.mjs:248` | Reverse references (@UUID links, compendiumSource, tokens, notes, table results, effect origins) | none found | corpus | Restricted session | keep | n/a | MCP SPECIFIC |

### 3.8 Tables, cards, chat, uploads (4)

| Tool | Code | Behaviour | Native equivalent | Deps | Security | Migration | Parity test | Class |
|---|---|---|---|---|---|---|---|---|
| `roll_table` | `tools/world-actions.mjs:15` → `tables.mjs:92` handleTable, `:59` rollOnce, `:52` normalized, `:82` markDrawn | Draw (formula or normalised ranges), nested tables (depth 5), no-replacement marking, reset, chat card | `RollTable#draw` (core L59478), `#roll` (L59644), `#normalize` (L59593), `#resetResults` (L59613), `#toMessage` (L59429); dnd5e `RollTable5e` (dnd5e:documents/roll-table.mjs:6) | `rollFormula`; Babele | Restricted reads | replace by native client call | Same results for a fixed roll; drawn flags; recursion; chat flags | DUPLICATED |
| `cards` | `tools/world-actions.mjs:16` → `tables.mjs:171` handleCards, `:145` pass, `:135` drawCards | list/draw/deal/pass/discard/shuffle/recall with origin/drawn bookkeeping | `Cards#draw` (core L48849), `#deal` (L48689), `#pass` (L48759), `#shuffle` (L48867), `#recall` (L48894); `Card#pass` (L60721) | raw Card writes | Server permissions | replace by native client call | Stack states after each operation equal native | DUPLICATED |
| `send_chat` | `tools/world-misc.mjs:51-60` → `tool-context.mjs:69` postChat; `chat-privacy.mjs:15` resolveWhisperRecipients | Post HTML as the user or an actor; optional whisper | `ChatMessage.create` + `ChatMessage.getSpeaker` (core L49657) + `applyRollMode` (L50094); `ChatMessage5e#_preCreate` (chat-message.mjs:645) | raw create | Speaker may be any actor visible (Observer+) to the caller (native UI offers owned tokens); bridge reply-only mode hides the tool (`chat-privacy.mjs:5/8`) | keep (native create) | Message data equal to native create | WRAPPER |
| `upload_file` | `tools/world-misc.mjs:42-50` → `upload.mjs:49/64/86/125`; `foundry.mjs:180` upload | Validated upload (MIME sniffing, 20 MiB, no SVG, allow-listed HTTPS origins, public-address check) | `FilePicker.upload` (core L33752) / `createDirectory` (L33718) — same `/upload` endpoint | HTTP with session cookie | SSRF protection; Foundry upload permission enforced by the server | keep | n/a | WRAPPER |

### 3.9 GM tools (11)

| Tool | Code | Behaviour | Native equivalent | Deps | Security | Migration | Parity test | Class |
|---|---|---|---|---|---|---|---|---|
| `gm_scene` | `gm.mjs:167-184` | list / activate / pull users / darkness | `Scene#activate` (core L57632), `Scene#pullUsers` (L57612, same `pullToScene` event), scene update | raw update, socket | GM role (`tool-dispatch.mjs:117-118`) | keep / wrap native | Scene state equals native activate | WRAPPER |
| `gm_music` | `gm.mjs:185-223` | play/stop/stop_all/volume; re-implements playlist start (first track, or all when simultaneous) | `Playlist#playAll` (core L53898), `#playSound` (L53968), `#stopSound` (L53992), `#stopAll` (L54005), `PlaylistSound#update({volume})` | raw updates | GM | replace by native client call | Each playlist mode (sequential, shuffle, simultaneous, soundboard) starts the same tracks | DUPLICATED |
| `gm_show` | `gm.mjs:224-263`; `foundry.mjs:81` broadcast | Share image, show journal/page, pull to scene; preview of who can read | Emits the same socket events as `ImagePopout#shareImage` (core L94970), `Journal.show` (L45264), `Scene#pullUsers` (L57612); preview uses duplicated `permissionsOf` | socket | GM | keep; move preview to native permissions | Recipients receive identical events | NATIVE |
| `gm_permissions` | `gm.mjs:87` permissionsOf → `access.mjs:67` levelFor, `:75` packLevel | Per-user level and visibility of a document, page breakdown | `Document#getUserLevel` (core L14986), `#testUserPermission` (L15015), `CompendiumCollection#getUserLevel/testUserPermission` (L28423/L28443) | reads | GM | replace computation by native API | Users × documents matrix (inherited pages, embedded items, packs) equals native | DUPLICATED |
| `gm_tile` | `gm.mjs:265-272` | Create a Tile in grid units | `Document#createEmbeddedDocuments("Tile")` (core L15486) | raw create | GM | keep / native executor | n/a | WRAPPER |
| `gm_token` | `gm.mjs:273-293` | list / place (prototype clone) / move / remove / hide / show | `Actor#getTokenDocument` (core L47884) + create; v14 `TokenDocument#move` (L63180); `TokenDocument5e#_preCreate` (dnd5e:documents/token.mjs:540) | raw writes | GM | keep; place/move via native | Placed token equals native `getTokenDocument` (wildcard images, link, delta) | WRAPPER |
| `gm_combat` | `gm.mjs:294-317`; `:136` combatantLabels | start (combat + combatants, round 0), next/previous (own turn arithmetic over initiative sort), end (delete), status | `Combat#startCombat` (core L51877; dnd5e override dnd5e:documents/combat.mjs:21), `#nextTurn` (L51938), `#previousTurn` (L51974), `#endCombat` (L51994; dnd5e :30), `TokenDocument#toggleCombatant` (L64018); turn events `Combat#_manageTurnEvents` (L52575) → dnd5e `_onStartTurn/_onEndTurn/_onStartRound` (combat.mjs:147/131/139) → `Combatant5e#recoverCombatUses` (dnd5e:documents/combatant.mjs:97) | raw writes | GM | replace by native client call | Turn order (ties, defeated/hidden), round changes and per-turn recoveries equal native | DUPLICATED |
| `gm_check_ids` | `gm.mjs:150` → `repair.mjs:144` scanAndRepair | Find/fix non-16-character embedded IDs in packs, items and actors | none (client validation rejects; no repair tool) | snapshot | GM | keep as maintenance; prefer one-time data fixes | n/a | GAP |
| `gm_sync_items` | `gm.mjs:151-155` → `sync.mjs:170` syncItems, `:20` itemDiff, `:42` syncUpdate | Add missing effects/activities/advancements from `compendiumSource` | none found | snapshot | GM | keep; execute via native updates | n/a | GAP |
| `gm_patch_items` | `gm.mjs:156-166` → `patchrun.mjs:11/46/52`; `patches.mjs:42/61` | Apply known data corrections to actors or world packs | none (data correction) | snapshot | GM | keep as maintenance; persist fixes in source packs; remove import-time patching (`advancement.mjs:797`, `tools/compendium.mjs:145`) | n/a | GAP |
| `gm_pause` | `gm.mjs:318-321` | Pause/resume for all | same socket event as `Game#togglePause(pause, {broadcast: true})` (core L210203) | socket | GM | keep | n/a | NATIVE |

---

## 4. Internal modules and function groups (67)

Columns: **#** · **Module · functions (lines)** · **Behaviour** · **Native equivalent** · **Used by / deps** ·
**Security** · **Migration** · **Parity test** · **Class**.

### 4.1 Rules calculators and game engines

| # | Module · functions | Behaviour | Native equivalent | Used by / deps | Security | Migration | Parity test | Class |
|---|---|---|---|---|---|---|---|---|
| M1 | `dnd5e.mjs` · rollFormula L13-82 | Dice parser/evaluator, serialised roll | core `Roll` (`evaluate` L34807, `toMessage` L35460); dnd5e `BasicRoll`/`D20Roll`/`DamageRoll` (dnd5e:dice/basic-roll.mjs:16, d20-roll.mjs:15, damage-roll.mjs:16) | roll, check, use_item, rest, roll_table, targets | crypto RNG; size limits | delete after migration | Formula matrix + distribution | DUPLICATED |
| M2 | `dnd5e.mjs` · activeChanges / withEffects L97-129 | Approximate active-effect application on raw data | `Actor5e#applyActiveEffects(phase)` (actor.mjs:392), core `Actor#applyActiveEffects` (L47759), `Item5e#applyActiveEffects` (item.mjs:462) | sheet, checkBonus, rest | – | delete (native read model) | Prepared values with effects equal | DUPLICATED |
| M3 | `dnd5e.mjs` · evalBonus / derive / checkBonus L132-194 | Level, proficiency, mods, spell attack/DC, check/save/skill/initiative bonuses | `prepareAbilities` (common.mjs:313), `prepareSkills` (creature.mjs:233), `prepareInitiative` (attributes.mjs:490), `prepareSpellcastingAbility` (:648), `Actor5e#getRollData` (actor.mjs:590), `simplifyBonus` (dnd5e:utils.mjs:605) | check, sheet, targets, useItem | – | delete | Bonus parity | DUPLICATED |
| M4 | `dnd5e.mjs` · armorClass L196-214 | AC from equipped armour/shield and calc modes | `AttributesFields.prepareBaseArmorClass` (:237) / `prepareArmorClass` (:271) | sheet, targets (hit vs AC) | – | delete | AC parity | DUPLICATED |
| M5 | `dnd5e.mjs` · SLOTS / slotMax L216-274 | Slot table, multiclass levels, pact slots, overrides | `Actor5e#_prepareSpellcasting` (actor.mjs:649); `SpellcastingModel#calculateSlots/computeProgression` (spellcasting-model.mjs:211/225); `CONFIG.DND5E.spellcasting` (config.mjs ~3210-3255) | 9 modules | – | delete; read `system.spells.*.max` | Slot parity incl. 2014/2024 multiclass | DUPLICATED |
| M6 | `dnd5e.mjs` · sheet and helpers L276-367 | Computed sheet view | prepared data (see `actor_sheet`) | actor_sheet, compare, build/rebuild, advance, targets, certification | – | replace by a native serializer | Field parity | DUPLICATED |
| M7 | `dnd5e.mjs` · resolveFormulaVars / weaponAbility / mainWeapon / toRollFormula / partFormula / isSelfActivity L370-459 | Resolve `@mod`/`@prof`, weapon ability, cantrip and upcast scaling, self targeting | activity data preparation; `DamageData#scaledFormula` (dnd5e:data/shared/damage-field.mjs:108); damage roll config (dnd5e:data/activity/base-activity.mjs:910); `CastActivity#getRollData` (cast.mjs:200) | useItem | – | delete | Attack/damage formula parity | DUPLICATED |
| M8 | `dnd5e.mjs` · consumeTargets / useItem L466-719 | Activity consumption, rolls, chat lines | `Activity#use/consume/rollDamage` (mixin.mjs:218/328/866), `ConsumptionTargetData` (consumption-targets-field.mjs:27), `AttackActivity#rollAttack` (attack.mjs:83), `Actor5e#beginConcentrating` (actor.mjs:1149) | use_item | – | delete | Consumption and roll parity | DUPLICATED |
| M9 | `dnd5e.mjs` · Babele emulation L725-766, L828-1056 (translationFiles 737, translateDoc 828, applyTr 881, plutoniumSource 913, isSpellScroll 940, itemTranslation 966, localizeItem 985, actorTranslationContext 1034) | Reads Babele JSON over HTTP and applies names/descriptions/activities/effects/items | Babele runtime translation (exact API to confirm, U5); Plutonium flags → source index | every compendium fetch (`fetchUuid`), add_from_compendium, document-read, inventory-acquisition, localize_actor, packIndex | fetches module files from the Foundry origin | replace by module-native translation; delete after | Translation parity | DUPLICATED |
| M10 | `dnd5e.mjs` · refreshUnits / toMetric / itemMetricUpdates / actorMetricUpdates L768-826 | Metric conversion mirroring the French module | dnd5e_fr-FR converters; `convertLength/convertWeight` (dnd5e:utils.mjs:867/936); metric settings (settings.mjs:344/366) | localize_actor, translateDoc | – | replace / delete | Conversion parity | DUPLICATED |
| M11 | `uses.mjs` · actorRollData / replaceFormulaData / evaluateRollDataFormula L35-100 | Roll data (abilities, prof, levels, classes, subclasses, scale values) and `@` substitution | `Actor5e#getRollData` (actor.mjs:590) / `CreatureTemplate#getRollData` (creature.mjs:375); `replaceFormulaData` (dnd5e:utils.mjs:559); `simplifyBonus` (:605); `ScaleValueAdvancement#valueForLevel` (scale-value.mjs:92) | dnd5e.mjs, rest | – | delete | Roll data parity | DUPLICATED |
| M12 | `uses.mjs` · usesMax / usesState / spentAfterRest L106-139 | Uses max/spent/value; recovery by period | `UsesField.prepareData` (uses-field.mjs:44), `UsesField.recoverUses` (:187) | sheet, consumeTargets, rest | – | delete | Uses parity | DUPLICATED |
| M13 | `formula-numeric.mjs` · evaluateNumericFormula L2 | Safe deterministic arithmetic evaluator | `Roll#evaluateSync` (core L34836), `Roll.safeEval` (L35107); `simplifyBonus` | dnd5e.mjs, uses.mjs | avoids code execution (keep the property if any MCP-side evaluation remains) | delete with the calculators | Numeric parity | DUPLICATED |
| M14 | `character-hp.mjs` · recordedHpMaximum L7 | HP max from recorded HitPoints values + CON + integer bonuses | `AttributesFields.prepareHitPoints` (attributes.mjs:471); `HitPointsAdvancement#total/getAdjustedTotal` (hit-points.mjs:122/133) | sheet, rest | – | delete | HP max parity | DUPLICATED |
| M15 | `rest-hit-dice.mjs` · restHpMaximum / planHitDice / rollHitDice L6-45 | Validate and roll ordered hit dice | `Actor5e#rollHitDie` (actor.mjs:2049), `HitDice` (dnd5e:documents/actor/hit-dice.mjs:13; `createHitDiceUpdates` :188) | rest | – | delete | Hit-die parity | DUPLICATED |
| M16 | `targets.mjs` · syntheticActor / resolveTarget L16-88 | Token/actor resolution; synthetic actor = base + delta merge | core synthetic token actor (ActorDelta), `fromUuid`, user targets | use_item, apply_damage | **unfiltered session** | replace | Target resolution parity | DUPLICATED |
| M17 | `targets.mjs` · propose / ensureDelta / applyHp / applyEffects / applyDamage L93-246 | Hit/miss, target saves, resistances, HP arithmetic, effect copies | `Actor5e#calculateDamage/applyDamage/applyTempHP` (actor.mjs:856/786/1119), `#rollSavingThrow`, `onUpdateHP` (attributes.mjs:685) | use_item, apply_damage | as above | replace | Damage parity | DUPLICATED |
| M18 | `tables.mjs` · RollTable and Cards helpers L35-261 | Draw/normalise/reset; pass/draw/deal/shuffle/recall | core `RollTable`, `Cards`, `Card` APIs (see §3.8) | roll_table, cards | – | replace | State parity | DUPLICATED |
| M19 | `access.mjs` · levelFor / packLevel / viewWorldDoc / viewPackDoc / restrictedSession / limitedError L67-270 | Client-side visibility for non-GMs: ownership levels, inherited pages, pack levels, hidden tokens/combatants, whispers, folders, public user/setting fields | `Document#getUserLevel/testUserPermission` (core L14986/L15015), `CompendiumCollection#getUserLevel/testUserPermission` (L28423/L28443), document visibility getters | all player reads | **security boundary** (fail-closed) | wrap the native permission API in the user's runtime; keep the fail-closed envelope | Users × documents visibility matrix equals native | DUPLICATED |
| M20 | `gm.mjs` · permissionsOf L87-130, combatantLabels L136-146, combat L294-317, music L185-223 | Permission report; combatant names; turn arithmetic; playlist start | core `getUserLevel`, Combatant name resolution, `Combat#nextTurn/...`, `Playlist#playAll/...` | GM tools | GM-only | replace | as tools | DUPLICATED |
| M21 | `advancement.mjs` · plan L345-733, apply L765-941 | Server-side advancement manager: steps per type, pending choices; writes items, flags, values, traits, abilities, size, currency | `AdvancementManager` (advancement-manager.mjs:22-893) + flows (dnd5e:applications/advancement/*-flow.mjs) + `Advancement#apply` per type | advance, complete_actor, build/rebuild | caller writes; same-ID fallback | delete once native is default | Final-state parity | DUPLICATED |
| M22 | `advancement.mjs` · spellLists L144-188 | Parse "spells" journal pages from dnd5e packs | `dnd5e.registry.spellLists` (registry.mjs:638; `forType` :717; `forSpell` :704) | spells, validate, audit, diagnose, imported-2024-spells | – | replace | Per-class set parity | DUPLICATED |
| M23 | `advancement.mjs` · traitLabel / expandPool / equipmentTraitChoices / concreteTraitPool L191-280 | Expand trait pools (skills, weapon categories, tool groups) from base items; mastery filtered by proficiency | `Trait.choices` (dnd5e:documents/actor/trait.mjs:187), `getBaseItem` (:286), `TraitAdvancement#availableChoices/unfulfilledChoices` (trait.mjs:260/314) | plan | – | delete | Option-set parity | DUPLICATED |
| M24 | `advancement.mjs` · categoryOptions / describeEntry / planStartingEquipment L282-338; equipment apply L900-922 | Resolve starting-equipment OR/AND trees and category choices; create items and currency | `EquipmentEntryData` (starting-equipment.mjs:97; `keyOptions` :239) — description only; no native application flow found in 6.1 | advance (legacy), build | – | keep as GAP; source options from `keyOptions`; execute via native `createDocuments` | Option parity with `keyOptions` | GAP |
| M25 | `advancement.mjs` · fetchUuid / findById L28-67 | Load world/actor/compendium documents; **same-`_id` fallback across packs**; translate + synthesize on load | `fromUuid` (core L40113) / `CompendiumCollection#getDocument` | 12 modules | provenance risk (wrong pack) | replace by `fromUuid` (no fallback) | Exact-pack resolution | WRAPPER |
| M26 | `advancement.mjs` · resolveSubclassChoice2024 / requireBuildableClass2024 / preferOfficialClass / retrofitClass L71-138 | Prefer maintained/official 2024 sources over incomplete imports | none (provenance policy); discovery via `dnd5e.registry.classes/subclasses` (registry.mjs:1020) | advance, multiclass | – | keep policy; drop retrofit after data corrections | – | MCP SPECIFIC |
| M27 | `advancement.mjs` · grantingClassIdentifier / normalizeLegacySpellPreparation L745-763 (+ spell fields in createItems L783-831) | Set `sourceClass`, convert legacy preparation, reset uses, scale uses | `SpellData#_preCreate` (spell.mjs:809), DataModel migration (spell.mjs:420-427) | apply | writes legacy `sourceClass` (drift) | delete (native creation) | Created spell data parity | DUPLICATED |
| M28 | `synth.mjs` · synthesize L619, rebuiltAdvancements L395, supplementAdvancements L409, featureChoices L346, klass L501, officialEquivalent L472, scaleUsesFormula L380 | Infer advancements for imported classes/subclasses/backgrounds/feats/species from 5etools text and hashes, on every fetch | the importer module's own feature resolution (headless API unverified, U6); decided direction: persisted data corrections, then native AdvancementManager | fetchUuid, complete_actor, retrofit | heuristics inject grants into imported items at runtime | delete after data corrections | Corrected pack data gives the same native result | DUPLICATED |
| M29 | `spells.mjs` · scaleBonus L21, classCantripsNeeded L36, spellKey L50, classSpellList L60, planClassSpells L99, planSelectedClassSpells L157, applyClassSpells L254 | Class spell lists, cantrip/prepared counts from scale values, selection planning and creation | `SpellListRegistry` (registry.mjs:717), `system.scale.*` roll data, `spellcasting.preparation.max/value` (spellcasting-field.mjs:41), `SpellData#_preCreate`. Picking spells is not a dnd5e advancement (GAP part) | advance, build, multiclass | legacy `sourceClass` | replace calculators; keep the selection planner on native data | Counts/lists parity | DUPLICATED |
| M30 | `class-spell-access.mjs` · LONG_REST_FULL_LIST L16, classMaxSpellLevel L24, planAccessibleClassSpells L42, applyAccessibleClassSpells L63 | Product policy: whole class list added unprepared for long-rest preparers | lists from `SpellListRegistry`; max level from native `system.spells` | advance, complete, multiclass, validate | – | keep policy; feed native data | List parity | MCP SPECIFIC |
| M31 | `actor-multiclass-spells.mjs` · singleClassSlots L25, planMulticlassSpells L35 | Per-class spell picks and level caps in multiclass | `SpellcastingModel#computeProgression` (single-class view), `preparation.max` | multiclass_actor | – | replace calculators | Parity | DUPLICATED |
| M32 | `actor-multiclass.mjs` · PRIMARY L5, planMulticlass L15 | Multiclass prerequisite table; level cap | class `system.primaryAbility` (class.mjs:53) — enforcement GAP; `CONFIG.DND5E.maxLevel` (config.mjs:4227) | multiclass, ability-reconstruction | – | read `primaryAbility`; keep the gate | Table parity | DUPLICATED |
| M33 | `subclass-spells.mjs` · verifySubclass L29, traceAlwaysPrepared L47, subclassAlwaysPrepared L96, classAlwaysPrepared L100, THIRD_CASTER_WIZARD_LIST L104 | Verify always-prepared grants against official sources | none for verification (grants applied by `ItemGrantAdvancement`) | validate | – | keep (audit) | – | GAP |
| M34 | `imported-2024-spells.mjs` · isImportedPhb2024Spell L19, eligible2024ClassSpells L31, verifyExactSpellSource L68, eligible2024AdvancementSpells L91 | Which imported spells count as 2024 book sources | none (provenance policy) | advancement, spells, validate | – | keep policy | – | MCP SPECIFIC |
| M35 | `cast.mjs` · loc L13, spellChanges L24, ensureCastSpells L56 | Create cached spell copies for Cast activities (+ spell-changes enchantment) | `ActivitiesTemplate#onCreateActivities` (activities.mjs:407) / `CastActivity#getCachedSpellData` (cast.mjs:118) | advance, add_from_compendium | races a same-user browser | delete (native creation does it) | Cached copy equality | DUPLICATED |
| M36 | `scroll.mjs` · scrollFromSpell L18 | Build a spell scroll (hard-coded scroll ids and DC/attack table) | `Item5e.createScrollFromCompendiumSpell` (item.mjs:1549) / `createScrollFromSpell` (:1416); `CONFIG.DND5E.spellScrollIds/Values` (config.mjs:3421/3441) | add_from_compendium | – | delete | Scroll equality | DUPLICATED |

### 4.2 Character workflows, validators, migration helpers

| # | Module · functions | Behaviour | Native equivalent | Used by / deps | Security | Migration | Parity test | Class |
|---|---|---|---|---|---|---|---|---|
| M37 | `actor-validate.mjs` · validateActor2024 L48, recordedGrantOrigin L534 | 2024 audit (see `validate_actor`) | partial native warnings; no certification | validate_actor, build, rebuild | – | keep; native inputs | – | GAP |
| M38 | `advancement-audit.mjs` · auditRecordedAdvancements L33 | Verify recorded decisions against sources | none | validate | – | keep | – | GAP |
| M39 | `character-certification.mjs` · certificationFacts L30, reviewExpected L77, planCertificationRecipe L94, replayCertificationRecipe L163 | Private test-world certification recipes (guarded by `scripts/integration-guard.mjs`) | none | `scripts/certify-characters.mjs` | test-world guard | keep; compute facts from native snapshots | – | MCP SPECIFIC |
| M40 | `actor-complete.mjs` · planCompletion L44, stepsOf L115, applyCompletion L130 | Completion of owed grants, choices, uses and lists | `AdvancementManager.forNewAdvancement` (:194), `.forModifyChoices` (:286) | complete_actor, validate | – | replace | – | DUPLICATED |
| M41 | `actor-build.mjs` · planActorBuild L17, equipStartingItems L116 | Build preflight on the legacy planner; auto-equip heuristic | `AdvancementManager.forNewItem`; auto-equip: none (GAP part) | build_actor | – | replace planner; keep heuristic | – | DUPLICATED |
| M42 | `actor-rebuild.mjs` · planActorRebuild L15, reconcileActorItems L71, copyResidualItems L97, copyResidualActorEffects L148, syncRebuiltItemState L175, compareRebuiltItemDetails L220 | Rebuild orchestration and residual copies | none (orchestration) | rebuild_actor | – | keep; native executor | – | MCP SPECIFIC |
| M43 | `actor-edit.mjs` · preparedMax L9, checkEquipment L28, planActorEdits L55 | Edit planning, limits, equipment rules | `preparation.max`, `proficiencyMultiplier`, `_preparationWarnings`; swap timing GAP | edit_actor | – | replace calculators | – | DUPLICATED |
| M44 | `actor-progress.mjs` · captureActorState L9, summarizeLevelPlan L41, actorStateRestorePlan L58, restoreActorState L73 | Actor-state capture/restore with conflict detection | none | progress/multiclass/edit/rest/complete, snapshots | – | keep | – | MCP SPECIFIC |
| M45 | `actor-migration-2024.mjs` L42 + `migration-chronology.mjs` L8 | 2014→2024 migration inventory and chronology | none | migration_blueprint_2024 | – | keep | – | GAP |
| M46 | `choice-recovery-2024.mjs` · recordedMigrationInventory L15, recoverBuildChoices L278 | Map recorded choices into the 2024 planner's keys | none (would map to native step keys) | build, progress, migration | – | keep; retarget to native `step.key` | – | GAP |
| M47 | `ability-reconstruction.mjs` L90 + `ability-constraints.mjs` L91 + `reviewed-feat-rules.mjs` L6 | Bounded search for pre-origin ability scores and feat order; hard-coded reviewed feat ability prerequisites | `FeatData#validatePrerequisites` covers items/level/repeatable only (feat.mjs:400); ability prerequisites not modelled (GAP); class primary abilities in `primaryAbility` | migration_blueprint_2024 | hard-coded rules data (review burden) | keep; read class data natively | – | GAP |
| M48 | `advancement-replay.mjs` · recordedActorChoices L110, advancementBlueprint L178, compareAdvancementSheets L264 | Extract decisions; compare sheets | reads native `Advancement#value`; comparison over native snapshots | blueprint, rebuild, compare | – | keep | – | MCP SPECIFIC |
| M49 | `root-sources-2024.mjs` (L13/32/57) + `book-sources.mjs` (L26/48) + `edition.mjs` (L10/67/90) | Provenance and edition policy for roots, books and imports | discovery via `dnd5e.registry.classes/subclasses/species/backgrounds` (registry.mjs:1020); policy: none | many | – | keep policy; native discovery | – | MCP SPECIFIC |

### 4.3 Data access, adapters, maintenance

| # | Module · functions | Behaviour | Native equivalent | Used by / deps | Security | Migration | Parity test | Class |
|---|---|---|---|---|---|---|---|---|
| M50 | `compendium-search.mjs` L15 + `pack-catalog.mjs` L3/L10 + `document-read.mjs` L9 | Search, index and read helpers | `getIndex`, `CompendiumBrowser.fetch`, `fromUuid` | compendium tools, get_document | restricted session | keep; wrap native | – | WRAPPER |
| M51 | `inventory-acquisition.mjs` · planInventoryAcquisition L17, acquireInventory L56 | GM exact-source acquisition with book verification | `fromCompendium` + `createDocuments` | give_loot | GM-only | keep; native executor | – | WRAPPER |
| M52 | `repair.mjs` · fixId L17, idIssues L28, sanitizeItemData L51, itemWarnings L101, scanAndRepair L144, planKeepIds L219 | Fix invalid embedded IDs before raw writes; scan/repair packs, items, actors | none (DataModel validation rejects; no repair) | 10 modules | – | keep scan/repair as maintenance; drop pre-write sanitisation once writes are native (if native validation suffices, U7) | – | GAP |
| M53 | `sync.mjs` · itemDiff L20, syncUpdate L42, syncItems L170 | Complete items from their source pack | none | gm_sync_items | – | keep | – | GAP |
| M54 | `patches.mjs` L42/L61 + `patchrun.mjs` L11/46/52 | Known data corrections, applied at import and on demand | none | add_from_compendium, advance, rebuild, gm_patch_items | runtime mutation of imported content | keep as one-shot maintenance; persist fixes in source packs; remove import-time patching | – | GAP |
| M55 | `corpus.mjs` (L65/83/153/213/248) + `texts.mjs` (L8/65/137/196) | Text corpus for audit/search/references; `applyBabele` emulates Babele | none (applyBabele duplicates Babele) | audit_translation, search_text, find_references, roll_table | restricted reads | keep | – | MCP SPECIFIC |
| M56 | `snapshots.mjs` (L51/93/105/118/144/160/174/185) | Recovery snapshots | none | write tools | 0600 files; visibility rules | keep | Restore hash | MCP SPECIFIC |
| M57 | `foundry.mjs` · FoundrySession L37 (login L38, broadcast L81, doc L122, worldData L149, upload L180) | Headless socket client: browser-like login with the user's credentials, `modifyDocument`, world data, files | the native runtime uses core collections; persistence transport stays | everything | identity = the user's own Foundry login; its session cookie is reused by the native worker | keep as transport; route business operations to the native runtime | – | WRAPPER |
| M58 | `tool-context.mjs` · findActor L27, findItem L45, whisperFor L55, postChat L69, applyOverrides L81, lootWeight L93, scopedBuildValidation L112 | Name resolution, chat posting, roll-mode mapping | `ChatMessage.create` + `getSpeaker` / `applyRollMode`; `convertWeight` | all tools | name lookup through the restricted session | keep (wrap native chat) | – | WRAPPER |
| M59 | `chat-history.mjs` (L3/L8) + FoundrySession chat cache (`foundry.mjs:96-121`) | Incremental chat cache (server ignores `$gte`) | native `game.messages` kept live by the socket | list_documents, agent bridge | – | keep | – | MCP SPECIFIC |
| M60 | `character-write-boundary.mjs` L5/L25 + `chat-privacy.mjs` L5/8/15 + `tool-profiles.mjs` L25/39 | Workflow guardrails (no generic character writes, bridge reply-only, profiles) | none (Foundry authorises documents, not workflows) | dispatcher | guardrail, not authorization | keep | – | MCP SPECIFIC |
| M61 | `rules-api.mjs` + `rules/*` + `rules-index/` | Rules corpus | none | rules tools | access policy | keep | – | MCP SPECIFIC |
| M62 | `http-server.mjs` + `http-session.mjs` + `oauth.mjs` + `upload.mjs` + `security.mjs` | HTTP/OAuth, session leases, SSRF-safe upload, prototype-safe paths | none | transport | credentials encrypted at rest (`oauth.mjs:24`) | keep | – | MCP SPECIFIC |
| M63 | `tool-definitions.mjs`, `tool-dispatch.mjs`, `tool-english.mjs`, `response-aliases.mjs`, `paging.mjs`, `i18n.mjs`, `tool-usage-metrics.mjs`, `instructions.mjs`, `server.mjs`, `server-version.mjs` | MCP protocol surface | none | – | – | keep (clean descriptions, §5) | – | MCP SPECIFIC |

### 4.4 Native advancement engine (merged, experimental, off by default)

| # | Module · functions | Behaviour | Native equivalent | Used by / deps | Security | Migration | Parity test | Class |
|---|---|---|---|---|---|---|---|---|
| N1 | `native-advancement.mjs` · nativeAdvancement L6-51 | Gate (`FOUNDRY_NATIVE_ADVANCEMENT=1`), argument allow-list, one global lock, fork a worker with the caller's session cookie, 640 MB heap, 120 s kill | — (launcher for the native runtime) | `advance` with `engine: "native"` | runs as the caller; stripped env; serialised | keep; evolve into a pooled runtime (U1) | `scripts/test-native-advancement.mjs` (argument gate) | WRAPPER |
| N2 | `native-client/foundry-client.mjs` · bootFoundryClient L8 + `browser-env.mjs` + `http-loader-hooks.mjs` + `worker.mjs` | Boot the unmodified Foundry client + dnd5e + modules in jsdom as the caller; verify identity; same-origin scripts only (`foundry-client.mjs:38`) | the engine itself (core + dnd5e + modules) | native-advancement | executes all module code with Node privileges (U4) | keep; sandbox | Boot/identity tests | NATIVE |
| N3 | `native-client/run.mjs` · runNativeAdvancement L3-39 | Ownership and source checks, `AdvancementManager.forLevelChange/forNewItem`, `fromCompendium` | dnd5e AdvancementManager (:241/:386); core `Document#canUserModify` (L15043), `testUserPermission`, `WorldCollection#fromCompendium` | worker | native permission checks | keep | Per-fixture native vs legacy parity | NATIVE |
| N4 | `native-client/advancement-driver.mjs` · installAdvancementDriver L13, enableClientAdvancements L42, AdvancementSession L52, captureBrowse L141, browserResults L155, describeStep L169, validateDecision L268 | Headless adapter: auto-apply, describe steps/options from flow contexts and the CompendiumBrowser, validate decisions as the flow screens do, preview by vetoing `dnd5e.preAdvancementManagerComplete`; client-only `disableAdvancements` override | dnd5e flows (`*-flow.mjs`), `TraitAdvancement#unfulfilledChoices` (trait.mjs:314), `CompendiumBrowser.fetch` (:1127), dnd5e hooks | run.mjs | invalid decisions refused, never clamped | keep; `validateDecision` mirrors UI checks and needs parity tests against the flows | Decision acceptance/refusal equals the flow UIs | WRAPPER |

---

## 5. Agent instructions: rules the model is told to apply

Sources: `foundry-ai-agent/AGENTS.md` (loaded through `opencode.json` `instructions`), the MCP server
instructions sent to every client (`src/instructions.mjs`), and the tool descriptions the model reads
(`src/tool-definitions.mjs`, `src/tool-english.mjs`). `opencode.json` itself only sets permissions
(filesystem/shell/web denied, GM tools and `send_chat` denied to the player agent) and imposes no game
rule. `lib/rules-guard.mjs` enforces citations for rules answers (Q&A, not engine execution).

| ID | Source | What the model is told to apply | Should be owned by | Recommendation |
|---|---|---|---|---|
| I1 | `AGENTS.md:10-11`; `instructions.mjs:9` | The world is 2024-only; never mix 2014 mechanics | dnd5e `rulesVersion` setting (dnd5e:settings.mjs:101) + item `system.source.rules` | Engine-owned: tools execute with the world's configured rules and report the version; keep the sentence only for rules Q&A answers |
| I2 | `instructions.mjs:10` | A compliant sheet holds everything the rules grant at its level, nothing less or more; player choices are asked | `AdvancementManager` (`forNewItem`/`forLevelChange`/`forNewAdvancement`) grants and validates | Engine-owned: replace by a tool contract ("progression tools return the decisions dnd5e requests; relay them to the player") |
| I3 | `instructions.mjs:12`; `AGENTS.md:110-111` | After any character change run `validate_actor`; a `missing_entitlement` warning means run `complete_actor` | native advancement validation at decision time; completeness via `forNewAdvancement` | Engine-owned: remove the remediation loop after migration; keep `validate_actor` as an optional provenance audit |
| I4 | `AGENTS.md:80-82, 90-94` | Build level 1, then advance one class level at a time in the chosen order, with embedded class IDs and explicit 2024 choices | `AdvancementManager.forLevelChange` step sequencing | Engine-owned: the model only supplies decisions keyed by the native `step.key` |
| I5 | `tool-definitions.mjs:150` (`advance`); `tool-english.mjs:29, 181` | Encode dnd5e internal decision shapes (trait keys, ASI objects, item arrays + spell ability, subclass UUID, size key, `spells:*` replacement objects) | flow contexts and `Advancement#apply` data contracts | Engine-owned: tools return options + decision schema per step (the native engine already does) |
| I6 | `tool-definitions.mjs:56` (`roll`) | Build advantage/disadvantage into formulas (keep-highest / keep-lowest) | `D20Roll` advantage modes | Engine-owned for checks/attacks (use `check`/`use_item` flags); keep formulas only for free-form rolls |
| I7 | `tool-definitions.mjs:61, 67` (`check`, `use_item`) | Decide advantage/disadvantage | `D20Roll` + condition/effect roll modes, exhaustion reduction | Engine-owned: the model passes only GM-adjudicated situational advantage; the engine merges the rest |
| I8 | `tool-definitions.mjs:86`; `tool-english.mjs:16` (`rest`) | Enumerated rest benefits, ≥ 1 HP precondition, time not tracked | `Actor5e#shortRest/longRest`, `CONFIG.DND5E.restTypes`, `restVariant` | Engine-owned: description should say "delegates to dnd5e rest"; drop the rule list |
| I9 | `tool-definitions.mjs:186`; `tool-english.mjs:196` (`edit_actor`) | Which classes may change prepared spells after a long rest; one swap per call for some classes; rest timing untracked | limits: `spellcasting.preparation.max`; timing: not tracked natively | GAP policy: keep as an explicit, server-enforced guard; take limits from the engine |
| I10 | `AGENTS.md:101-105` | Use `edit_actor` for class-specific spell preparation "after the appropriate Long Rest" | as I9 | GAP policy: same as I9 |
| I11 | `tool-definitions.mjs:175` (`multiclass_actor`); `tool-english.mjs:181` | Multiclass prerequisites, level cap 20, shared slots never unlock higher spell levels for a class | `primaryAbility` data, `CONFIG.DND5E.maxLevel`, slot model | Engine-owned (data); the prerequisite gate stays a GAP policy reading native data |
| I12 | `AGENTS.md:114-115`; `tool-definitions.mjs:77` (`apply_damage` overrides/multiplier) | Propose, then validate damage; choose multipliers (half, none, double) | `Actor5e#calculateDamage/applyDamage` options; save-for-half from activity damage settings | Engine-owned computation; keep the human confirmation step as a wrapper |
| I13 | `AGENTS.md:124` | Distinguish current vs maximum resources and calculated vs recorded statistics | prepared data exposes explicit `value`/`max`/`spent` | Engine-owned: native snapshots make the instruction unnecessary |
| I14 | `tool-definitions.mjs:129`; `tool-english.mjs:26` (`give_loot`) | Pounds convert to kilograms by halving | `convertWeight` / dnd5e_fr-FR converters | Engine-owned: convert in the tool; remove from the description |
| I15 | `tool-english.mjs:109` (+ `ability_method`, `class_order`) | Six base scores, integers 3–18, before background increases | no native character-creation score method | GAP policy: keep, validated server-side |
| I16 | `instructions.mjs:9`; `tool-english.mjs:22` | Imported (Plutonium) content is the official book text | provenance policy (`book-sources.mjs`) | MCP policy: keep, documented as provenance, not as a game rule |
| I17 | `AGENTS.md:83-89, 95-100` | Reconstruction reasoning (ability solving, unique/multiple/incompatible results, never invent history) | GAP tooling (`migration_blueprint_2024`) | GAP policy: keep |
| I18 | `AGENTS.md:12-63`; `lib/rules-guard.mjs` | Every rules answer cites a retrieved 2024 passage | not an engine concern (Q&A) | MCP policy: keep |
| I19 | `docs/P3_QUALIFICATION.md:34-46` | Qualification scenarios judge rules outcomes (rest recovery, sheet HP, combat rolls, spell consumption) | dnd5e engine output | Test artefact: convert into parity tests against native results |
| I20 | `AGENTS.md:73-79, 106-109` | Use workflow tools, never generic CRUD to bypass character workflows; no GM tools for players | MCP guardrails (`character-write-boundary.mjs`, profiles) | MCP policy: keep |
| I21 | `tool-english.mjs:31, 33, 39, 165`; `tool-definitions.mjs:150` | Long-rest preparers receive their whole class list unprepared, limited to the class's own slot levels | product decision implemented by `class-spell-access.mjs` | MCP policy: keep as tool behaviour on native data (`SpellListRegistry`, native slots), not as a model rule |

Summary: 12 engine-owned (I1–I8, I11–I14), 4 GAP policies (I9, I10, I15, I17), 4 MCP policies
(I16, I18, I20, I21), 1 test artefact (I19).

---

## 6. Open questions (UNKNOWN)

| ID | Question | Why it matters | Blocks | Status (2026-12-07) |
|---|---|---|---|---|
| U1 | Runtime identity and pooling for all tools. Today: one worker per call, ~12 s boot, ~0.7–0.8 GB, global lock. Options: per-user warm pool with TTL; a shared impersonating runtime is not acceptable (loses server-side authorisation). | Interactive tools cannot pay a 12 s boot; memory caps the number of concurrent users. | roll, check, use_item, apply_damage, rest, read model | Partly resolved (#155): one client per user, reused, under 1 s per call; one worker per service. |
| U2 | `activeGM` election when the worker runs as a GM or assistant GM (core `Users#activeGM` L47308). | A booted GM worker may run world automation (combat turn events, module GM handlers) while alive. | any native call by GM accounts | Mitigated (#157): no module automation in the worker; core GM turn events remain while a GM worker is alive. |
| U3 | Same-user double execution: a browser and a worker of the same user are both originating-user clients. | Duplicate side effects (cached Cast spells, concentration prompts, status effects). | all native writes | Mitigated (#157) for modules; core originating-user handlers of native writes are intended (they are what a browser runs). |
| U4 | Worker sandboxing and module compatibility: all system/module scripts run with Node privileges; which installed modules (Babele, dnd5e_fr-FR, Plutonium, DAE…) behave headlessly. | Supply-chain/host exposure; silent behaviour differences. | production enablement | Mitigated (#157): module allowlist and Node permission model. |
| U5 | Babele / dnd5e_fr-FR API for translating already-embedded items and units (Babele is not in the vendored sources). | Decides whether `localize_actor` is replaced or deleted. | localize_actor, translateDoc | Open. |
| U6 | Imported content: can the importer module be driven headlessly, or are persisted data corrections enough (decided direction)? | Fate of `synth.mjs`, `preferOfficialClass`, `retrofitClass`. | complete_actor, advance on imported classes | Decided: persisted data corrections (correctifs module), Plutonium importer not driven. |
| U7 | Native cleaning of legacy shapes: do native creates/updates normalise `sourceClass`, `preparation.mode`, invalid IDs, and do existing world documents need a one-time migration? | Parity and the need for `repair.mjs` pre-write sanitisation. | spells, validate, repair | Open. |
| U8 | Headless dialogs: every native action used (rolls, rest, use, damage, combat) must run with dialogs disabled and never wait on UI. Proven only for the AdvancementManager. | A hidden dialog would hang the worker until the 120 s kill. | every migrated action | Resolved for rolls, checks, rests, item use and damage (2026-12-09): dnd5e's no-dialog options, plus a guard that stops any action opening a window and bounds it to 45 s. Combat management not migrated. |

---

## 7. Prioritized migration list

0. **Prerequisites (P0):** settle U1–U4 and U8; build a parity harness on the staging world (fixtures
   per class/level/multiclass/NPC; run legacy and native; compare `toObject()` and prepared data).
1. **Native read model** — serialise the prepared actor (`prepareData` output) and replace `sheet`,
   `derive`, `checkBonus`, `armorClass`, `slotMax`, `withEffects`, `uses.mjs`, `character-hp.mjs` in
   `actor_sheet`, `compare_actors`, `validate_actor`, multiclass previews and rest. Read-only, highest
   fan-out, lowest risk.
2. **Advancement** — make `engine: "native"` the default after parity; port `progress_actor`,
   `multiclass_actor`, `build_actor`, `rebuild_actor`, `complete_actor` (`forNewAdvancement` /
   `forModifyChoices`) onto it; persist data corrections for imported content; then delete
   `advancement.mjs` plan/apply, `synth.mjs` runtime, `cast.mjs`, `normalizeLegacySpellPreparation`.
3. **Actions** — `use_item` + `apply_damage` → `Item5e#use` / `Actor5e#applyDamage` (restores
   concentration, bloodied, crit settings and visibility; closes the target-data exposure).
4. **Rest** → `Actor5e#shortRest` / `longRest` / `rollHitDie`.
5. **Rolls** — `check` → `Actor5e#roll*`; `roll` → `Roll`.
6. **Spell data** — `dnd5e.registry.spellLists` + `spellcasting.preparation`; fix `sourceClass` →
   `sourceItem` reads everywhere (likely live divergence today).
7. **Imports** — `add_from_compendium` and `give_loot` acquisition → `fromCompendium` +
   `createDocuments` (+ `forNewItem`), `createScrollFromCompendiumSpell`, `applyEnchantment`, `Award`.
8. **Generic CRUD and snapshot restore** → native `Document.*Documents` executor so the dnd5e lifecycle runs.
9. **Permissions** — `access.mjs` and `gm_permissions` → native `getUserLevel` / `testUserPermission`
   (security parity suite first; keep the fail-closed envelope).
10. **Translation** — Babele / dnd5e_fr-FR in the runtime for `localize_actor`, `translateDoc`, `get_document`
    (after U5).
11. **Core Foundry duplicates** — `roll_table`, `cards`, `gm_combat`, `gm_music` → `RollTable`, `Cards`,
    `Combat`, `Playlist` APIs.
12. **Instructions** — remove engine-owned rules (I1–I8, I11–I14) from `AGENTS.md`, `instructions.mjs`
    and tool descriptions; replace with the "decisions requested by the engine" contract; turn the P3
    scenarios into parity tests.

**Delete after migration:** `dnd5e.mjs` calculators (L13-719) and Babele/metric emulation (L725-1056),
`uses.mjs`, `formula-numeric.mjs`, `character-hp.mjs`, `rest-hit-dice.mjs`, `targets.mjs`, `tables.mjs`
helpers, `advancement.mjs` plan/apply/spellLists/trait pools, `synth.mjs`, `cast.mjs`, `scroll.mjs`,
`diagnose_2024_sources`.

**Keep (MCP SPECIFIC / GAP):** snapshots, paging, rules corpus, corpus search/audit/references,
guardrails and profiles, provenance policy, migration planners, maintenance tools (`gm_check_ids`,
`gm_sync_items`, `gm_patch_items`), starting-equipment application, multiclass prerequisite gate,
prepared-spell timing policy.

---

## 8. Status after the retirement of the legacy engine (P7)

Updated 2026-12-09. The character and game-action tools run only on the native engine (headless Foundry client running
dnd5e); they have no `engine` parameter and fail explicitly without `FOUNDRY_NATIVE_ADVANCEMENT=1`.

| Tool | P0 class | Now |
| --- | --- | --- |
| `advance`, `progress_actor`, `build_actor`, `complete_actor` | DUPLICATED | NATIVE only (AdvancementManager, native spellbook) |
| `actor_sheet` | DUPLICATED | NATIVE only (prepared data read model) |
| `roll`, `check`, `use_item`, `apply_damage`, `rest` | DUPLICATED | NATIVE only (dnd5e actions without dialogs) |
| `validate_actor` | GAP | NATIVE: dnd5e's preparation warnings and counts, native spellbook preview |
| `compare_actors` | DUPLICATED | NATIVE: diff of two prepared-data read models |
| `edit_actor` | DUPLICATED | NATIVE: dnd5e's item documents, clone preview with dnd5e's prepared counts |
| `multiclass_actor` | DUPLICATED | Removed (`progress_actor` with `class_source`) |
| `rebuild_actor`, `advancement_blueprint` | DUPLICATED / MCP SPECIFIC | Removed (`choices_from` on the native tools) |
| `migration_blueprint_2024` | GAP | Removed (served the legacy rebuild; 2014 → 2024 changes are the player's decision) |
| `diagnose_2024_sources` | DUPLICATED | Removed (spell lists are data read by dnd5e) |
| `roll_table`, `cards`, `gm_combat`, `gm_music` | DUPLICATED | Unchanged: core Foundry duplicates, §7 item 11 |
| `add_from_compendium` (Cast spells, `cast.mjs`), `give_loot` acquisition | DUPLICATED / WRAPPER | Unchanged: §7 item 7; `fetchUuid` no longer synthesises imported content |

§7 progress: items 1–6 are done (read model, advancement, actions, rest, rolls, spell data through
`dnd5e.registry.spellLists` and the native spellbook). The legacy modules listed in §7 "Delete after migration" are
deleted except the ones still serving items 7–11 (`cast.mjs`, `scroll.mjs`, `tables.mjs` dice, the Babele and
metric helpers of `dnd5e.mjs`, `targets.mjs` target resolution). The "Keep" list loses the migration planners, the
starting-equipment application, the multiclass prerequisite gate and the prepared-spell timing policy, retired with
the tools that used them ([NATIVE_FIRST_MIGRATION.md](NATIVE_FIRST_MIGRATION.md) §1, §4). Item 12 (agent
instructions) is the agent repository's part: the removed tools and the `engine` argument must leave its
instructions and profiles.

---

## Appendix A — Native API index (quick reference)

| Area | API | Location |
|---|---|---|
| Advancement | `AdvancementManager.forNewItem` / `forLevelChange` / `forNewAdvancement` / `forModifyChoices` / `forDeletedItem` | dnd5e:applications/advancement/advancement-manager.mjs:241 / 386 / 194 / 286 / 355 |
| Derived data | `prepareAbilities`, `prepareSkills`, `prepareArmorClass`, `prepareHitPoints`, `prepareInitiative`, `prepareMovement`, `prepareSpellcastingAbility` | dnd5e:data/actor/templates/common.mjs:313; creature.mjs:233; attributes.mjs:271 / 471 / 490 / 540 / 648 |
| Spellcasting | `Actor5e#_prepareSpellcasting`; `SpellcastingField.prepareData`; `SpellcastingModel#computeProgression` | dnd5e:documents/actor/actor.mjs:649; data/item/fields/spellcasting-field.mjs:41; data/spellcasting/spellcasting-model.mjs:225 |
| Spell lists | `dnd5e.registry.spellLists.forType` / `forSpell`; `SpellList#getSpells` | dnd5e:registry.mjs:717 / 704 / 914 |
| Rolls | `Actor5e#rollAbilityCheck` / `rollSavingThrow` / `rollSkill` / `rollToolCheck` / `rollInitiative` / `rollHitDie`; `BasicRoll`, `D20Roll`, `DamageRoll`; core `Roll#evaluate` / `toMessage` | dnd5e:documents/actor/actor.mjs:1602 / 1625 / 1363 / 1392 / 2003 / 2049; dnd5e:dice/*.mjs; core L34807 / L35460 |
| Item use | `Item5e#use`; `Activity#use` / `consume` / `rollDamage`; `AttackActivity#rollAttack`; `EnchantActivity#applyEnchantment`; `CastActivity#getCachedSpellData` | dnd5e:documents/item.mjs:751; activity/mixin.mjs:218 / 328 / 866; attack.mjs:83; enchant.mjs:152; cast.mjs:118 |
| Damage | `Actor5e#applyDamage` / `calculateDamage` / `applyTempHP` / `challengeConcentration` | dnd5e:documents/actor/actor.mjs:786 / 856 / 1119 / 1242 |
| Rest | `Actor5e#shortRest` / `longRest` / `initiateRest`; `CONFIG.DND5E.restTypes` | dnd5e:documents/actor/actor.mjs:2345 / 2356 / 2273; config.mjs:3005 |
| Items | `Item5e.createScrollFromCompendiumSpell`; `FeatData#validatePrerequisites`; `UsesField.prepareData` / `recoverUses` | dnd5e:documents/item.mjs:1549; data/item/feat.mjs:400; data/shared/uses-field.mjs:44 / 187 |
| Search | `CompendiumBrowser.fetch`; core `CompendiumCollection#getIndex` | dnd5e:applications/compendium-browser.mjs:1127; core L28327 |
| Currency | `Award.awardCurrency`; `CurrencyManager.transferCurrency` | dnd5e:applications/award.mjs:215; currency-manager.mjs:335 |
| Permissions | core `Document#getUserLevel` / `testUserPermission` / `canUserModify`; `CompendiumCollection#testUserPermission` | core L14986 / L15015 / L15043 / L28443 |
| World | core `RollTable#draw`, `Cards#draw/deal/pass/shuffle/recall`, `Combat#startCombat/nextTurn/previousTurn/endCombat`, `Playlist#playAll/stopAll`, `Scene#activate/pullUsers`, `Journal.show`, `ImagePopout#shareImage`, `Game#togglePause`, `FilePicker.upload` | core L59478; L48849 / L48689 / L48759 / L48867 / L48894; L51877 / L51938 / L51974 / L51994; L53898 / L54005; L57632 / L57612; L45264; L94970; L210203; L33752 |
