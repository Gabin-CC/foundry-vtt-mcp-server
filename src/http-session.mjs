import { createHash } from "node:crypto";

const keyOf = (user, pass) => createHash("sha256").update(JSON.stringify([user.toLowerCase(), pass])).digest("hex");
const validRole = role => [1, 2, 3, 4].includes(Number(role));

/** A lease covers a complete HTTP request. Recheck role on every acquisition,
 * reauthenticate after a bounded age and fail closed on verification errors. */
export class FoundrySessionStore {
  constructor({ login, idleMs = 10000, maxAgeMs = 60000, clock = Date.now }) {
    Object.assign(this, { login, idleMs, maxAgeMs, clock });
    this.entries = new Map();
  }
  discard(key, entry) {
    entry.invalid = true;
    if (entry.busy || entry.pending) return;
    if (this.entries.get(key) === entry) this.entries.delete(key);
    entry.s?.close();
  }
  async currentRole(s) {
    const users = await s.doc("get", "User", { query: { _id: s.userId } });
    const user = Array.isArray(users) && users.find(u => u._id === s.userId);
    return user && validRole(user.role) ? Number(user.role) : null;
  }
  async verify(key, entry, user, pass) {
    try {
      if (!entry.invalid && entry.s?.alive) {
        const role = await this.currentRole(entry.s);
        if (role === null) { entry.invalid = true; return null; }
        if (role === Number(entry.s.user?.role) && this.clock() - entry.created < this.maxAgeMs) return entry.s;
      }
      entry.invalid = true;
      if (entry.busy) throw new Error("Session changed or expired; retry after in-flight requests finish");
      entry.s?.close();
      entry.s = null;
      const s = await this.login(user, pass);
      if (!s) return null;
      entry.s = s;
      const role = await this.currentRole(s);
      if (role === null || role !== Number(s.user?.role) || !s.alive) return null;
      entry.created = this.clock();
      entry.invalid = false;
      return s;
    } catch (error) {
      entry.invalid = true;
      throw error;
    }
  }
  async acquire(user, pass) {
    if (!user || !pass) return null;
    const key = keyOf(user, pass);
    let entry = this.entries.get(key);
    if (!entry) {
      entry = { busy: 0, last: this.clock(), invalid: true };
      this.entries.set(key, entry);
    }
    if (!entry.pending) {
      entry.pending = this.verify(key, entry, user, pass).finally(() => {
        entry.pending = null;
        if (entry.invalid) this.discard(key, entry);
      });
    }
    const s = await entry.pending;
    if (!s || entry.invalid || !s.alive || this.entries.get(key) !== entry || entry.s !== s) return null;
    entry.busy++;
    entry.last = this.clock();
    let released = false;
    return { session: s, release: () => {
      if (released) return;
      released = true;
      entry.busy--;
      entry.last = this.clock();
      if (entry.invalid) this.discard(key, entry);
    }};
  }
  prune() {
    for (const [key, entry] of this.entries) {
      if (!entry.pending && !entry.busy && this.clock() - entry.last > this.idleMs) this.discard(key, entry);
    }
  }
}
