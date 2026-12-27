# Contributing to Foundry VTT MCP Server

Thank you for helping improve this community project.

## Development setup

- Use Node.js 20.19+ or 22.12+ for compatibility checks. Use Node.js 26.14.0 to exercise the Foundry 14 native runtime.
- Install dependencies with `npm ci`.
- Run `npm run check` before opening a pull request. The test suite runs with mocked Foundry sessions and does not require credentials or a live game world.
- Keep tool schemas, tests, and user-facing documentation in English when adding new features. Existing French interfaces are being migrated in a separate, versioned effort to avoid breaking clients.

## Safe testing

This MCP server can update character sheets, world documents, and compendiums. Never test state-changing features against someone's production campaign or shared world without explicit permission.

For new write tools:

1. Support a non-mutating preview when practical.
2. Save the original document state **before** the first write and abort on snapshot failure.
3. Cover successful writes, malformed data, and failures with automated tests.
4. Verify embedded document behavior on a disposable Foundry world before proposing a release.

Foundry's internal client protocol is not a stable public API. State which Foundry and dnd5e system versions you tested with in the pull request description.

## Native First (required for game mechanics)

The MCP gives the AI the ability to **use** Foundry, not to **reproduce** it. Before adding any game mechanic
(advancement, hit points, armor class, spell slots, spells, rests, damage, rolls…):

1. Look for it in Foundry core, the dnd5e system, the installed modules and their hooks, in that order. Run it in
   the native client (`native-client/`), with the caller's own Foundry session.
2. If the content is wrong or incomplete, fix the **data** (compendium documents, private content modules), not
   the MCP code.
3. Only what Foundry does not provide may be implemented in the MCP: transport, access control, snapshots,
   paging, the rules corpus, and table policies documented in `docs/NATIVE_FIRST_LIMITATIONS.md`.
4. No silent fallback: when a native operation is unavailable, return an explicit error or limitation.
5. Never expose generic code execution with GM rights; native operations are typed and validated.

See `docs/NATIVE_FIRST_ARCHITECTURE.md`, `docs/NATIVE_FIRST_MIGRATION.md` and `docs/NATIVE_FIRST_TEST_MATRIX.md`.

## Pull requests

Keep changes focused, describe the user-visible behavior, and link relevant issues. Include tests for bug fixes. If changing an existing MCP tool's arguments or response keys, propose a versioned migration instead of silently renaming fields.

For security-sensitive reports, contact the repository maintainers privately before posting exploit details publicly.
