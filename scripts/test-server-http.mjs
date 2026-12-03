import assert from "node:assert/strict";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { message } from "../src/i18n.mjs";

async function unusedPort() {
  const socket = net.createServer();
  await new Promise(resolve => socket.listen(0, "127.0.0.1", resolve));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  return port;
}

async function launch(t, oauthEnabled) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "foundry-http-test-"));
  const port = await unusedPort();
  const child = spawn(process.execPath, ["src/server.mjs"], {
    cwd: process.cwd(), stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env, HOST: "127.0.0.1", PORT: String(port),
      OAUTH_ENABLED: oauthEnabled ? "1" : "0",
      OAUTH_MCP_URL: "https://foundry.example.org/mcp",
      OAUTH_ENCRYPTION_KEY: crypto.randomBytes(32).toString("hex"),
      OAUTH_STATE_PATH: path.join(dir, "oauth.json")
    }
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGTERM");
      await new Promise(resolve => child.once("exit", resolve));
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });
  let timeout;
  try {
    await Promise.race([
      new Promise((resolve, reject) => {
        let error = "";
        child.stderr.on("data", chunk => { error += String(chunk); });
        child.stdout.on("data", chunk => { if (String(chunk).includes("MCP Foundry sur")) resolve(); });
        child.on("exit", code => reject(new Error(`Serveur arrêté (${code}) : ${error}`)));
      }),
      new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error("Démarrage MCP trop lent")), 5000); })
    ]);
  } finally { clearTimeout(timeout); }
  return `http://127.0.0.1:${port}`;
}

test("HTTP : OAuth activé, challenge Bearer et endpoints de découverte", async t => {
  const base = await launch(t, true);
  const unauthorized = await fetch(`${base}/mcp`);
  assert.equal(unauthorized.status, 401);
  assert.equal((await unauthorized.json()).error, message("Authentication required", "Authentification requise"));
  assert.match(unauthorized.headers.get("www-authenticate"), /^Bearer resource_metadata="https:\/\/foundry\.example\.org\/\.well-known\/oauth-protected-resource\/mcp"$/);
  const invalidBearer = await fetch(`${base}/mcp`, { headers: { authorization: "Bearer invalide" } });
  assert.equal(invalidBearer.status, 401);
  assert.equal((await invalidBearer.json()).error, message("Invalid or expired OAuth token", "Jeton OAuth invalide ou expiré"));
  const metadata = await fetch(`${base}/.well-known/oauth-protected-resource/mcp`);
  assert.equal(metadata.status, 200);
  assert.equal((await metadata.json()).resource, "https://foundry.example.org/mcp");
  const hidden = await fetch(`${base}/random`);
  assert.equal(hidden.status, 404);
});

test("HTTP : mode Basic historique inchangé sans OAuth", async t => {
  const base = await launch(t, false);
  const unauthorized = await fetch(`${base}/mcp`);
  assert.equal(unauthorized.status, 401);
  assert.equal((await unauthorized.json()).error, message("Authentication required", "Authentification requise"));
  assert.match(unauthorized.headers.get("www-authenticate"), /^Basic realm=/);
  const noOauth = await fetch(`${base}/.well-known/oauth-protected-resource/mcp`);
  assert.equal(noOauth.status, 404);
});

test("session leases revalidate roles, isolate credentials and expire absolute age", async () => {
  const { FoundrySessionStore } = await import("../src/http-session.mjs");
  let now = 0, logins = 0, closed = 0;
  const roles = new Map([["gm", 4], ["player", 1]]);
  const store = new FoundrySessionStore({ clock: () => now, maxAgeMs: 100, idleMs: 20,
    login: async (u, p) => {
      logins++;
      if (p !== "valid" || !roles.has(u)) return null;
      return { alive: true, userId: u, user: { role: roles.get(u) },
        async doc() { return roles.has(u) ? [{ _id: u, role: roles.get(u) }] : []; },
        close() { this.alive = false; closed++; } };
    } });
  const a = await store.acquire("gm", "valid");
  const b = await store.acquire("player", "valid");
  assert.notEqual(a.session, b.session);
  assert.equal(await store.acquire("gm", "wrong"), null);
  roles.set("gm", 1);
  await assert.rejects(store.acquire("gm", "valid"), /in-flight/);
  a.release(); a.release();
  const c = await store.acquire("gm", "valid");
  assert.equal(c.session.user.role, 1);
  c.release();
  now = 101;
  const d = await store.acquire("gm", "valid");
  assert.notEqual(c.session, d.session);
  roles.delete("gm");
  assert.equal(await store.acquire("gm", "valid"), null);
  d.release(); b.release();
  now = 125;
  store.prune();
  assert.equal(store.entries.size, 0);
  assert.equal(closed, 4);
  assert.equal(logins, 5);
});

test("concurrent session requests share login; verification errors deny reuse", async () => {
  const { FoundrySessionStore } = await import("../src/http-session.mjs");
  let logins = 0, unavailable = false;
  const store = new FoundrySessionStore({ login: async () => {
    logins++;
    return { alive: true, userId: "id", user: { role: 4 },
      async doc() { if (unavailable) throw new Error("offline"); return [{ _id: "id", role: 4 }]; },
      close() { this.alive = false; } };
  } });
  const [a,b] = await Promise.all([store.acquire("u","p"),store.acquire("u","p")]);
  assert.equal(a.session,b.session);
  assert.equal(logins,1);
  a.release(); b.release();
  unavailable = true;
  await assert.rejects(store.acquire("u","p"), /offline/);
  assert.equal(store.entries.size,0);
  unavailable = false;
  const c = await store.acquire("u","p");
  assert.equal(logins,2);
  c.release();
});

test("MCP initialize advertises the package version", async () => {
  process.env.NO_LISTEN = "1";
  const { makeServer, SERVER_VERSION } = await import("../src/server.mjs");
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { InMemoryTransport } = await import("@modelcontextprotocol/sdk/inMemory.js");
  const manifest = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const lock = JSON.parse(fs.readFileSync(new URL("../package-lock.json", import.meta.url), "utf8"));
  assert.equal(SERVER_VERSION, manifest.version);
  assert.equal(lock.version, manifest.version);
  assert.equal(lock.packages[""].version, manifest.version);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = makeServer({ userId: "fixture", user: { role: 1 }, world: { id: "fixture" } });
  const client = new Client({ name: "fixture", version: "1" });
  try {
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    assert.equal(client.getServerVersion().version, manifest.version);
  } finally { await client.close(); await server.close(); }
});
