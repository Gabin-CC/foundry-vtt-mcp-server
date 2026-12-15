// Node features the Foundry client needs (Foundry 14 uses Map#getOrInsert, i.e. Node 26+).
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
