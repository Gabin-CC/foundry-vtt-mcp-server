// Capability admission for the worker, not a declaration of full Foundry compatibility.
import { register } from "node:module";
import {types} from "node:util";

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
// TypeError-only refinement: fixed tokens, never copy a message, frame, path,
// argument, or arbitrary error name into IPC. Evidence is a family hint, not
// proof that the named component caused the failure.
const NativeError=Error,NativeTypeError=TypeError;
const stackGetter=Object.getOwnPropertyDescriptor(new NativeTypeError(),"stack")?.get;
const prepareStack=Object.getOwnPropertyDescriptor(NativeError,"prepareStackTrace");
const originalToString=NativeError.prototype.toString;
function boundedTypeErrorStack(error){
  if(types.isProxy(error)||!types.isNativeError(error))return "";
  // Node 20 materializes a lazy V8 stack even during descriptor inspection.
  // Validate formatting BEFORE inspecting stack, including the data-property
  // branch. Never invoke arbitrary getters or modified error formatting.
  if(Object.getOwnPropertyDescriptor(globalThis,"Error")?.value!==NativeError||
     Object.getPrototypeOf(error)!==NativeTypeError.prototype||
     Object.getPrototypeOf(NativeTypeError.prototype)!==NativeError.prototype||
     Object.hasOwn(error,"toString")||Object.hasOwn(error,"name")||
     Object.hasOwn(NativeTypeError.prototype,"toString")||
     Object.getOwnPropertyDescriptor(NativeError.prototype,"toString")?.value!==originalToString||
     Object.getOwnPropertyDescriptor(NativeTypeError.prototype,"name")?.value!=="TypeError"||
     typeof ownData(error,"message")!=="string")return "";
  const current=Object.getOwnPropertyDescriptor(NativeError,"prepareStackTrace");
  if(current?.get||current?.set||current?.value!==prepareStack?.value||
     Boolean(current)!==Boolean(prepareStack)||
     Object.getPrototypeOf(NativeError)!==Function.prototype||
     Object.hasOwn(Function.prototype,"prepareStackTrace")||
     Object.hasOwn(Object.prototype,"prepareStackTrace"))return "";
  const d=Object.getOwnPropertyDescriptor(error,"stack");
  if(typeof d?.value==="string")return d.value.slice(0,16384);
  // Newer V8 uses a lazy native accessor; arbitrary accessors are refused.
  if(!stackGetter||d?.get!==stackGetter)return "";
  const value=Reflect.apply(stackGetter,error,[]);
  return typeof value==="string"?value.slice(0,16384):"";
}
function typeErrorCategory(message){
  if(/(?:not of type|not an instance of|must be an? |expected (?:an? )?)[^\r\n]{0,40}\bAbortSignal\b/i.test(message))return "abort_signal_brand";
  if(/(?:not of type|not an instance of|must be an? |expected (?:an? )?)[^\r\n]{0,40}\b(?:Event|EventTarget|MouseEvent|MessageEvent|Window|Blob|File|FormData|Node|HTMLElement|Element)\b/i.test(message))return "dom_brand";
  if(/\billegal invocation\b|\bincompatible receiver\b|\bcalled on incompatible\b|\breceiver must be\b/i.test(message))return "receiver_brand";
  if(/\bis not a function\b|\bis not a constructor\b/i.test(message))return "missing_callable";
  if(/\bCannot (?:read|set) properties of (?:undefined|null)\b|\bCannot (?:read|set) property [^\r\n]{0,120} of (?:undefined|null)\b/i.test(message))return "nullish_access";
  if(/\bnot iterable\b|\bis not async iterable\b/i.test(message))return "not_iterable";
  if(/\bread only property\b|\bwhich has only a getter\b|\bCannot assign to read only\b/i.test(message))return "readonly_assignment";
  if(/\bFailed to (?:execute|construct|convert)\b/i.test(message))return "webidl_operation";
  return "unknown";
}
function frameFamily(line){
  if(/[/\\]native-client[/\\](?:dom-compatibility|browser-env)\.mjs(?::\d+){1,2}\)?\s*$/.test(line))return "dom_shim";
  if(/[/\\]jsdom[/\\]lib[/\\]jsdom[/\\]living[/\\]generated[/\\]/.test(line)||/[/\\]webidl-conversions[/\\]/.test(line))return "webidl";
  if(/[/\\]jsdom[/\\]/.test(line))return "jsdom";
  if(/[/\\]nwsapi[/\\]/.test(line))return "selector_engine";
  if(/[/\\]modules[/\\]babele[/\\]/.test(line))return "babele";
  if(/[/\\]modules[/\\](?:lib-wrapper|dnd5e_fr-FR|foundryvtt-dnd5e-fr)[/\\]/.test(line))return "translation_module";
  if(/[/\\]systems[/\\]dnd5e[/\\]/.test(line))return "dnd5e";
  if(/[/\\]scripts[/\\]foundry\.mjs(?::\d+){1,2}\)?\s*$/.test(line))return "foundry_core";
  if(/[/\\]native-client[/\\]/.test(line))return "native_client";
  if(/\bnode:internal\/(?:deps\/undici|webstreams|abort_controller|event_target)\b/.test(line))return "node_webapi";
  return null;
}
function typeErrorHints(error){
  let category="unknown",frame="unknown",caller="unknown";
  try{
    if(types.isProxy(error)||!types.isNativeError(error))return " type="+category+" frame="+frame+" caller="+caller;
    const message=ownData(error,"message");
    if(typeof message==="string")category=typeErrorCategory(message.slice(0,1024));
    // Ignore error header and only inspect bounded V8 frame-shaped lines.
    const families=[];
    for(const line of boundedTypeErrorStack(error).split("\n").slice(1,17)){
      if(!/^\s+at\s/.test(line))continue;
      const family=frameFamily(line);
      if(family&&!families.includes(family))families.push(family);
      if(families.length===2)break;
    }
    [frame="unknown",caller="unknown"]=families;
  }catch{}
  return " type="+category+" frame="+frame+" caller="+caller;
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
  const hints=kind==="type_error"?typeErrorHints(reason):causeKind==="type_error"?typeErrorHints(cause):"";
  return " [native_fatal origin="+origin+" kind="+kind+" causeKind="+causeKind+hints+"]";
}
