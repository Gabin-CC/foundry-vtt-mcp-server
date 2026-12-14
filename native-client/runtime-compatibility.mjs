// Capability admission for the worker, not a declaration of full Foundry compatibility.
import { register } from "node:module";

export function runtimeCompatibility(coreVersion, realm = globalThis) {
  const major = Number(String(coreVersion ?? "").split(".")[0]);
  const missing = [];
  if (!Number.isInteger(major) || major < 1) missing.push("Foundry core version");
  const required = {
    "fetch": realm.fetch, "structuredClone": realm.structuredClone,
    "AbortSignal.timeout": realm.AbortSignal?.timeout, "Headers.getSetCookie": realm.Headers?.prototype?.getSetCookie,
    "module.register": register
  };
  if (major >= 14) {
    Object.assign(required, {
      "Map.prototype.getOrInsert": realm.Map?.prototype?.getOrInsert,
      "Map.prototype.getOrInsertComputed": realm.Map?.prototype?.getOrInsertComputed,
      "Set.prototype.difference": realm.Set?.prototype?.difference
    });
    if (Number(process.versions.node.split(".")[0]) < 24) missing.push("Node >=24 for Foundry 14");
  }
  for (const [name, value] of Object.entries(required)) if (typeof value !== "function") missing.push(name);
  if (major >= 14 && !missing.some(name => name.startsWith("Map.prototype") || name.startsWith("Set.prototype"))) {
    try {
      const map = new realm.Map([["present", undefined]]);
      if (map.getOrInsert("present", 1) !== undefined || map.getOrInsert("new", 2) !== 2 || map.get("new") !== 2 ||
          map.getOrInsertComputed("new", () => { throw new Error("unexpected computation"); }) !== 2 ||
          map.getOrInsertComputed("computed", () => 3) !== 3 || map.get("computed") !== 3 ||
          [...new realm.Set([1, 2]).difference(new realm.Set([2]))].join(",") !== "1") missing.push("Map/Set semantics");
    } catch { missing.push("Map/Set semantics"); }
  }
  for (const flag of ["--permission", "--allow-worker", "--allow-fs-read"])
    if (!process.allowedNodeEnvironmentFlags.has(flag)) missing.push(flag);
  return { compatible: missing.length === 0, missing, node: process.versions.node, v8: process.versions.v8 };
}

export function assertRuntimeCompatibility(coreVersion, realm = globalThis) {
  const report = runtimeCompatibility(coreVersion, realm);
  if (!report.compatible) {
    const error = new Error("Native runtime incompatible: " + report.missing.join(", ") + " (Node " + report.node + ")");
    error.code = "native_runtime_incompatible";
    throw error;
  }
  return report;
}

// Browser media errors are expected only for unavailable media, never arbitrary rejections.
export function expectedMediaRejection(reason) {
  return typeof globalThis.Event === "function" && reason instanceof globalThis.Event &&
    reason.type === "error" && ["IMG", "AUDIO", "VIDEO", "SOURCE"].includes(reason.target?.tagName);
}

// Closed metadata for the first asynchronous fatal boot event. The source is set
// by our observer, not by server-provided error text. Never expose messages,
// stacks, paths, URLs, payloads, or arbitrary error names/codes.
const fatalOrigins=new Set(["unhandled_rejection","window_error","foundry_hook_error","jsdom_error"]);
const fatalCodes=new Map([
  ["ERR_ACCESS_DENIED","permission_denied"],["ERR_MODULE_NOT_FOUND","module_not_found"],
  ["ERR_INVALID_ARG_TYPE","invalid_argument"],["ECONNREFUSED","connection_refused"],
  ["ECONNRESET","connection_reset"],["ETIMEDOUT","network_timeout"],["UND_ERR_CONNECT_TIMEOUT","network_timeout"],
  ["ENOTFOUND","dns_failure"],["EAI_AGAIN","dns_failure"]
]);
const domKinds=new Map([
  ["AbortError","abort_error"],["TimeoutError","timeout_error"],["NetworkError","network_error"],
  ["EncodingError","encoding_error"],["NotSupportedError","not_supported"],
  ["SecurityError","security_error"],["InvalidStateError","invalid_state"],
  ["QuotaExceededError","quota_exceeded"],["DataCloneError","data_clone_error"]
]);
function ownData(value,key){
  try{return Object.getOwnPropertyDescriptor(value,key)?.value;}catch{return undefined;}
}
function closedErrorKind(value){
  if(value===null||typeof value!=="object")return "non_error";
  try{
    const code=fatalCodes.get(ownData(value,"code"));
    if(code)return code;
    if(value instanceof TypeError)return "type_error";
    if(value instanceof ReferenceError)return "reference_error";
    if(value instanceof SyntaxError)return "syntax_error";
    if(value instanceof RangeError)return "range_error";
    if(typeof DOMException==="function"&&value instanceof DOMException)return domKinds.get(value.name)??"dom_exception";
    if(typeof Event==="function"&&value instanceof Event)return "event";
    if(value instanceof Error||Error.isError?.(value))return "error";
  }catch{}
  return "non_error";
}
export function formatNativeFatalDiagnostic(origin,reason){
  if(!fatalOrigins.has(origin))return "";
  const kind=closedErrorKind(reason);
  // Foundry wraps a caught exception in Error({cause}); jsdom versions use
  // cause or detail. Inspect bounded own data properties, never getters.
  let cause=reason,causeKind="none";
  const seen=new Set([reason]);
  for(let depth=0;depth<3;depth++){
    const next=ownData(cause,"cause")??(origin==="jsdom_error"?ownData(cause,"detail"):undefined);
    if(next===undefined||seen.has(next))break;
    seen.add(next);cause=next;causeKind=closedErrorKind(cause);
    if(causeKind!=="error")break;
  }
  return " [native_fatal origin="+origin+" kind="+kind+" causeKind="+causeKind+"]";
}
