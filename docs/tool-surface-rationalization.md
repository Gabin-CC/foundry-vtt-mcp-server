# Tool surface rationalization (P2)

The tool count is not a quality target. Keep the underlying domain engines and
separate discovery from implementation. This is the first compatibility-safe
step, not completion of the rationalization.

## Server-controlled profiles

Set `MCP_TOOL_PROFILE` in the MCP server service environment and restart it.

| Profile | Personal player/trusted player | Assistant GM | GM |
| --- | ---: | ---: | ---: |
| legacy (default during migration) | Existing surface | Existing surface | 53 |
| focused | 22 | 43 | 43 |
| maintenance | 22 | 43 | 53 |

An invalid profile fails startup. Profiles cannot be chosen by an incoming
HTTP header, request argument, or client prompt. Shared GM credentials with a
player rules audience remain limited to the three rules tools and pagination.
A hidden tool is rejected at public dispatch, not just omitted from discovery.
Nested domain calls still use the existing dispatcher and authorization.

The existing `legacy` profile is intentionally the default until client
migration and live acceptance are complete. No existing operation is removed in this change. The progress_actor schema is extended; explicit class selection and spell selection now reuse the one-level planner. Legacy single-class bulk calls still work. Maintenance is a deployment setting,
not a new Foundry role or an escalation path for assistant GMs.

## Classification

- Player: world/document reads, rules, compendium reads, character sheet,
  build/progress/edit/validate/complete, snapshots, dice, checks,
  item use, damage application, rests, chat.
- GM: world CRUD, generic compendium imports, loot, media, tables/cards,
  text/reference searches, localization, migration/reconstruction/comparison,
  scene/music/show/tile/token/combat/pause.
- Maintenance: source and translation diagnostics, old advancement blueprint,
  low-level advance, legacy multiclass_actor and get_compendium_entry, permission administration and ID/item repair tools.

This is not a claim that the remaining tools are mechanically correct, nor
that hiding tools replaces document-level authorization. In particular GM
generic writes and imports remain powerful, and player inventory import needs
a constrained workflow before exposure in focused mode. Existing snapshot and
damage permissions still apply.

## Remaining acceptance

1. Inspect actual tool-use frequencies on the host without recording arguments,
   results, credentials, or campaign content. Check each client for hard-coded
   tool names, including the AI agent and certification script.
2. Validate canonical progress_actor on the isolated world and migrate remaining
   client calls before retiring legacy paths. Use item for an existing class,
   class_source for a secondary class, level for the next class level, and
   spells=selected for supported class-specific spell choices. The certification
   replay now uses this interface. The old multiclass_actor remains available
   in legacy mode and full-GM maintenance mode.
3. Validate canonical get_document (pack + id, translate=true) and strict search_compendium edition filters on the deployed instance. search_text remains separate because it searches world text rather than compendium item names. The agent instructions use canonical reads. GM exact-source inventory acquisition uses give_loot; players use edit_actor for owned stock reductions.
4. Audit all game mechanics against official 2024 sources (including rests),
   test failure/partial-write recovery and the generic-write boundary.
5. Run isolated-world acceptance for personal player, assistant GM, GM and
   shared rules-only credentials. Then explicitly opt in to focused mode in
   deployment. Do not equate passing CI with production acceptance.

## Final live acceptance commands

After deploying the server and agent commits to a disposable world, run
the existing socket integration with the explicit test-world identity,
GM credential and two write confirmations described in
`integration-foundry-v14.md`. Supply an exact 2024 inventory source
(not a container or bundled grant) as `FOUNDRY_TEST_INVENTORY_UUID`, then:

```bash
npm run test:foundry-v14 -- --write --focused
```

This tests a synthetic disposable fixture, not an independently certified
character: focused refusals, exact translated source, acquisition, quantity
edit, short-rest Hit Point Die, actual chat, recovery and cleanup. It cannot
modify an existing actor. The independent eight-character replay is separate
(`docs/character-certification.md`).

Run the agent's read-only MCP acceptance with
`RECEIPT_TOOL_PROFILE=focused`, separately verifying actual authenticated
role identities and rules-only shared credentials. Host usage metrics are
optional, local and not a substitute for functional acceptance. Untracked
ability-score reductions, elapsed time, repeat-rest preparation limits and
unsupported mechanics must remain explicit limitations. Do not mark the
audit closed until the live and independent acceptance evidence exists.
