# Server architecture

The public entrypoint remains src/server.mjs; NO_LISTEN, package version,
public exports, MCP schemas and wire response shapes are retained.

- http-server.mjs: HTTP/OAuth authentication, rate limiting, session leases.
- tool-dispatch.mjs: shared audience checks, restricted session, routing and response rendering.
- tool-context.mjs: shared output envelope and helpers.
- tool-definitions.mjs: discovery metadata, unchanged ordering.
- tools/: domain handlers for rules, document CRUD, world actions, character build, combat, compendiums, miscellaneous world operations, character progression and advancement.

Nested advancement calls go through the same dispatcher callback rather than importing a sibling handler directly. GM routing remains centralized. This is a mechanical extraction, not a rule-engine rewrite; further changes to dnd5e or advancement internals should be independent changes. Existing 53 tool names remain stable.
