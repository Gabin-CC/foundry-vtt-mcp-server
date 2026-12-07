// Node.js module customization hooks: load ES modules from http(s) URLs exactly as a browser would,
// resolving relative imports against the importing module's URL. Generic; nothing Foundry-specific.
let headers = {};
let origin;
const cache = new Map();

export async function initialize(data = {}) {
  headers = data.headers ?? {};
  origin = data.origin;
}

export async function resolve(specifier, context, nextResolve) {
  if (/^https?:\/\//.test(specifier)) return { url: specifier, shortCircuit: true };
  const parent = context.parentURL;
  if (parent && /^https?:\/\//.test(parent) && /^(\.{1,2}\/|\/)/.test(specifier)) {
    return { url: new URL(specifier, parent).href, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (!/^https?:\/\//.test(url)) return nextLoad(url, context);
  if (new URL(url).origin !== origin) throw new Error("External Foundry module refused");
  let source = cache.get(url);
  if (source === undefined) {
    const res = await fetch(url, { headers, redirect: "error" });
    if (!res.ok) throw new Error(`HTTP ${res.status} while loading module ${url}`);
    source = await res.text();
    cache.set(url, source);
  }
  return { format: url.split("?")[0].endsWith(".json") ? "json" : "module", source, shortCircuit: true };
}
