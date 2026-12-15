import express from "express";
import { rateLimit } from "express-rate-limit";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { mcpAuthRouter } from "@modelcontextprotocol/sdk/server/auth/router.js";
import { FoundrySession } from "./foundry.mjs";
import { createFoundryOAuth, oauthEncryptionKey } from "./oauth.mjs";
import { message } from "./i18n.mjs";
import { FoundrySessionStore } from "./http-session.mjs";
import { makeServer } from "./tool-dispatch.mjs";
const PORT = Number(process.env.PORT || 8808);
const HOST = process.env.HOST || "127.0.0.1";
const TRUSTED_PROXY = process.env.TRUSTED_PROXY || ""; // IP du reverse proxy dont on accepte X-Forwarded-For
// L'écran de connexion de Foundry grise les comptes déjà actifs : tant que le MCP garde sa session, le joueur ne
// peut pas (re)venir dans son navigateur. La connexion du MCP est donc relâchée quelques secondes après le dernier
// appel (IDLE_SECONDS, défaut 10 s). Le MCP, lui, fonctionne même si le joueur est connecté.
const IDLE_MS = (Number(process.env.IDLE_SECONDS) || 10) * 1000;
// ---------- sessions Foundry en cache ----------
const sessionStore = new FoundrySessionStore({
  login: (user, pass) => FoundrySession.login(user, pass), idleMs: IDLE_MS
});
if (process.env.NO_LISTEN !== "1") setInterval(() => sessionStore.prune(), 2000).unref();

// ---------- anti brute-force ----------
const fails = new Map(); // ip -> [timestamps]
const clientIp = req => {
  const remote = req.socket.remoteAddress?.replace("::ffff:", "");
  const xff = req.headers["x-forwarded-for"];
  return remote === TRUSTED_PROXY && xff ? String(xff).split(",")[0].trim() : remote;
};
const recentFails = ip => (fails.get(ip) || []).filter(t => Date.now() - t < 15 * 60 * 1000);
if (process.env.NO_LISTEN !== "1") setInterval(() => {
  for (const ip of fails.keys()) {
    const active = recentFails(ip);
    if (active.length) fails.set(ip, active); else fails.delete(ip);
  }
}, 60000).unref();

const deny = (res, code, msg, challenge) => {
  const h = { "content-type": "application/json" };
  if (code === 401) h["www-authenticate"] = challenge || 'Basic realm="Foundry VTT", charset="UTF-8"';
  res.writeHead(code, h).end(JSON.stringify({ error: msg }));
};

if (process.env.NO_LISTEN !== "1") {
const app = express();
// Derrière le reverse proxy, req.ip doit être l'IP réelle du client (anti brute-force et rate limit).
app.set("trust proxy", TRUSTED_PROXY ? ip => ip === TRUSTED_PROXY : false);
const oauth = process.env.OAUTH_ENABLED === "1" ? createFoundryOAuth({
  mcpUrl: process.env.OAUTH_MCP_URL,
  key: oauthEncryptionKey(),
  stateFile: process.env.OAUTH_STATE_PATH,
  login: (user, pass) => FoundrySession.login(user, pass),
  redirectOrigins: (process.env.OAUTH_REDIRECT_ORIGINS || "https://chatgpt.com").split(",").map(x => x.trim()).filter(Boolean)
}) : null;

if (oauth) {
  // Journalise chaque étape OAuth : indispensable pour diagnostiquer un blocage côté client.
  const oauthPaths = new Set(["/authorize", "/token", "/register", "/revoke", "/oauth/approve",
    "/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-authorization-server"]);
  const corsOrigins = new Set((process.env.OAUTH_REDIRECT_ORIGINS || "https://chatgpt.com").split(",").map(x => x.trim()).filter(Boolean));
  app.use((req, res, next) => {
    const path = req.path;
    if (!oauthPaths.has(path)) return next();
    const start = Date.now();
    res.on("finish", () => console.log(`[oauth] ${req.method} ${path} → ${res.statusCode} (${Date.now() - start} ms)`));
    const origin = req.headers.origin;
    if (!origin || !corsOrigins.has(origin)) return next();
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Access-Control-Max-Age", "600");
    if (req.method === "OPTIONS") return res.status(204).end();
    next();
  });
  app.use(mcpAuthRouter({
    provider: oauth.provider,
    issuerUrl: new URL(oauth.resource.origin),
    resourceServerUrl: oauth.resource,
    scopesSupported: ["foundry:access"],
    resourceName: "Foundry VTT MCP"
  }));
  app.post("/oauth/approve",
    rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: "draft-7", legacyHeaders: false,
      skipSuccessfulRequests: true, keyGenerator: req => clientIp(req) || "unknown" }),
    express.urlencoded({ extended: false, limit: "8kb" }), oauth.approve);
}

app.use(async (req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/mcp-health") return res.writeHead(200).end("ok");
  if (url.pathname !== "/mcp") return deny(res, 404, "not found");
  const ip = clientIp(req);
  if (recentFails(ip).length >= 10) return deny(res, 429, message("Too many authentication failures, try again in 15 minutes", "Trop d'échecs d'authentification, réessaie dans 15 min"));
  const authorization = req.headers.authorization || "";
  const basic = /^Basic\s+(.+)$/i.exec(authorization);
  const bearer = /^Bearer\s+(.+)$/i.exec(authorization);
  const bearerChallenge = oauth ? `Bearer resource_metadata="${oauth.metadataUrl}"` : undefined;
  let user, pass;
  if (basic) {
    const dec = Buffer.from(basic[1], "base64").toString("utf8");
    const i = dec.indexOf(":");
    user = i > 0 ? dec.slice(0, i) : "";
    pass = i > 0 ? dec.slice(i + 1) : "";
  } else if (bearer && oauth) {
    try { ({ username: user, password: pass } = await oauth.credentialsForToken(bearer[1])); }
    catch { return deny(res, 401, message("Invalid or expired OAuth token", "Jeton OAuth invalide ou expiré"), bearerChallenge); }
  } else {
    return deny(res, 401, message("Authentication required", "Authentification requise"), bearerChallenge);
  }
  let lease;
  try { lease = await sessionStore.acquire(user, pass); }
  catch (e) { return deny(res, 503, message("Foundry authentication unavailable", "Authentification Foundry indisponible")); }
  const fs = lease?.session;
  if (lease) {
    if (res.destroyed) { lease.release(); return; }
    res.once("close", lease.release);
  }
  if (!fs) {
    fails.set(ip, [...recentFails(ip), Date.now()]);
    console.warn(`[auth] échec pour "${user}" depuis ${ip}`);
    return deny(res, 401, message("Invalid Foundry credentials", "Identifiants Foundry invalides"), bearer ? bearerChallenge : undefined);
  }
  if (req.method !== "POST") return deny(res, 405, message("Stateless MCP server: POST only", "Serveur MCP sans état : POST uniquement"));
  // The AI bridge acts through an Assistant GM account for Foundry operations;
  // its per-message audience can explicitly DOWNGRADE rules visibility.
  // An ordinary player's credentials can never acquire GM rules with a header.
  const rulesAudience = req.headers["x-rules-audience"] === "player" ? "player" : undefined;
  // Restrictive only: this header never elevates role or document visibility.
  const bridgeReplies=req.headers["x-foundry-bridge-replies"]==="1";
  const server = makeServer(fs, rulesAudience, undefined, {bridgeReplies});
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on("close", () => { transport.close(); server.close(); });
  await server.connect(transport);
  await transport.handleRequest(req, res);
});
const server = app.listen(PORT, HOST, () => console.log(`MCP Foundry sur :${PORT}/mcp${oauth ? " (OAuth + Basic)" : " (Basic)"}`));
// Behind a reverse proxy (Traefik keeps idle upstream connections 90 s): Node's 5 s keep-alive default closes
// connections the proxy then reuses, which surfaces as intermittent 502 Bad Gateway. Outlive the proxy.
server.keepAliveTimeout = Number(process.env.HTTP_KEEPALIVE_MS) || 120_000;
server.headersTimeout = server.keepAliveTimeout + 5_000;
// Native operations (cold boot + advancement) can exceed Node's default request timeout on slow hosts.
server.requestTimeout = 600_000;
}

