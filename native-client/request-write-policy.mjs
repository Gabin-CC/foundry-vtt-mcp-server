// Whether a native request may write to Foundry (decides the MCP write journal).
export function nativeRequestMayWrite(request) {
  if (!request || typeof request !== "object") return true;
  // Valid public requests always carry an explicit boolean. Malformed or
  // missing apply flags are not evidence of a read-only operation.
  if (["advancement", "build", "spellbook"].includes(request.kind)) return request.apply !== false;
  if (request.kind !== "action") return true; // unknown contract: fail closed
  if (request.action === "sheet") return false;
  // World actions that only read (native-client/world.mjs).
  const reads = { combat: ["status"], table: ["show"], cards: ["list"], music: ["list"], token: ["list"], scene: ["list"] }[request.action];
  if (reads?.includes(request.operation)) return false;
  if (["edit", "rest"].includes(request.action)) return request.apply !== false;
  return true; // rolls/checks also write chat or combat state
}
