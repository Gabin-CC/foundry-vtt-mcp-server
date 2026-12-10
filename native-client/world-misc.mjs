// Staged Foundry v14 adapters. Not an IPC/public tool entry point.
// Only GM sessions are permitted in this candidate; no public/chat disclosure by default.
const ID = /^[A-Za-z0-9]{16}$/;
const modes = new Set(["gm", "self"]);
function gm(runtime) { if (Number(runtime?.user?.role) < 3 || !runtime?.user) throw new Error("GM required for staged world actions"); }
function only(a, keys) {
  if (!a || typeof a !== "object" || Array.isArray(a) || Object.keys(a).some(k => !keys.includes(k))) throw new Error("Invalid world action arguments");
}
function get(collection, id, runtime, write = false) {
  if (typeof id !== "string" || !ID.test(id)) throw new Error("Invalid document ID");
  const doc = collection?.get(id);
  if (!doc?.testUserPermission?.(runtime.user, "OBSERVER") || (write && !doc.canUserModify?.(runtime.user, "update")))
    throw new Error("Document unavailable or not authorized");
  return doc;
}
async function call(doc, name, ...args) {
  if (typeof doc?.[name] !== "function") throw new Error("Native method unavailable: " + name);
  return doc[name](...args);
}
function ack(result) {
  if (!result) throw new Error("Native acknowledgement missing; inspect Foundry before retrying");
  return result;
}
function count(n) {
  if (!Number.isSafeInteger(n) || n < 1 || n > 100) throw new Error("Count must be 1–100");
  return n;
}
function uniqueIds(value, limit = 100) {
  if (!Array.isArray(value) || !value.length || value.length > limit || value.some(x => typeof x !== "string" || !ID.test(x)) || new Set(value).size !== value.length)
    throw new Error("Invalid or duplicate document IDs");
  return value;
}
export async function executeWorldTable(a, runtime = globalThis.game) {
  only(a, ["operation", "tableId", "count", "chat", "mode"]);
  gm(runtime);
  if (!["roll", "draw", "reset"].includes(a.operation)) throw new Error("Unknown table operation");
  const table = get(runtime.tables, a.tableId, runtime, a.operation !== "roll");
  if (a.operation === "reset") {
    if (a.count !== undefined || a.chat !== undefined || a.mode !== undefined) throw new Error("Unexpected reset options");
    ack(await call(table, "resetResults"));
    return { status: "committed", tableId: table.id };
  }
  if (a.chat !== undefined && typeof a.chat !== "boolean") throw new Error("Invalid chat option");
  if (a.mode !== undefined && !modes.has(a.mode)) throw new Error("Only private chat is qualified in staged adapter");
  // Nested tables are a separate security/transaction gate. Refuse them before any draw, not after publication.
  if ([...table.results].some(result => typeof result.documentUuid === "string" && /(^|\.)RollTable\./.test(result.documentUuid)))
    throw new Error("Nested tables pending permission and lifecycle qualification");
  const n = count(a.count ?? 1);
  if (a.operation === "roll" && (n !== 1 || a.chat !== undefined || a.mode !== undefined)) throw new Error("Roll is one non-publishing evaluation");
  const options = { recursive: false, displayChat: a.chat === true, messageMode: a.mode ?? "self" };
  const out = a.operation === "roll" ? await call(table, "roll", { recursive: false, normalize: false })
    : n === 1 ? await call(table, "draw", options) : await call(table, "drawMany", n, options);
  if (!out?.roll || !Array.isArray(out.results)) throw new Error("Native draw result unavailable; inspect Foundry before retrying");
  return { status: a.operation === "roll" ? "evaluated" : "committed", tableId: table.id,
    roll: { total: out.roll.total, formula: out.roll.formula }, results: out.results.map(r => ({ id: r.id, name: r.name, documentUuid: r.documentUuid })) };
}

export async function executeWorldCards(a, runtime = globalThis.game, constants = globalThis.CONST) {
  only(a, ["operation", "fromId", "toIds", "number", "how", "cardIds"]);
  gm(runtime);
  if (!["shuffle", "recall", "draw", "deal", "pass", "discard"].includes(a.operation)) throw new Error("Unknown card operation");
  const from = get(runtime.cards, a.fromId, runtime, true);
  const op = a.operation;
  const allowed = ["operation", "fromId", ...(["draw", "deal"].includes(op) ? ["toIds", "number", "how"]
    : ["pass", "discard"].includes(op) ? ["toIds", "cardIds"] : [])];
  only(a, allowed);
  const quiet = { chatNotification: false };
  if (op === "shuffle" || op === "recall") {
    ack(await call(from, op, quiet));
  } else {
    const targets = uniqueIds(a.toIds, 20).map(id => get(runtime.cards, id, runtime, true));
    if (targets.some(t => t.id === from.id) || (op !== "deal" && targets.length !== 1)) throw new Error("Invalid card destination");
    if (op === "discard" && targets[0].type !== "pile") throw new Error("Explicit discard pile required");
    if (op === "draw" || op === "deal") {
      const n = count(a.number ?? 1);
      const key = ({ top: "TOP", bottom: "BOTTOM", random: "RANDOM" })[a.how ?? "top"];
      if (!key || !Object.hasOwn(constants?.CARD_DRAW_MODES ?? {}, key)) throw new Error("Native draw mode unavailable");
      const how = constants.CARD_DRAW_MODES[key];
      if (op === "draw") {
        const result = await call(targets[0], "draw", from, n, { how });
        if (!Array.isArray(result) || result.length !== n) throw new Error("Incomplete card draw; inspect Foundry before retrying");
      } else ack(await call(from, "deal", targets, n, { how, ...quiet }));
    } else {
      const ids = uniqueIds(a.cardIds);
      if (ids.some(id => !from.cards?.get(id))) throw new Error("Card not in source stack");
      const result = await call(from, "pass", targets[0], ids, { ...quiet, action: op });
      if (!Array.isArray(result) || result.length !== ids.length) throw new Error("Incomplete card transfer; inspect Foundry before retrying");
    }
  }
  // No card names, faces or embedded data in transport result.
  return { status: "committed", source: from.id };
}

export async function executeWorldPlaylist(a, runtime = globalThis.game) {
  only(a, ["operation", "playlistId", "soundId"]);
  gm(runtime);
  if (!["play", "stop", "next", "previous"].includes(a.operation)) throw new Error("Unknown playlist operation");
  const playlist = get(runtime.playlists, a.playlistId, runtime, true);
  const sound = a.soundId === undefined ? undefined : get(playlist.sounds, a.soundId, runtime, true);
  if (a.operation === "play") ack(await (sound ? call(playlist, "playSound", sound) : call(playlist, "playAll")));
  else if (a.operation === "stop") ack(await (sound ? call(playlist, "stopSound", sound) : call(playlist, "stopAll")));
  else ack(await call(playlist, "playNext", sound?.id, { direction: a.operation === "next" ? 1 : -1 }));
  return { status: "committed", playlistId: playlist.id };
}
