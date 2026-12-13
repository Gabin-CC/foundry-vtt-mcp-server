# Server architecture

The public entrypoint remains src/server.mjs; NO_LISTEN, package version,
public exports, MCP schemas and wire response shapes are retained.

- http-server.mjs: HTTP/OAuth authentication, rate limiting, session leases.
- tool-dispatch.mjs: shared audience checks, restricted session, routing and response rendering.
- tool-context.mjs: shared output envelope and helpers.
- tool-definitions.mjs: discovery metadata, unchanged ordering.
- tools/: domain handlers for rules, document CRUD, world actions, character build, combat, compendiums, miscellaneous world operations, character progression and advancement.

Character and game-action handlers call the native engine (`native-advancement.mjs`, `native-actions.mjs`, `native-audit.mjs`), which runs dnd5e in a headless Foundry client (`native-client/`); the dispatcher refuses them before any snapshot or write when the native client is disabled. GM routing remains centralized. Since the retirement of the legacy engine (2026-12-09) the server lists 48 tools: `multiclass_actor`, `rebuild_actor`, `advancement_blueprint`, `migration_blueprint_2024` and `diagnose_2024_sources` were removed (see [NATIVE_FIRST_MIGRATION.md](NATIVE_FIRST_MIGRATION.md)).
