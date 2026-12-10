# Agent 3 — world actions handover

Draft PR #180, feat/native-world-actions -> integration/native-first-p7. No production action, no public contract modification. See inventory and test matrix. Staged adapters are isolated modules with tests and no worker/dispatcher changes.

**Agent 1 (blocking):** D&D5e 6.1.0 unawaited _recoverUses during start/turn/round/end and unawaited Cast cache embedded creation. Need proof all native child mutations and hooks are accounted for before receipt retirement, including same-user browser and active GM. Do not clear on outer promise alone. All new operations default mutating; explicit read-only designation only after no-write proof. Use #178 guarded native transport, explicit enum, preserve session role checks, no retries and no restore. Coordinate typed worker dispatch only after review. Mark partial/missing acknowledgements uncertain, including native calls whose API legitimately returns void; no automatic inverse. Local lock not external lock.

**Agent 2:** preserve exact source provenance, 2024 legality, item boundary; native mechanics not legal certification. Staged imports are not yet plugged into existing validated plan.

**Agent 4:** old add_from_compendium manually grants class save proficiencies/levels and enchantment effects. Do not port these algorithms; route to native advancement/enchantment workflows. End-combat dialog and canvas limitations require specific integration.

**Agent 5:** no public contract changes yet. Before switch agree stable result aliases, legacy gm_combat start then next semantics, explicit combat IDs and errors/uncertain outcomes. No fallback to generic raw writes.

**Agent 6:** broken Cast UUID and Plutonium data gaps are content problems; no same-ID fallback for exact native source, no synthetic caches. Translation allowlist unchanged.

**Remaining work:** typed routing with transaction integration, full Cast lifecycle, player tables/cards authorization, recursive tables, compendium draw semantics, playlist audio/volume/pause/stop-all parity, scroll persistence, all public contracts and generic CRUD review, live W01–W18 tests, remove legacy paths after success. Do not merge this draft merely because CI passes.
