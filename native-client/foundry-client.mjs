// Boot the unmodified Foundry VTT client (core + system + modules served by the server) inside Node.js,
// logged in as one Foundry user, exactly as a browser does. Returns once Foundry fires its "ready" hook.
import vm from "node:vm";
import { register } from "node:module";
import { createBrowserEnvironment, installBrowserFetch, installQualificationWebAPIs } from "./browser-env.mjs";
import { assertRuntimeCompatibility } from "./runtime-compatibility.mjs";
import { waitForBabele } from "./babele-readiness.mjs";

export async function bootFoundryClient({ url, session, userId, skipPackages = [], allowModules = null, timeoutMs = 180000, log = () => {}, qualification = null, coreVersion, onPhase = () => {}, onFatal = () => {}, onBabeleDiagnostic = () => {} }) {
  const metrics = { start: performance.now() };
  onPhase("login");
  const jar = new Map();
  const cookieHeader = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
  const track = res => { for (const c of res.headers.getSetCookie?.() ?? []) { const m = c.match(/^([^=;\s]+)=([^;]*)/); if (m) jar.set(m[1], m[2]); } };

  // Reuse the authenticated MCP user's session in the new client connection.
  if (!session || /[;\r\n]/.test(session)) throw new Error("Missing Foundry session");
  jar.set("session", session);
  const page = await fetch(`${url}/game`, { headers: { cookie: cookieHeader() }, redirect: "manual" });
  track(page);
  if (page.status !== 200) throw new Error(`/game unavailable (${page.status})`);
  const html = await page.text();
  metrics.login = performance.now() - metrics.start;

  // 2. Browser environment with the server-rendered page.
  onPhase("browser_environment");
  const { dom, window } = createBrowserEnvironment({ url: `${url}/game`, html, log, onFatal });
  // Browser semantics: a page error is reported (stderr, operator journal) and the page keeps running.
  // Boot fails only if Foundry never becomes ready, or on a sandbox violation.
  window.addEventListener("error", event => {
    if (event.error?.code === "ERR_ACCESS_DENIED") onFatal(event.error,"window_error");
    else if (event.error) console.error("page error:", event.error?.stack ?? String(event.error));
  });
  if (coreVersion !== undefined) assertRuntimeCompatibility(coreVersion);
  for (const [k, v] of jar) dom.cookieJar.setCookieSync(`${k}=${v}`, url);
  installBrowserFetch(dom,qualification);
  if(qualification)installQualificationWebAPIs(window,qualification);
  register("./http-loader-hooks.mjs", import.meta.url, { data: { origin: new URL(url).origin, headers: { cookie: cookieHeader() } } });
  localStorage.setItem("core.noCanvas", "true");   // the "Disable Game Canvas" client setting

  // 3. Page scripts in browser order: inline scripts run during parsing, then deferred/module scripts in order.
  onPhase("scripts");
  const origin = new URL(url).origin;
  const scripts = [...window.document.querySelectorAll("script")];
  for (const s of scripts.filter(s => !s.src)) vm.runInThisContext(s.textContent, { filename: "page-inline.js" });
  const skip = new Set(skipPackages);
  const loaded = [];
  const skipped = new Set();
  for (const s of scripts.filter(s => s.src)) {
    const src = new URL(s.getAttribute("src"), `${url}/game`).href;
    if (new URL(src).origin !== origin) throw new Error("External Foundry script refused");
    const [, kind, pkg] = src.match(/\/(modules|systems)\/([^/]+)\//) ?? [];
    if (pkg && skip.has(pkg)) continue;
    // Allowlist: only the modules an operation needs run their code here (the system always does). Other
    // modules stay active in the world (packs, languages, settings) but their scripts are not executed.
    if (kind === "modules" && allowModules && !allowModules.has(pkg)) { skipped.add(pkg); continue; }
    if (s.type === "module") await import(src);
    else {
      const script = await fetch(src, {redirect: "error"});
      if (!script.ok) throw new Error("Native script HTTP failure");
      vm.runInThisContext(await script.text(), { filename: src });
    }
    loaded.push(src.replace(url, ""));
    // GPU-less environment: PIXI 7.4 compressed-texture detection dereferences a missing WebGL context.
    if (globalThis.PIXI?.detectCompressedTextures && !globalThis.__nfPixiAdapted) {
      PIXI.extensions.remove(PIXI.detectCompressedTextures);
      globalThis.__nfPixiAdapted = true;
    }
  }
  metrics.scripts = performance.now() - metrics.start;

  // 4. Foundry's own boot sequence.
  onPhase("ready_hook");
  // Foundry may catch a JS exception and report it via the error hook instead of rejecting boot.
  const onHookError = (location, error) => {
    if (error?.code === "ERR_ACCESS_DENIED" || error?.cause?.code === "ERR_ACCESS_DENIED") onFatal(error,"foundry_hook_error");
    else console.error("foundry error (" + location + "):", error?.stack ?? String(error));
  };
  Hooks.on("error", onHookError);
  const ready = new Promise(resolve => Hooks.once("ready", resolve));
  const babele = loaded.some(src => /^\/modules\/babele\/script\/babele\.js(?:\?|$)/.test(src))
    ? waitForBabele(Hooks,()=>globalThis.game,onBabeleDiagnostic) : null;
  let timer;
  const adapters = [];
  try {
    window.document.dispatchEvent(new window.Event("DOMContentLoaded", { bubbles: true }));
    const complete = ready.then(async () => {
      if (babele) {
        onPhase("babele_ready");
        adapters.push(await babele.ready);
        babele.check();
      }
      return "ready";
    });
    const outcome = await Promise.race([complete,
      new Promise(resolve => { timer = setTimeout(() => resolve("timeout"), timeoutMs); })]);
    if (outcome !== "ready") throw new Error("Foundry client did not reach ready");
  } finally {
    clearTimeout(timer);
    Hooks.off("error", onHookError);
    babele?.close();
  }
  if (!userId || globalThis.game.user.id !== userId) throw new Error("Foundry client identity mismatch");
  metrics.ready = performance.now() - metrics.start;
  metrics.babeleReady = Boolean(babele && adapters.length === 1);
  metrics.babeleVersion = metrics.babeleReady ? globalThis.game.modules.get("babele")?.version : null;
  if(babele)metrics.babeleDiagnostic=babele.diagnostic();
  metrics.loadedModules = [...new Set(loaded.flatMap(src => {
    const match = /^\/modules\/([^/]+)\//.exec(src);
    return match ? [match[1]] : [];
  }))].sort().map(id => ({id,version:globalThis.game.modules?.get(id)?.version??null}));
  return { game: globalThis.game, window, dom, loaded, skipped: [...skipped], metrics, adapters, checkAdapters: () => babele?.check() };
}
