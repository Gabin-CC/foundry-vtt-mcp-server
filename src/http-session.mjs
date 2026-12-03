import crypto from "node:crypto";

export const credentialKey = (user, pass) =>
  crypto.createHash("sha256").update(user.toLowerCase() + "\0" + pass).digest("hex");

/** Cache Foundry sessions, but never trust a login-time role indefinitely. */
export class FoundrySessionStore {
  constructor({ login, idleMs = 10000, maxAgeMs = 60000, clock = Date.now }) {
    this.login = login;
    this.idleMs = idleMs;
    this.maxAgeMs = maxAgeMs;
    this.clock = clock;
    this.entries = new Map();
  }

  async get(user, pass) {
    const key = credentialKey(user, pass);
    const old = this.entries.get(key);
    if (old?.pending) return old.pending;
    if (old?.s?.alive) {
      // Serialize role checks for concurrent callers. Re-login on expiration
      // or changed role; never return stale elevated privileges on failure.
      if (old.check) return old.check;
      old.check = this.verify(key, old, user, pass).finally(() => { delete old.check; });
      return old.check;
    }
    return this.connect(key, user, pass);
  }

  async verify(key, entry, user, pass) {
    const users = await entry.s.doc("get", "User", { query: { _id: entry.s.userId } });
    const current = Array.isArray(users) && users.find(u => u._id === entry.s.userId);
    if (!current || ![1, 2, 3, 4].includes(Number(current.role))) {
      if (!entry.busy) { entry.s.close(); this.entries.delete(key); }
      return null;
    }
    if (Number(current.role) === Number(entry.s.user?.role) &&
        this.clock() - entry.created < this.maxAgeMs) {
      entry.last = this.clock();
      return entry.s;
    }
    if (entry.busy) throw new Error("Session privileges changed or authentication expired; retry after in-flight requests finish");
    entry.s.close();
    this.entries.delete(key);
    return this.connect(key, user, pass);
  }

  connect(key, user, pass) {
    const pending = Promise.resolve().then(() => this.login(user, pass)).then(s => {
      if (s) this.entries.set(key, { s, last: this.clock(), created: this.clock() });
      else this.entries.delete(key);
      return s;
    }).catch(error => { this.entries.delete(key); throw error; });
    this.entries.set(key, { pending });
    return pending;
  }

  prune() {
    for (const [key, entry] of this.entries) {
      if (entry.s && !entry.busy && !entry.check && this.clock() - entry.last > this.idleMs) {
        entry.s.close();
        this.entries.delete(key);
      }
    }
  }
}
