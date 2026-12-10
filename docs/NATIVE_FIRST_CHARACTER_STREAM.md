# Streaming real-browser qualification (draft, live NOT RUN)

This continues #183 and includes #185 at 7c0c5150d21767b5f3000f427772677488de9bb9. The original matrix and assertions are retained. The candidate is partial and not production-ready. No real Foundry instance, catalogue, browser selectors or campaign data supplied here; no simulated qualification outcomes.

One private path per class and eight independent scenario paths. Use two actors per path, advance them sequentially, save the UI oracle, raw source documents, public responses, actual operation metadata, audit and native comparison before the next level. At most 42 persistent synthetic actors if all paths finish (no automatic deletion). The historic actors are read-only and separate. The hash-linked local journal uses exclusive creation, fsync, a fresh directory; this is not a signature or backup. No resume, retry, or cleanup after a stop. A single failure stops the run, later rows NOT_RUN. Historical fidelity remains distinct from scenario parity.

## Private inputs
Generate an empty template (not a passing fixture):
    node scripts/test-character-qualification-stream-live.mjs --template > "$HOME/character-stream.local.json"
Supply actual pinned candidate and checkout SHA, exact disposable world ID and title, loopback origin, distinct dedicated role-4 browser and MCP user IDs, reviewed catalogue revision, unique run_id. Set each path's level, scenario (same shape as #183, exact expected advancement evidence, spells and equipment, declared BEFORE execution), UI actions recorded against the real browser UI and MCP plan. The eight history records contain private actor_id and evidence [{key,status}] as in #183. All selectors and source UUIDs are private, installation-specific and not guessed. The runner resolves exact owned item UUID to unique embedded ID; ambiguity refuses. No choices_from or automatic choices, no arbitrary JS UI actions.

Example shape for a level (placeholders, deliberately incomplete):
    {"level":2,"scenario":{"decisions":{"advancements":[]},"spells":[],"equipment":[]},"ui":[{"action":"click","selector":"<actual level-up control>"},{"action":"wait","selector":"<actual completion control>"}],"mcp":[{"tool":"progress_actor","args":{"item":"<exact class source UUID>","level":2,"choices":{},"hp":"avg"}}]}
For level one use build_actor with level, class_source, species_source, background_source, abilities and choices. For complete_actor use choices, for edit_actor use equipment/prepared_spells/quantities maps keyed by exact canonical UUID. Other acquisition paths are not wired; missing starting gear blocks rather than raw write. The UI plan must create the exact synthetic name "[MCP TEST] <run_id> <path> ui". The MCP builds "... mcp". Browser actions support click, dblclick, fill, select, check, uncheck, drag and wait; no evaluation supplied by operator. The runner itself evaluates only identity/read-only oracle and the socket fence.

## Run (operator only)
Use separate Linux network namespace with only loopback, dedicated staging Foundry instance running inside it, distinct internal world ID from production, verified backup, dedicated accounts, no production process/port/credentials accessible. Run browser and worker in this same namespace. Browser Playwright and Chromium must be installed locally by the operator separately; set FOUNDRY_QUALIFICATION_PLAYWRIGHT to the absolute ESM entry path of installed Playwright. Create a private Playwright storageState JSON for the staging browser account in that namespace. No credentials in manifest. Use a reviewed native catalogue and allowed module configuration; set:
    umask 077
    export FOUNDRY_URL=http://127.0.0.1:30001
    export FOUNDRY_TEST_WORLD_ID='<exact disposable ID>'
    export FOUNDRY_TEST_WORLD_TITLE='[MCP TEST] Character qualification'
    export FOUNDRY_TEST_CONFIRM_WORLD_ID="$FOUNDRY_TEST_WORLD_ID"
    export FOUNDRY_TEST_WRITE=yes FOUNDRY_NATIVE_ADVANCEMENT=1 FOUNDRY_NATIVE_WORLD_STAGING=1 FOUNDRY_QUALIFICATION_ISOLATED=yes
    export FOUNDRY_NATIVE_CATALOGUE_PATH="$HOME/reviewed-catalogue.local.json"
    export FOUNDRY_UI_STORAGE_STATE="$HOME/staging-ui-state.local.json"
    export FOUNDRY_QUALIFICATION_PLAYWRIGHT='/absolute/path/to/playwright/index.mjs'
    # Set FOUNDRY_AUTH privately for the dedicated MCP GM.
    npm ci
    npm run check
    chmod 600 "$HOME/character-stream.local.json" "$FOUNDRY_UI_STORAGE_STATE"
    npm run test:characters:stream -- --manifest "$HOME/character-stream.local.json" --evidence "$HOME/character-evidence-new"

The runner invokes public tool dispatcher with focused profile, not private native engine APIs. It does not test HTTP transport (separate agent qualification). Public get_document provides raw target and reference; actor_sheet, validate_actor and compare_actors must be present. Browser reads both actors for full prepared state, so the target full browser capture supplements rather than replaces the native MCP comparison. The public sheet subset and public native compare are mandatory. No comparison absent can pass. Large local outputs use a raised private output budget; incomplete data fails closed. Native UI is independently driven through Playwright DOM actions, not actor mutation APIs. No real browser selectors have been validated; generic action driver may need adjustments for native dialogs, drag/drop, exact wire envelope and version. The worker fence checks exact origin/world/user/role before boot, then guards the real socket after ready and across requests; the parent socket is read-only. The browser fence is installed after ready, and unknown socket events and batch operations are refused. Startup hooks and other transport paths are outside these fences, hence mandatory process/network/world isolation, not a server-side ACL. Node 24 has no enforceable per-host permission flag; do not broaden network access or bypass guards to make tests pass. Do not claim that a local hook proves completion of asynchronous external writes.

Important: the existing completion observer marks observed item creation hooks as requires_reconciliation. The current candidate may stop on the very first build despite a committed-looking response. That is deliberate; do not ignore the flag or remove receipts. Native missing equipment and spells remain release gates. After a later candidate is published, merge/rebase the test branch on its exact SHA, verify ancestry, rerun npm check and update both manifest SHAs. No live result is claimed by this PR.
