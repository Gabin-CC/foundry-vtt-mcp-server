#!/usr/bin/env node
// Public entrypoint; retain the established exports and NO_LISTEN contract.
export { SERVER_VERSION } from "./server-version.mjs";
export { TOOL_DEFINITIONS, TOOLS } from "./tool-definitions.mjs";
export { makeServer, handleTool } from "./tool-dispatch.mjs";
export { lootWeight } from "./tool-context.mjs";
import "./http-server.mjs";
