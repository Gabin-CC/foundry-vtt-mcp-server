# Native First — runtime architecture

> **Principle:** give the AI the ability to **use** Foundry, not to **reproduce** Foundry.
> **Status:** 2026-12-07; updated 2026-12-09 (P7: the legacy engine is retired, the native engine is the only one)
> and 2026-12-15 (certification layer removed, browser error semantics, Node 26 runtime).
> The decision is based on measurements on a private copy of the production world: Foundry v14.371, dnd5e 6.1.0,
> 22 active modules.

## 1. Problem

The MCP connects to Foundry as a client over socket.io and writes documents with `modifyDocument`. The Foundry
server only **persists** documents. Everything dnd5e does happens in a Foundry **client**:

- data models and migration;
- derived data (`prepareData`);
- document lifecycle handlers;
- the `AdvancementManager`, activities, rests and damage.

The MCP therefore grew its own copies of these mechanics. [NATIVE_FIRST_AUDIT.md](NATIVE_FIRST_AUDIT.md) lists them:
22 of the 53 tools were DUPLICATED. Since P7 the character and game-action tools run only in the native client and
the MCP's copies are deleted ([NATIVE_FIRST_MIGRATION.md](NATIVE_FIRST_MIGRATION.md) §4).

## 2. Options studied

| Option | Description | Native execution | Autonomous (no human client) | Verdict |
| --- | --- | --- | --- | --- |
| A. Server mechanisms | Foundry server APIs / socket events | No: persistence only, no dnd5e logic server-side | Yes | Insufficient. A written actor is not an executed advancement. |
| B/C. Native client runtime | The unmodified Foundry client (core, system, allowlisted modules) served by the Foundry server, booted in Node.js with jsdom | **Yes**: the installed `AdvancementManager`, hooks and validators run | **Yes** | **Chosen** (measured below) |
| D. Foundry module / connector | Code running in a connected browser (e.g. a bridge module) | Yes | **No**: needs an open GM or player tab | Rejected as the default. An earlier bridge was removed for this reason. |
| E. Existing MCP projects | Projects that delegate to a module running in a browser | Yes | No | Same limit as D |
| F. Headless browser | Chromium or Playwright | Yes | Yes | Not needed: B/C works without a browser. Kept as a last resort. |

## 3. Chosen architecture

```
AI client ──MCP──▶ MCP server (Node)                      Foundry server (v14)
                     │  access control, snapshots,          ▲   persistence, permissions,
                     │  rules corpus, tool contracts        │   module/system file serving
                     ▼                                      │
                   native-advancement.mjs ──fork/IPC──▶ native-client worker
                     (one worker per user,                 (jsdom + unmodified Foundry client,
                      idle/max-age bounds)                 the caller's own session, dnd5e + allowlisted modules)
```

- **Identity.** The worker reuses the **requesting user's Foundry session**. The Foundry server authorises
  every write for that user, exactly as for their browser. Server-side authorisation is never lost:
  no shared impersonating client exists.
- **Execution.** For an advancement, dnd5e builds the flow (`AdvancementManager.forNewItem` / `forLevelChange`),
  with `automaticApplication` for the steps that need no decision. The worker hooks
  `dnd5e.preAdvancementManagerRender` / `preAdvancementManagerComplete` / `advancementManagerComplete`.
  Where a decision is required, the MCP returns dnd5e's own options:
  - trait choices;
  - item pools;
  - the compendium browser selection with its filters;
  - spell-list membership;
  - prerequisites;
  - ASI points, cap and locks.

  The caller answers. The worker validates each answer with dnd5e's validators, previews it (the manager's
  actor clone, nothing persisted), then commits through dnd5e.
- **No fallback.** An unknown decision field, a decision key that matches no step, an engine error,
  a timeout or a lost connection is returned as an explicit error. There is no other engine to fall back to: without
  `FOUNDRY_NATIVE_ADVANCEMENT=1` the character and game-action tools refuse every call before any snapshot or write.
- **Least privilege.**
  - Only allowlisted modules run their code in the worker: translations by default (`FOUNDRY_NATIVE_MODULES`).
  - The worker runs under the Node permission model: it reads its own directory only, writes nothing and
    starts no process.
  - The worker gets no MCP secrets.
- **Isolation and cost.**
  - One worker per service, bound to one user.
  - Idle stop after 2 min, maximum age 10 min.
  - One operation at a time, 120 s timeout.
  - A worker that dies mid-operation is never retried automatically.
- **Runtime.** Foundry 14 needs Node 26 (`Map#getOrInsert`); the worker checks the required features before booting.
  It behaves like a browser page: an error in page code (a chat card that fails to render, a custom element callback,
  a detached rejection) is written to the MCP service journal and the client keeps running. Startup fails only when
  Foundry never reaches `ready` (or Babele never finishes translating), or on a permission-model violation. Missing
  generic Web APIs are added in `browser-env.mjs` / `dom-compatibility.mjs` (constructable stylesheets, form-associated
  custom elements…), never Foundry- or dnd5e-specific code. The worker's stderr goes to the operator's journal only.
- **Babele.** The worker waits for Babele's runtime translations before answering, and forces `shareSources: false`
  so that a GM's headless client never writes Babele's shared world setting.
- **Write journal.** Before the first real write of an MCP call (native or raw), a pending marker is created for the
  world; it is retired when the call completes. If a write was sent and its outcome is unknown (timeout, lost worker,
  partial result), the marker stays and further MCP writes to that world are refused until the operator checks Foundry
  and archives it. Loading the client and previews are not writes and never create it. `operation_id` makes a call
  idempotent (an ID already used is never replayed). Online restore is disabled: `snapshots restore` is advisory
  (`dry_run: true`).
- **What runs natively.** Every tool that changes game state calls Foundry's or dnd5e's own client code in the worker:

  | Tools | Foundry / dnd5e code |
  | --- | --- |
  | `build_actor`, `progress_actor`, `complete_actor`, `advance`, `edit_actor` | `AdvancementManager`, advancement flows, spellcasting model, item documents |
  | `actor_sheet`, `validate_actor`, `compare_actors` | prepared actor data and Foundry's count of invalid embedded items. A partial sheet reports `incomplete`, fails validation and returns `identical: null` on comparison. |
  | `roll`, `check`, `use_item`, `apply_damage`, `rest` | `Roll`, `Actor5e#roll*`, `Activity#use`, `Actor5e#applyDamage`, `Actor5e#shortRest/longRest` |
  | `gm_combat` | `Combat` creation, `startCombat`, `nextTurn`/`previousTurn`, `nextRound`/`previousRound`, `rollAll`/`rollNPC`/`rollInitiative` |
  | `roll_table` | `RollTable#drawMany`, `roll` + `toMessage` (compendium tables), `resetResults` |
  | `cards` | `Cards#draw`, `deal`, `pass`, `shuffle`, `recall` |
  | `gm_music`, `gm_pause` | `Playlist#playAll/playSound/stopAll/stopSound`, `Game#togglePause` |
  | `gm_token` | `Actor#getTokenDocument`, `TokenDocument` updates and deletes |
  | `gm_scene`, `gm_tile` | `Scene#activate`, `Scene#pullUsers`, `Scene` update (darkness), `Tile` creation on the scene |
  | `gm_show` | `Journal.showImage`, `Journal.show`, `Scene#pullUsers` (the preview only reads) |
  | `add_from_compendium`, `give_loot` | `fromCompendium`, `Item5e.createWithContents`, `createScrollFromSpell`, `EnchantActivity#applyEnchantment`, dnd5e's Cast activity spells; dnd5e `Award.awardCurrency` for currency (including starting wealth), embedded Item creation and private-aware chat for descriptive loot |
  | `create_documents`, `update_documents`, `delete_documents` | `Document.createDocuments/updateDocuments/deleteDocuments` (system `_preCreate`/`_preUpdate` hooks) |

  Still written directly by the MCP, because they carry no system mechanics: chat messages (`send_chat`, loot
  messages), and the GM maintenance tools that repair data (`gm_sync_items`,
  `gm_patch_items`, `gm_check_ids`, `localize_actor`).
- **Permissions only.** What may run is decided by Foundry (the caller's session, document permissions, roles) and by
  dnd5e's validators. There is no source catalogue, certification or qualification gate.

## 4. Measurements (private copy of the production world)

| Metric | Value |
| --- | --- |
| Boot to `ready` (allowlisted modules) | 13.7–18 s |
| Worker memory | ~0.7–0.8 GB RSS (V8 heap capped at 640 MB) |
| Calls after boot (decision, preview, commit, next level) | 0.0–0.4 s |
| Cleric 1 → 12 rebuild, native (POC) | 19.6 s |
| Light Domain cleric 1 → 17 with the correctif subclass | features, domain spells and recovery scale applied by dnd5e; `activity.use()` consumes Channel Divinity |
| Permissions | a player cannot reach a GM actor; commits on their own actor under their identity |

## 5. Content strategy

- **Classes:** the dnd5e base classes (`dnd5e.classes24`). Plutonium's class documents grant no class
  features: Plutonium builds them only inside its own actor importer.
- **Spells, feats, items:** Plutonium's world compendiums are the single source, with the official text and
  its translation.
- **Data gaps are fixed in data,** in a private content module (`correctifs-dnd5e-2024`), never by code in
  the MCP:
  - native subclasses for Plutonium subclasses that lack feature grants (the Light Domain is the first);
  - the **exhaustive 2024 class spell lists**, declared to dnd5e through `flags.dnd5e.spellLists`, which dnd5e
    merges with its SRD lists.
- **The `dnd5e.disableAdvancements` world setting** stays on for humans. Only the worker overrides it, in memory.

## 6. Roadmap

1. ~~Native read model: serialise prepared actor data and replace the MCP calculators in the read tools.~~ Done
   (`actor_sheet`, `validate_actor`, `compare_actors`).
2. ~~Port `progress_actor`, `build_actor`, `multiclass_actor` and `complete_actor` onto the native engine, then
   make it the default and delete the legacy advancement code.~~ Done (P7, 2026-12-09); `multiclass_actor` and
   `rebuild_actor` are superseded by `progress_actor` (`class_source`) and `choices_from`.
3. ~~Native actions: `Item5e#use`, `Actor5e#applyDamage`, rests, rolls.~~ Done, with headless dialog handling
   (audit U8); `edit_actor` writes through dnd5e's item documents.
4. ~~Generated native subclasses and backgrounds for the remaining Plutonium content; starting equipment in the
   native build.~~ Done (correctifs module; `build_actor` `equipment:class` / `equipment:background`).
5. ~~Agent instructions: remove the rules the engine now owns, the removed tools and the `engine` argument.~~ Done.
6. ~~Remaining MCP implementations outside character mechanics: imports (`add_from_compendium`, `give_loot`), roll
   tables, cards, combat and playlists (audit §7 items 7–11).~~ Done 2026-12-16 (#266–#271), plus tokens and the
   generic document tools.

See [NATIVE_FIRST_AUDIT.md](NATIVE_FIRST_AUDIT.md) §6–§8 for the open questions, the prioritized list and its status.
