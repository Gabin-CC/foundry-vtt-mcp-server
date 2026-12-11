// Boot the unmodified Foundry VTT client (core + system + modules served by the server) inside Node.js,
// logged in as one Foundry user, exactly as a browser does. Returns once Foundry fires its "ready" hook.
import vm from "node:vm";
import { register } from "node:module";
import { createBrowserEnvironment, installBrowserFetch, installQualificationWebAPIs } from "./browser-env.mjs";


export async function bootFoundryClient({ url, session, userId, skipPackages = [], allowModules = null, timeoutMs = 180000, log = () => {}, qualification = null }) {
  const metrics = { start: performance.now() };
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
  const { dom, window } = createBrowserEnvironment({ url: `${url}/game`, html, log });
  for (const [k, v] of jar) dom.cookieJar.setCookieSync(`${k}=${v}`, url);
  installBrowserFetch(dom,qualification);
  if(qualification)installQualificationWebAPIs(window,qualification);
  register("./http-loader-hooks.mjs", import.meta.url, { data: { origin: new URL(url).origin, headers: { cookie: cookieHeader() } } });
  localStorage.setItem("core.noCanvas", "true");   // the "Disable Game Canvas" client setting

  // 3. Page scripts in browser order: inline scripts run during parsing, then deferred/module scripts in order.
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
    else vm.runInThisContext(await (await fetch(src, {redirect: "error"})).text(), { filename: src });
    loaded.push(src.replace(url, ""));
    // GPU-less environment: PIXI 7.4 compressed-texture detection dereferences a missing WebGL context.
    if (globalThis.PIXI?.detectCompressedTextures && !globalThis.__nfPixiAdapted) {
      PIXI.extensions.remove(PIXI.detectCompressedTextures);
      globalThis.__nfPixiAdapted = true;
    }
  }
  metrics.scripts = performance.now() - metrics.start;

  // 4. Foundry's own boot sequence.
  const ready = new Promise(resolve => Hooks.once("ready", resolve));
  window.document.dispatchEvent(new window.Event("DOMContentLoaded", { bubbles: true }));
  let timer;
  const outcome = await Promise.race([ready.then(() => "ready"),
    new Promise(resolve => { timer = setTimeout(() => resolve("timeout"), timeoutMs); })]);
  clearTimeout(timer);
  if (outcome !== "ready") throw new Error("Foundry client did not reach ready");
  if (!userId || globalThis.game.user.id !== userId) throw new Error("Foundry client identity mismatch");
  metrics.ready = performance.now() - metrics.start;
  return { game: globalThis.game, window, dom, loaded, skipped: [...skipped], metrics };
}
