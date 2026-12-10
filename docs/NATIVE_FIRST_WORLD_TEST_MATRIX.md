# Native world test matrix

All live cases NOT RUN. Use disposable isolated copy (Foundry 14.371, dnd5e 6.1.0, installed module versions, exact SHA, distinct GM/player accounts, fresh snapshot dir). No production endpoint. Mock tests check dispatch and refusal, not gameplay. Existing integration recipe and #178 T01–T16 apply. Capture before/after persisted docs, user identity, native method/hook traces, chat recipients, transport request/ack counts and uncertainty receipt. For each case perform native UI oracle, reset isolated fixture, repeat via approved native adapter, compare. Never run draft mutation candidates via arbitrary JS or a production service. Typed staging route is implemented; Agent 1 must approve receipt retirement and production switch. See NATIVE_FIRST_WORLD_SERVER_RECIPE.md. All live cases remain NOT RUN.

| ID | Domain | Oracle / acceptance |
|---|---|---|
| W01 | Combat create/add/remove/activate | same scene links, hidden tokens, active encounter, no duplicate; invalid scene/token zero writes |
| W02 | Combat begin/next/previous/round | native order (0/null/ties), defeated settings, encounter/turn/round recovery, game time, effects; capture detached writes |
| W03 | Initiative | grouped NPCs and existing scores, individual/collective, chat mode, setInitiative retains current turn |
| W04 | End vs delete | native end dialog accepted manually, combat deletion and effects/recovery; adapter must not conflate methods |
| W05 | Permissions | GM/assistant/player/revoked role, private scene, inaccessible token, no output leakage |
| W06 | Table | formula, weight, deterministic result, roll without persistence, draw/drawMany replacement/exhaustion/reset; compare native properties not random equality |
| W07 | Table references | nested tables, compendium and text results, private nested refs and denied docs, chat modes; zero leakage; no partial hidden draws |
| W08 | Cards | top/bottom/random, shuffle, deal to multiple, draw, discard/pass, recall, correct source/origin and counts |
| W09 | Card privacy | private hands, faces, cards hidden from player, read and chat projections, revoked recipient ownership |
| W10 | Playlist | sequential/shuffled/simultaneous, track play/stop/next/previous, volume/repeat/pause/resume, actual connected browser sound state; no local audio required |
| W11 | Imports | exact source simple item, effects, activities, prepared data, source metadata, quantity/equip/attune; official 2024 provenance preserved |
| W12 | Cast | one/multiple casts, charges, cached spell, invalid UUID, repeated acquisition, same-user browser, no duplicate and correct activity flags; no unawaited mutation after receipt cleanup |
| W13 | Scroll | source levels 0/1/9, native temporary result and persisted item, native charges/DC/attack and translation, no dialog/hook writes during prepare |
| W14 | Inventory | exact source plan, containers/bundles, currency, transfer, player refusal and explicit source evidence; no rule calculator |
| W15 | Scene/token | active and linked playlist, token position vs native movement, hidden token, doors/walls/tiles/lights, no false collision claim |
| W16 | Documents/chat | embedded hooks, private journals/chat, folder and pack ownership, create/update/delete snapshots and permission changes |
| W17 | Fault injection | lost reply, timeout, worker termination, partial batch, late async hook, denied role, concurrent human and MCP, restart/replay; retained uncertainty and no automatic restore |
| W18 | Client/module parity | same-user browser vs no browser, active GM election, allowlisted translation modules; no double-processing or hidden writes |

Automated: node --test scripts/test-native-world-actions.mjs (included in npm run check). The suite uses fake methods only. Future server recipe requires typed integration route; there is deliberately no command that executes arbitrary runtime code.

## Additional simulated routing cases

Wrong world/no transaction denial; actual native action dispatcher; same session, no raw fallback; local detached promise drain and restoration; exact confirmation; combined #178 durable receipt retention and replay refusal (skips without #178). Simulated tests are not server evidence.
