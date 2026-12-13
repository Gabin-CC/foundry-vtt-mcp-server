// Shared pure classification for MCP transport and native completion observer.
export function nativeRequestMayWrite(request) {
  if (["advancement", "build", "spellbook"].includes(request.kind)) return request.apply === true;
  if(request.kind==="world")return !(request.domain==="combat"&&request.request?.operation==="status") && !(request.domain==="table"&&request.request?.operation==="show") && !(request.domain==="cards"&&request.request?.operation==="list") && !(request.domain==="playlist"&&request.request?.operation==="list");
  if (request.kind !== "action") return true; // unknown contract: fail closed
  if (request.action === "sheet") return false;
  if (["edit", "rest"].includes(request.action)) return request.apply !== false;
  return true; // rolls/checks also write chat or combat state
}
