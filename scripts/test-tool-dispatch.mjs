import assert from "node:assert/strict";
import test from "node:test";
process.env.NO_LISTEN = "1";
const { TOOLS } = await import("../src/server.mjs");
const { HANDLED_TOOL_NAMES } = await import("../src/tool-dispatch.mjs");
test("every advertised non-GM tool has exactly one domain handler", () => {
  assert.deepEqual([...HANDLED_TOOL_NAMES].sort(), TOOLS.filter(t=>!t.name.startsWith("gm_")).map(t=>t.name).sort());
  assert.equal(new Set(HANDLED_TOOL_NAMES).size,HANDLED_TOOL_NAMES.length);
});
