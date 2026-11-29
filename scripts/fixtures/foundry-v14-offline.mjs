/** Synthetic, deterministic Foundry v14/dnd5e session for offline MCP contract tests.
 * No data here is claimed to be exported from a live Foundry installation.
 * Writes fail closed, so tests cannot accidentally modify a real world.
 */
export function offlineFoundryV14({ actors = [], compendiums = {}, userRole = 4 } = {}) {
  const world = { id: "mcp-v14-offline", title: "[MCP TEST] Synthetic V14",
    coreVersion: "14.370", system: "dnd5e" };
  const packs = Object.entries(compendiums).map(([id, value]) => ({ id,
    type: value.type || "Item", packageName: id.split(".")[0],
    label: value.label || id }));
  const requests = [], writes = [];
  const session = {
    userId: "offlineUser00001", user: { id: "offlineUser00001", name: "Offline GM", role: userRole }, world,
    async worldData() { return structuredClone({ ...world, packs }); },
    async doc(action, type, opts = {}) {
      requests.push({ action, type, opts: structuredClone(opts) });
      if (action !== "get") {
        writes.push({ action, type, opts: structuredClone(opts) });
        throw new Error(`Offline Foundry fixture blocks ${action} ${type}`);
      }
      let rows = [];
      if (opts.pack) {
        const pack = compendiums[opts.pack];
        if (pack?.type === type || (!pack?.type && type === "Item")) rows = pack.documents || [];
      } else if (opts.parentUuid?.startsWith("Actor.") && type === "Item") {
        rows = actors.find(a => `Actor.${a._id}` === opts.parentUuid)?.items || [];
      } else if (type === "Actor") rows = actors;
      if (opts.query) rows = rows.filter(row => Object.entries(opts.query).every(([k, v]) => row[k] === v));
      return structuredClone(rows);
    }
  };
  return { session, requests, writes, world, packs };
}
