# Foundry VTT MCP Server

A headless [Model Context Protocol (MCP)](https://modelcontextprotocol.io) server for [Foundry VTT](https://foundryvtt.com), focused on D&D 5e and tested with Foundry v13/v14. It connects to a running world through Foundry's login and socket.io protocol—**no GM browser tab or custom Foundry module is required**.

Each player connects with **their own Foundry account**. Foundry permissions still apply: players can access the documents they are allowed to use, while GM-only tools require the appropriate role.

> This repository contains the **public MCP server**, not adventure content or translations. Private Babele translations and campaign compendiums are optional, independently installed Foundry modules. The server can work without them.

> **v2.0.0 candidate:** breaking permission and pagination changes. Shared GM credentials with a player audience are rules-only; world operations require personal credentials. The systemd template keeps the rules corpus outside the checkout. See [upgrade and release gates](docs/RELEASE_NOTES_v2.0.0.md).

## What it can do

| Area | MCP tools |
| --- | --- |
| World and documents | `world_info`, `list_documents`, `get_document`, `create_documents`, `update_documents`, `delete_documents` |
| Safe changes and large results | `snapshots`, `next_page` |
| Search and diagnostics | `search_text`, `find_references`, `audit_translation` |
| Indexed D&D books | `rules_list_sources`, `rules_search`, `rules_read_page` (SRD + locally indexed private PDFs, role-filtered) |
| D&D 5e characters (native engine) | `actor_sheet`, `validate_actor`, `compare_actors`, `advance`, `progress_actor`, `build_actor`, `complete_actor`, `edit_actor` |
| Game actions (native engine) | `roll`, `check`, `use_item`, `apply_damage`, `rest` |
| Inventory | `give_loot` |
| Compendiums | `list_packs`, `search_compendium`, `get_compendium_entry`, `add_from_compendium`, `localize_actor` |
| Other world features | `roll_table`, `cards`, `upload_file`, `send_chat` |
| GM and assistant-GM actions | `gm_scene`, `gm_music`, `gm_show`, `gm_permissions`, `gm_tile`, `gm_token`, `gm_combat`, `gm_pause`, `gm_check_ids`, `gm_sync_items`, `gm_patch_items` |

Highlights:

- `list_documents` supports filters, selected fields, stable `_id` ordering, and cursor/offset pagination. Large rule responses use revision-scoped JSON pages retrievable with `next_page`; GM world results can also be paged. Players must use fresh `list_documents` cursors or targeted `get_document` paths for world data, since cached world pages cannot revalidate ownership.
- For incremental chat, use `list_documents` with `type: "ChatMessage"` and `since_timestamp: <Unix milliseconds>` (inclusive). Results are sorted by `timestamp` (falling back to `_stats.createdTime`), then `_id`; `latest_timestamp` reports the highest observed time. Pass `next_cursor` to fetch subsequent pages. Without the filter, existing full-history and ID-order behavior is unchanged.
- `FoundrySession.doc("get", "ChatMessage", { query: { timestamp: { $gte: T } } })` supports the same filter without repeating a full Foundry socket read on every call: it caches an initial full read, consumes `modifyDocument` change broadcasts, and refreshes from Foundry periodically (15 seconds by default) in case broadcasts were missed. A new login starts with an empty cache. This optimization is in the MCP session client, not a change to Foundry's database query engine.
- Write tools support non-mutating previews where indicated; updates and deletions create recovery evidence before writing. `snapshots` can inspect earlier values and preview recovery; online restore is disabled until atomic external-writer protection is verified.
- **Character and game-action tools run only on the [native engine](#native-engine)**: dnd5e itself, in a headless Foundry client, advances characters, prepares their data, rolls, consumes resources, rests and applies damage. The MCP computes no game mechanics.
- Compendium lookups can use French or English names when compatible Babele translations are installed. `localize_actor` can apply translations and metric units to an existing actor.
- `rules_search` queries the already-built BM25 index in short passages (up to eight results, 1,300-character passages); `rules_read_page` reads an exact indexed PDF page in 6,000-character windows. The PDFs are never uploaded to the MCP server or returned in bulk.
- `gm_show` supports recipient selection and a preview. `gm_permissions` reports what players can view or modify.
- `gm_sync_items` and `gm_patch_items` preview changes by default and require explicit application.

Tool **names and discovery descriptions are in English**. Some response keys, legacy argument values, enum values, and Foundry-specific status labels remain in French for backward compatibility. Renaming those fields requires an explicitly versioned protocol migration. See [CONTRIBUTING.md](CONTRIBUTING.md).

The Native First migration and its residual limits are tracked in [docs/NATIVE_FIRST_MIGRATION.md](docs/NATIVE_FIRST_MIGRATION.md) and [docs/NATIVE_FIRST_LIMITATIONS.md](docs/NATIVE_FIRST_LIMITATIONS.md).

Full-text compendium searches (`search_text`), translation audits and reverse-reference lookups cache compendium text for up to 10 minutes within the authenticated session, role and effective pack access level. Player tools refresh the pack authorization view per request, and keep catalog indexes request-local. A revoked or downgraded pack cannot return a previously cached full-text view. Requests already in flight cannot be recalled.

## Native engine

The character tools and game actions run the **installed dnd5e system** in a headless Foundry client: the unmodified
Foundry core, system and allowlisted modules, loaded from the Foundry server into Node.js/jsdom, with no browser and
no connected GM tab. The MCP validates arguments, resolves names, applies access and targeting rules, takes snapshots
and shapes the output; dnd5e does the rest. There is no other engine: since the retirement of the MCP's own
calculators (Native First, phase P7), these tools have no `engine` parameter and **fail with an explicit error when
the native client is disabled**.

- **Enabling:** set `FOUNDRY_NATIVE_ADVANCEMENT=1` on the service (its dependency, jsdom, is a regular dependency
  installed by `npm ci`). Without it, `advance`, `progress_actor`, `build_actor`, `complete_actor`, `actor_sheet`,
  `validate_actor`, `compare_actors`, `edit_actor`, `roll`, `check`, `rest`, `use_item` and `apply_damage` answer
  "The native client is disabled on this MCP service", before any snapshot or Foundry write.
- **Identity:** the client reuses the requesting user's Foundry session. Foundry permissions apply unchanged, and a
  player can only change actors they own.
- **Isolation and latency:** at most one forked worker, bound to one Foundry user and reused only for that user.
  The first call boots the client in about 15–18 s; later calls answer in under a second. The worker stops after
  `FOUNDRY_NATIVE_IDLE_MS` without use (default 2 min) and after `FOUNDRY_NATIVE_MAX_AGE_MS` (default 10 min).
  Native operations run one at a time; the others wait in arrival order (at most `FOUNDRY_NATIVE_QUEUE_MAX`
  waiting, default 8, each for at most `FOUNDRY_NATIVE_QUEUE_WAIT_MS`, default 3 min) instead of being refused.
  Each operation has a 120 s timeout and a bounded heap (about 0.7–0.8 GB RSS). The worker gets no MCP secrets.
  A worker that dies is never retried automatically: it may have been in the middle of a commit.
- **Least privilege:**
  - Only the modules an operation needs run their code in the worker: the translation modules by default
    (`FOUNDRY_NATIVE_MODULES`, default `lib-wrapper,babele,dnd5e_fr-FR,foundryvtt-dnd5e-fr`). Other active
    modules keep their packs, languages and settings, but their scripts do not run, so automation, socket and
    UI modules never act as an extra client of the user.
  - The worker runs under the Node permission model: it can read its own directory and the installed
    dependencies only, writes nothing and starts no process.
- **Recovery:** existing-actor advancement, completion, edits and rests save pre-write actor evidence and observe the post-state inside a process-local transaction. Not every mutation has a full actor snapshot (notably build, use, damage and world tools). Native and raw MCP mutation transports create a durable pending marker before sending a write; a write whose outcome is unknown blocks further MCP writes to that world until the operator checks Foundry. Loading the native client is not a write. Online restore is disabled; `snapshots restore` requires `dry_run: true` and is advisory. See [architecture](docs/NATIVE_FIRST_ARCHITECTURE.md) §3.
- **Content:** sources without native advancements (importer-only content, such as Plutonium classes) are not
  reconstructed by the MCP: fix them in data (see [NATIVE_FIRST_ARCHITECTURE.md](docs/NATIVE_FIRST_ARCHITECTURE.md) §5).

### Characters

- **`advance`:** one advancement per call: a compendium `source.uuid`, or an owned class (`item`) with the explicit
  next `level`. dnd5e's own steps, options and checks are returned as `decision_required` (a `step.key` and a
  decision shape). Pass the answers in `choices`. The call returns a `preview` by default (dnd5e's manager on an
  in-memory clone); `apply: true` commits through dnd5e.
- **`progress_actor`:** one class level per call: an existing class (`item` + `level`), or a new class, including a
  multiclass, through `class_source`. The MCP no longer adds its own multiclass prerequisite gate (see the
  [limitations](docs/NATIVE_FIRST_LIMITATIONS.md)). After a commit it returns
  the spellbook decisions that the level opens, to answer with `complete_actor`.
- **`build_actor`:** creates a character as a user would. It drops the species, the background and the class from
  compendiums, lets dnd5e ask its choices, then adds the class levels and the spellbook. The preview chains dnd5e's
  managers on in-memory actor clones, so nothing is written; `apply: true` creates the sheet and replays the same
  choices.
- **`complete_actor` (class spellbook):** completes each spellcasting class from dnd5e's own data:
  - the registered class spell lists, including the complete 2024 lists of the private correctifs module;
  - the spell levels the class reaches on its own, from dnd5e's spellcasting progression;
  - the class preparation formula and dnd5e's prepared-spell count.

  Cantrips and prepared spells are player decisions (`spellbook:<class>:cantrips` / `:prepared`, arrays of spell
  identifiers). Cleric, Druid, Paladin and Ranger also receive their whole accessible list unprepared: this is MCP
  policy, not engine logic. When a list holds the same spell from several compendiums, the world's copy is
  preferred. Pact Magic uses dnd5e's Pact model (slot level, `pact` method). The Wizard chooses spellbook entries
  (`spellbook:wizard:spellbook`), then prepares from the spellbook. A native class ScaleValue
  `spellbook-size` supplies the count when available. Without it, `count: null` asks for the explicitly
  confirmed list, including `[]` for no additions. The audit reports that count as unverified. Copying costs
  and time are left to the table.
- **`give_loot` (GM)** previews all forms by default. Write only with explicit `apply: true`.
  Compendium acquisitions use their exact UUIDs. Descriptive loot uses embedded Item creation and
  currency goes through dnd5e’s `Award.awardCurrency`. Do not mix currency aliases or item types.
- **Rebuilding from another character (`choices_from`):** `build_actor`, `progress_actor`, `advance` and
  `complete_actor` accept `choices_from` (an actor the user may read). A step that dnd5e asks and the call does not
  decide is answered from that character when it designates offered options, then checked like any decision:
  - the values dnd5e recorded on its items (traits chosen, items added per level, hit points per level, ability score
    improvements, size), the records of the granting item for a granted item without its own record (e.g. a species'
    feat), and its spells of the same class for the spellbook (exactly the requested count);
  - its sheet for a trait choice without a record (skills, expertise, tools, languages, masteries), only when exactly
    as many offered options are on it; a group with a single possible answer is filled;
  - for an ability score improvement without a record, a feat it has that the new character does not (general feats
    before origin feats); ability increases are never deduced from scores;
  - an item choice designated by more of its items than it asks stays a decision, unless the same advancement asks
    again at later levels (e.g. invocations).

  `hp` (`avg` or `max`) answers hit point steps without a record. Whatever the source cannot answer stays a decision,
  and every answer taken from it is listed in `recovered`. A rebuild is `build_actor` (then `progress_actor` for each
  further class, in the order wanted) with `choices_from`, and `compare_actors` to review what still differs.
- **`edit_actor`:** equipped state, inventory quantities and spell preparation of owned items (`equipment`,
  `quantities`, `prepared_spells`: maps of embedded item IDs). The changes go through dnd5e's item documents in the
  headless client. The preview applies them to an in-memory clone and returns dnd5e's prepared-spell counts per class;
  preparing above dnd5e's maximum is refused, always-prepared spells and spells whose spellcasting method does not
  prepare are refused, and only GMs may increase a quantity. `apply: true` writes with a snapshot.
- **`validate_actor`:** read-only audit on dnd5e's prepared data: dnd5e's preparation warnings, prepared spells above
  the class maximum, and what the class spellbook is missing (`missing_entitlement`: cantrips, prepared spells, Wizard
  spellbook when a scale is available, the whole class list for Cleric, Druid, Paladin and Ranger), from the native spellbook preview.
  `complete_actor` fixes a missing entitlement. Features, choices and hit points are applied by dnd5e's advancement
  manager when a level is gained; they are not re-audited from the final sheet.
- **`compare_actors`:** structural comparison of two actors' prepared data (level, classes, max HP, AC, abilities,
  saves, skill proficiencies, slots, spellcasting, resources, weapon masteries; features, spells and inventory as
  multisets). Current HP and spent slots and uses are excluded.

Options of the former MCP engine and what replaces them:

| Former option or tool | Native replacement |
| --- | --- |
| `engine` (`legacy` / `native`) | Removed: the native engine is the only one |
| `multiclass_actor` | `progress_actor` with `class_source` |
| `rebuild_actor`, `advance` `replay_from`, `advancement_blueprint` | `build_actor` / `progress_actor` / `advance` with `choices_from`, then `compare_actors` |
| `spells: "all"` / `"selected"`, `class_spell_list` | `complete_actor` (dnd5e's lists and counts; whole list unprepared for Cleric, Druid, Paladin, Ranger) |
| `auto_equip`, `skip_starting_equipment` | `build_actor` `choices["equipment:class"]` / `choices["equipment:background"]` (dnd5e's starting-equipment templates, explicit selections); equip with `edit_actor`, add gear with `give_loot` |
| `advance` `source` `{pack, id}` / `{pack, name}` | `source.uuid` (find it with `search_compendium`) |
| `migration_blueprint_2024`, `diagnose_2024_sources` | Dropped: 2014 → 2024 choices belong to the player; spell lists are data (`flags.dnd5e.spellLists`) |
| `use_item` `target`, `apply_damage` `chat` / `mode` / override `damage` | Dropped: dnd5e's cards and trays carry the targets and the result |

### Game actions

The game actions run in the same worker, with the same identity and switch: **dnd5e prepares the data, rolls,
consumes and applies**.

Common rules:

- **No dialog, ever** (audit U8). Every dnd5e entry point is called with its own "no dialog" option
  (`configure: false`, `dialog: false`, `subsequentActions: false`, no template placement). On top of that, each
  action runs under a guard: if any step opens a window that would wait for a user, the action stops at once with an
  explicit error, and it also stops after 45 s. The worker is then replaced, never retried.
- **Chat visibility:** `mode` (`public`, `mj`, `aveugle`, `prive`) becomes Foundry's message mode (`public`, `gm`,
  `blind`, `self`) for every card the action creates.
- **Ownership:** rolls, rests and item use need an owned actor (the GM owns every actor). `actor_sheet` needs Observer.
- Results use English keys, except `actor_sheet`, which keeps its historical keys.

#### `actor_sheet` (read model)

dnd5e's prepared actor data, read in the client and returned with the historical keys: level, proficiency, abilities
and modifiers, saving throws, AC (`ca`, with `ca_calcul`), HP (`pv_max_source: "dnd5e"`), initiative, passive
Perception, skills, spellcasting attack and DC (per class too), spell slots and Pact Magic, spells by level, uses,
features, inventory, weapon proficiencies, speeds and currency. It also lists every skill with its total and passive
score (`competences`), senses (`sens`), resources, defenses, Exhaustion, current concentration and statuses, and
dnd5e's own preparation warnings. Nothing is recomputed in the MCP, so effects, conditions and Exhaustion are
included as dnd5e applies them.

#### `roll` and `check`

- `roll`: Foundry rolls the formula (dnd5e `BasicRoll`). With `actor`, the formula may use the actor's `@` roll data.
  The MCP keeps its input limits: at most 500 characters, 100 dice of 1000 faces per term, dice counts written as
  numbers.
- `check`: `Actor5e#rollAbilityCheck`, `rollSavingThrow`, `rollSkill` and `rollToolCheck` (`kind: "tool"` with a
  dnd5e tool key; `ability` overrides the ability of a skill or tool check), with `advantage` / `disadvantage`.
  dnd5e adds every bonus, effect, condition and Exhaustion penalty. Unknown keys are refused instead of falling back
  to an ability check.
- `kind: "initiative"`: dnd5e configures the initiative roll as the sheet button does, then rolls it for the actor's
  combatants without initiative in each active combat that holds the actor. Combatants are not created (that needs
  the canvas), and an initiative already rolled is not rerolled.

#### `rest`

`Actor5e#shortRest` / `longRest` with dnd5e's own recovery: HP, Hit Point Dice, spell slots and Pact Magic,
resources, item and activity uses, Exhaustion, and effects that expire on rests. dnd5e also posts its rest card.

- `hit_dice` (Short Rest; owned class IDs, one die each): each die is rolled by `Actor5e#rollHitDie`, inside a
  headless replacement of the rest dialog (dnd5e's `dialogClass` option), so the rest result counts them. Rolling
  stops when HP are full or no die of that class is left.
- `apply: false` previews: dnd5e computes the whole rest and its `dnd5e.preRestCompleted` hook stops it before any
  update. A preview cannot spend Hit Point Dice (dnd5e applies each die when it is rolled).
- The actor state is saved in a recoverable snapshot before the rest.
- There is no MCP precondition (such as "at least 1 HP"): dnd5e decides, and a player may rest only if the world
  setting `allowRests` lets them.

#### `use_item`

1. dnd5e's `Activity#use` runs with its usage dialog disabled. dnd5e handles consumption (uses, quantity, spell
   slots), upcast scaling, concentration (including ending the previous one at the limit) and the chat card. The
   consumption is reported from the card (`consumed`).
2. Upcasting: `slot_level`, or `slot` (a dnd5e slot key such as `spell3` or `pact`). The slot must be one that the
   usage dialog would offer; there is no silent fallback to another slot.
3. The activity's own rolls follow, as its card buttons trigger them, without dialogs:
   - an attack (advantage, disadvantage, two-handed mode for `versatile`), then damage, critical when the attack is;
   - a damage or healing roll;
   - a utility formula;
   - for save and check activities, the targets' saving throws or checks, for the targets the caller owns. A target
     the caller does not own rolls its own save, as on the chat card.
4. With `targets`, dnd5e records them on its cards. The per-target outcome comes from dnd5e: hit or miss from the
   attack card, save results, and the damage tray's default application (save multiplier; resistances,
   immunities and vulnerabilities from `Actor5e#calculateDamage`). Nothing is applied: the reply carries a proposal
   ID for `apply_damage`. An activity on oneself with effects proposes them for the actor itself.
5. Players keep the targeting rules of #156: visible tokens of the active or combat scene, actors they can observe.
   On a target they cannot observe, they see only what dnd5e's cards show them: hit or miss per
   `attackRollVisibility` (AC only with `all`), never the target's HP or the damage adjusted by its defenses.

Not headless-safe (refused with an explicit error): enchant, summon, transform, teleport and order activities, a
Cast activity whose spell has several activities, and an item with several activities when `activity` is not given.
Area templates are not placed (no canvas): list the affected tokens in `targets`.

#### `apply_damage`

- `proposal` from `use_item`: the damage is applied as dnd5e's damage tray applies it,
  `Actor5e#applyDamage` with the card's damage and options. The default per target comes from the proposal (miss or
  successful save). Effects are applied through dnd5e's effect tray. `targets` limits the application to some
  targets. `overrides` sets only what the tray offers, per target: `multiplier` (0–4) and `effects`. Each proposal
  applies once unless `force: true`.
- `manual`: `Actor5e#applyDamage` with explicit values. Use `damage_type` for typed damage (dnd5e then applies
  resistances, immunities and vulnerabilities); untyped damage is applied as is. `healing` and `temp` are also
  accepted.
- dnd5e handles temporary HP, the HP limits, Bloodied and Unconscious, and the concentration saving-throw request.
- Foundry decides who may update each target: a player who damages an NPC they do not own gets a per-target error.
- dnd5e posts no summary chat card for an application, so `chat` and `mode` are not accepted.

## Requirements

- Node.js **26.14.0** for the Foundry 14.371 native runtime. Older versions in CI cover protocol compatibility.
- Foundry VTT v13/v14 with an active world; D&D 5e for the system-specific tools.
- A Foundry user account with a **non-empty password** for each person connecting.
- HTTPS termination at a reverse proxy for remote access.

This server uses Foundry's **internal** client protocol, not a supported public Foundry API. Test against your own Foundry/dnd5e versions before upgrading a production world.

## Installation

Run on the Foundry host (adapt paths and service account to your setup):

```bash
sudo useradd -r -m -d /opt/foundry-vtt-mcp-server -s /usr/sbin/nologin foundrymcp
sudo git clone https://github.com/Gabin-CC/foundry-vtt-mcp-server.git /opt/foundry-vtt-mcp-server
cd /opt/foundry-vtt-mcp-server
sudo npm ci --omit=dev
sudo chown -R foundrymcp:foundrymcp /opt/foundry-vtt-mcp-server
sudo cp deploy/foundry-mcp.service /etc/systemd/system/
# Review the Environment= values and service account before starting it.
sudo systemctl daemon-reload
sudo systemctl enable --now foundry-mcp
```

### Configuration

| Environment variable | Default | Purpose |
| --- | --- | --- |
| `FOUNDRY_URL` | `http://127.0.0.1:30000` | Foundry URL reachable from the MCP process |
| `HOST` / `PORT` | `127.0.0.1` / `8808` | MCP listener; `/mcp` and local `/mcp-health` |
| `TRUSTED_PROXY` | empty | Exact proxy IP trusted for `X-Forwarded-For` |
| `PUBLIC_URL` | empty | Public Foundry URL used for uploaded-file links |
| `IDLE_SECONDS` | `10` | Release an idle Foundry socket session so its user can return to the browser |
| `FOUNDRY_NATIVE_ADVANCEMENT` | empty | `1` enables the [native engine](#native-engine); without it the character and game-action tools fail explicitly. Also `FOUNDRY_NATIVE_MODULES`, `FOUNDRY_NATIVE_IDLE_MS`, `FOUNDRY_NATIVE_MAX_AGE_MS`, `FOUNDRY_NATIVE_QUEUE_MAX`, `FOUNDRY_NATIVE_QUEUE_WAIT_MS` |
| `MCP_LOCALE` | `fr` | Locale for supported server-owned messages: `fr` (legacy default) or `en` (opt-in English) |
| `TRANSLATION_SOURCES` | `dnd5e_fr-FR/compendium_fr` | Ordered, comma-separated Babele translation directories (relative to Foundry's modules directory), e.g. `vecna-phb-fr/compendium` |
| `LANG_FILES` | `dnd5e_fr-FR/fr.json` | Comma-separated French label files (relative to Foundry's modules directory) read for the `rules_search` glossary |
| `GLOSSARY_SOURCES` | empty | Comma-separated standalone French name files for the `rules_search` glossary: paths relative to Foundry's modules directory (fetched from Foundry, e.g. `foundryvtt-dnd5e-fr/glossary/fr-en.json`) or absolute paths on the MCP host. Format below; a missing file is logged as a warning |
| `UPLOAD_ALLOWED_ORIGINS` | empty | Comma-separated HTTPS origins allowed as remote upload sources; empty disables remote URLs |
| `SNAPSHOT_DIR` | `data/snapshots` | Recovery snapshots; must be writable and backed up |
| `SNAPSHOT_KEEP` / `SNAPSHOT_DAYS` | `500` / `90` | Snapshot retention |
| `MAX_OUT` | `60000` | Response-size threshold for JSON pagination |
| `CHAT_CACHE_MAX_AGE_MS` | `15000` | Maximum age of the authenticated session's chat cache before a full Foundry read; lower values reduce worst-case delay if socket broadcasts are missed |
| `RULES_DIR` | `.rules` relative to MCP working directory | Directory of the rules index built by [`rules-index/`](rules-index/README.md): `rules-index.json`, `search-v1.json`, `access.json`. Suggested: `/var/lib/foundry-mcp/rules` |
| `RULES_INDEX_PATH` | `rules-index.json` in `RULES_DIR` | Path to the index (legacy `srd-5.2.1.json` also accepted); the matching `search-v1.json` is loaded from the same directory when valid |
| `RULES_ACCESS_FILE` | `access.json` in `RULES_DIR` | `{"version":1,"rules_for_all":["book-xphb.json"]}` allowlist written by the build; every other source, including adventures, is GM-only. Missing file: players see only the SRD |
| `RULES_EDITIONS_FILE` | `editions.json` next to `RULES_ACCESS_FILE` | Server-side rules edition of each private PDF: `{"version":1,"editions":{"Player Handbook 2024.pdf":"2024","Old Supplement.pdf":"2014"}}`. Values: `2024`, `2014`, `2014-compatible` (written before 2024, meant to stay compatible) or `unknown` (default for any unlisted book). The SRD 5.2.1 is always `2024`. Keep it out of Git |
| `RULES_SEARCH_METRICS` | unset | Set `1` to log retrieval times without logging excerpts |

**Language migration (incremental):** set `MCP_LOCALE=en` to receive English text for supported OAuth errors, dispatcher errors, pagination hints, snapshots, target diagnostics and selected GM / table / card feedback. The OAuth sign-in page additionally honors the browser's `Accept-Language` (English or French), independently for each player. This option deliberately **does not translate JSON keys, enum values, Foundry document content or user-entered names**. Some messages are still French; see [internationalization and compatibility](docs/internationalization.md) for current coverage, migration rules and future work.

If the proxy is in a separate container or host, bind `HOST` to a suitable **private** interface and apply firewall rules. Never expose the MCP HTTP port directly to the public internet.

### Shared D&D book search (MCP)

The rules index belongs to this server. It is built offline by the [`rules-index/`](rules-index/README.md) pipeline (SRD 5.2.1 + the 5etools books and adventures installed by Plutonium, with their edition and access policy) and is local data, **not part of this public repository**. Install the built files in a directory owned by the MCP service account, e.g.:

```ini
RULES_DIR=/var/lib/foundry-mcp/rules
```

The account running `foundry-mcp` needs read access to `rules-index.json`, the `search-v1.json` sidecar and `access.json`. Do not commit the index, rendered pages or 5etools data, and do not make them world-readable. The index is refreshed automatically when its file metadata changes. Missing indexes produce a tool error, **not an invented rule**. `rules_list_sources` shows only books permitted for that request; `rules_search` returns verifiable excerpts with PDF page numbers; `rules_read_page` follows up on an exact source/page and uses `next_offset` if needed. Private PDFs have no public URL in the result.

The corpus is English and mixes 2014 and 2024 books. Every source and result carries an `edition`; `rules_search` accepts `edition` (`"2024"`, `"2014,2014-compatible"`, …) and **2024 rules validation must pass `edition: "2024"`** (server code can call `rulesSearch2024()` from `src/rules-api.mjs`). French queries are converted to English before BM25: a glossary French name → English name is built at run time from the installed translation modules (Babele compendium files keyed by English name, plus the dnd5e French labels for conditions, skills, damage types…), accent- and case-insensitive with multi-word names first. The reply gives `query_en`, the `translations` used and, per result, the matching French terms (`fr_terms`).

Glossary details:

- **Every translation source counts.** Each `TRANSLATION_SOURCES` directory is read separately, so a name left in English by one module never hides the French name given by another.
- **Babele entries keyed by `_id`** (e.g. world compendiums) are resolved to English names through the pack index, fetched only for packs whose translation files use `_id` keys (20 s timeout; on failure only those entries are skipped).
- **Labels:** conditions, skills, abilities, damage types, schools, creature types, senses, sizes, masteries, item properties, rests, languages, bastion facilities, tools, spellcasting foci, class feature types and supernatural gifts. UI strings are never used.
- **Ambiguous French terms** (one French name for several English documents) rank candidates by type: rules, conditions and actions; spells; classes, subclasses and their features; feats; species, backgrounds, languages, bastions; items; monster features and effects last. Rank ties keep the load order (labels, 2024 packs, world packs, other packs, then `GLOSSARY_SOURCES`). Alternatives of the same rank, and alternatives that are rules, spells, class content or feats, are searched too (`translations[].also`); every candidate is listed in `translations[].alternatives`.
- A French term that is itself an English name (a name left in English) keeps the typed words in `query_en`.
- **Standalone name files** (`GLOSSARY_SOURCES`), keyed by English name:

  ```json
  { "entries": [
    { "en": "Song of Victory", "fr": "Chant de victoire", "type": "subclassFeature", "source": "XPHB", "origin": "book" }
  ] }
  ```

  `en` and `fr` are required (`fr` may be a list of French names); `type` (spell, class, subclass, classFeature, subclassFeature, feat, species, background, language, item, monster, rule, condition, action…) sets the rank; `source` and `origin` are informative. The Babele format `{ "entries": { "Song of Victory": { "name": "Chant de victoire" } } }` is also accepted.

For direct MCP connections, Foundry's authenticated roles determine visibility: players see the official SRD plus PDFs explicitly listed in `rules_for_all`, while GM and Assistant GM accounts can consult all indexed books. For a shared AI bridge authenticated as an Assistant GM but responding to a player, set the HTTP header `X-Rules-Audience: player` **from trusted, server-side message-role data**. That header can only reduce access; a player account cannot use it to gain GM access. The model must never control this header. Keep the role-scoped tool output out of shared logs and player chat; the agent bridge must set the audience separately for each request.

### Reverse proxy

Expose **only the needed routes** over HTTPS. For HTTP Basic authentication, `/mcp` is sufficient. The reverse proxy should pass the `Authorization` header unchanged; the MCP server performs authentication.

Example Nginx location for Basic authentication:

```nginx
location = /mcp {
    proxy_pass http://127.0.0.1:8808;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_buffering off;
}
```

For OAuth, also route `/.well-known/oauth-protected-resource/mcp`,
`/.well-known/oauth-authorization-server`, `/authorize`, `/token`,
`/register`, `/revoke`, and `/oauth/approve` to the same service.
Do **not** expose `/mcp-health`.

## Connecting clients

### Claude / MCP clients with HTTP Basic authentication

Use a different Foundry username/password for each player. The HTTP header is `Authorization: Basic base64(username:password)`.

Claude Code:

```bash
claude mcp add --transport http foundry https://foundry.example.com/mcp \
  --header "Authorization: Basic $(printf 'MyUser:MyPassword' | base64)"
```

For Claude Desktop, `mcp-remote` can supply the header:

```json
{
  "mcpServers": {
    "foundry": {
      "command": "npx",
      "args": [
        "-y", "mcp-remote", "https://foundry.example.com/mcp",
        "--header", "Authorization: Basic <base64-credentials>"
      ]
    }
  }
}
```

Handle authentication headers as secrets; avoid committing credentials to a repository or putting them into shared shell history.

### ChatGPT / OAuth 2.1 (optional)

OAuth is **in addition to**, not a replacement for, Basic authentication. Each player authorizes access using their own Foundry account; no shared GM account is needed.

1. Create a persistent encryption key readable only by the service account:

   ```bash
   sudo install -d -m 700 -o foundrymcp -g foundrymcp /etc/foundry-mcp
   openssl rand -hex 32 | sudo tee /etc/foundry-mcp/oauth.key >/dev/null
   sudo chown foundrymcp:foundrymcp /etc/foundry-mcp/oauth.key
   sudo chmod 600 /etc/foundry-mcp/oauth.key
   ```

2. Add these entries to the `[Service]` section of `foundry-mcp.service`, using the exact public HTTPS MCP URL:

   ```ini
   Environment=OAUTH_ENABLED=1
   Environment=OAUTH_MCP_URL=https://foundry.example.com/mcp
   Environment=OAUTH_KEY_FILE=/etc/foundry-mcp/oauth.key
   ```

3. Route the OAuth endpoints listed above, reload the systemd configuration and restart the service:

   ```bash
   sudo systemctl daemon-reload
   sudo systemctl restart foundry-mcp
   sudo journalctl -u foundry-mcp -n 30 --no-pager
   ```

4. Add a custom MCP server in ChatGPT, select OAuth authentication, and use the public `/mcp` URL. Availability of custom MCP connections depends on your ChatGPT account and workspace settings.

The server implements OAuth discovery, dynamic client registration, authorization with PKCE, token exchange and revocation. Access tokens last one hour; rotating refresh tokens last 30 days. The persisted OAuth state stores hashed tokens and encrypted Foundry credentials. **Back up the key separately**: losing or rotating it without preserving the old state requires users to reconnect.

| OAuth variable | Default | Purpose |
| --- | --- | --- |
| `OAUTH_ENABLED` | `0` | Set to `1` to enable OAuth |
| `OAUTH_MCP_URL` | required when enabled | Exact external HTTPS URL ending in `/mcp` |
| `OAUTH_KEY_FILE` | required unless `OAUTH_ENCRYPTION_KEY` is set | File containing the 64-character hexadecimal encryption key |
| `OAUTH_STATE_PATH` | `data/oauth-state.json` | Persistent OAuth clients and encrypted account state (mode `0600`) |
| `OAUTH_REDIRECT_ORIGINS` | `https://chatgpt.com` | Comma-separated allowed redirect origins |

## Security and recovery

- Foundry account permissions are enforced for the authenticated user. GM operations are role-restricted.
- Foundry sends every world document to every client and lets the client hide what a user may not see, so the MCP applies Foundry's **read permissions itself** for non-GM accounts (`src/access.mjs`): documents without permission are absent from lists and refused when read; Limited permission exposes the title only; Observer or higher exposes the content. Journal pages with their own permission, role-based compendium permissions, hidden tokens/combatants, whispered chat messages and folders without visible content are handled the same way. GM and assistant-GM accounts see everything.
- Authentication failures are rate limited (10 failures per 15 minutes per client IP).
- The listener binds to loopback by default. Always use HTTPS externally.
- Remote `upload_file` URLs are disabled until explicitly allowlisted. Redirects must also be allowed; private/reserved IP targets, SVG files, unsupported file signatures and oversized downloads are rejected. This does not replace malware scanning.
- The server saves a recovery snapshot **before** supported destructive updates, imports or repairs. If snapshot creation fails, the guarded write is rejected.
- A snapshot is **not** a database transaction: a partial Foundry-side failure can require offline operator recovery. The MCP lock does not exclude other Foundry clients. Review dry runs and test risky operations on a disposable world first.
- Back up Foundry itself and the MCP `SNAPSHOT_DIR`. The latter is not a substitute for normal world backups.

## Development and tests

```bash
npm ci
npm run check
```

CI runs syntax, schema, security, OAuth, document-integrity, snapshot, native-argument and HTTP tests on Node.js 20, 22, 24 and 26, in both locales (`MCP_LOCALE=en`). Most tests use mocks; the native engine itself needs a live world (see the Native First test matrix), and mocks do not prove compatibility with one.

For **Foundry v14 integration tests against a disposable dnd5e world**, see
[the guarded integration harness](docs/integration-foundry-v14.md). It runs
read-only by default; write tests additionally require two explicit
confirmations and can only modify the actor fixture and chat messages created
by that test run. The live-world suite is never launched by ordinary CI.

To run a separate integration call against a Foundry server, see `scripts/test-tools.mjs`. For example:

```bash
FOUNDRY_AUTH='<base64-user-colon-password>' \
  node scripts/test-tools.mjs - '@calls.json'
```

Responses can refer to a previous result with `@last.path`. Never use a production world for destructive integration tests without permission.

To update an existing systemd installation:

```bash
sudo /opt/foundry-vtt-mcp-server/scripts/update.sh
```

Contributions are welcome: [CONTRIBUTING.md](CONTRIBUTING.md).

## Automatic deployment and backups

- [`deploy/README.md`](deploy/README.md): a systemd timer deploys `main` every
  5 minutes (fast-forward only, refuses hand-modified checkouts, `npm test`,
  restart, health check, automatic rollback).
- [`deploy/backup/README.md`](deploy/backup/README.md): daily backup of the
  Foundry worlds as one JSON file per document to a **private** GitHub
  repository (deploy key, never `Config/`), and how to restore a world.

## License

[MIT](LICENSE). Not affiliated with Foundry Gaming LLC or Anthropic.
