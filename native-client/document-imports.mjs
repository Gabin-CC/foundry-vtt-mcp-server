// Native import candidates; not wired to public tools until lifecycle/transaction parity is demonstrated.
const UUID = /^Compendium\.([^.]+)\.([^.]+)\.Item\.([A-Za-z0-9]{16})$/;
const ID = /^[A-Za-z0-9]{16}$/;
export async function exactCompendiumItem(uuid, { runtime = globalThis.game, resolve = globalThis.fromUuid } = {}) {
  const match = typeof uuid === "string" && UUID.exec(uuid);
  if (!match) throw new Error("Exact compendium Item UUID required");
  const pack = runtime.packs.get(match[1] + "." + match[2]);
  if (!pack || pack.documentName !== "Item" || !pack.testUserPermission?.(runtime.user, "OBSERVER"))
    throw new Error("Compendium unavailable or not authorized");
  if (typeof resolve !== "function") throw new Error("Native UUID resolver unavailable");
  const item = await resolve(uuid);
  if (!item || item.uuid !== uuid || item.documentName !== "Item" || !item.testUserPermission?.(runtime.user, "OBSERVER")) throw new Error("Exact compendium item unavailable");
  return item;
}

export async function prepareNativeScroll({ spellUuid }, env = {}) {
  const runtime = env.runtime ?? globalThis.game;
  const config = env.config ?? globalThis.CONFIG;
  const spell = await exactCompendiumItem(spellUuid, { ...env, runtime });
  if (spell.type !== "spell") throw new Error("Source is not a spell");
  const Item = config?.Item?.documentClass;
  if (typeof Item?.createScrollFromCompendiumSpell !== "function") throw new Error("Native scroll creation unavailable");
  const scroll = await Item.createScrollFromCompendiumSpell(spell.uuid, { dialog: false, explanation: "reference" });
  if (!scroll || typeof scroll.toObject !== "function" || scroll.type !== "consumable") throw new Error("Native scroll creation refused or unavailable");
  return scroll.toObject();
}

export async function prepareNativeItem({ sourceUuid }, env = {}) {
  const runtime = env.runtime ?? globalThis.game;
  const item = await exactCompendiumItem(sourceUuid, { ...env, runtime });
  if (typeof runtime.items?.fromCompendium !== "function") throw new Error("Native compendium conversion unavailable");
  const data = runtime.items.fromCompendium(item);
  if (!data || typeof data !== "object") throw new Error("Native compendium conversion refused");
  return data;
}

// Narrow acquisition candidate: ordinary non-character-grant items. Cast sources fail before write
// because dnd5e 6.1.0 onCreateActivities launches an unawaited embedded creation. No fallback or polling.
export async function importOrdinaryItem({ actorId, sourceUuid }, env = {}) {
  const runtime = env.runtime ?? globalThis.game;
  if (typeof actorId !== "string" || !ID.test(actorId)) throw new Error("Invalid actor ID");
  const actor = runtime.actors.get(actorId);
  // Preserve the existing MCP character-write boundary conservatively: this candidate is GM only.
  if (![3, 4].includes(Number(runtime.user?.role)) || !actor?.isOwner || !actor.canUserModify?.(runtime.user, "update"))
    throw new Error("GM and actor ownership required");
  const item = await exactCompendiumItem(sourceUuid, { ...env, runtime });
  if (item.system?.source?.rules !== "2024") throw new Error("D&D 2024 source metadata required; outer MCP provenance policy still required");
  if (!["weapon", "equipment", "consumable", "tool", "loot"].includes(item.type))
    throw new Error("Import requires another native workflow");
  if ((item.system?.advancement?.size ?? Object.keys(item.system?.advancement ?? {}).length) || item.items?.length)
    throw new Error("Bundled item or advancement requires another workflow");
  const acts = [...(item.system?.activities ?? [])];
  if (acts.some(a => a.type === "cast")) throw new Error("Cast lifecycle pending transaction qualification");
  if (item.system?.container) throw new Error("Container reference requires native drop workflow");
  if (typeof runtime.items?.fromCompendium !== "function" || typeof actor.createEmbeddedDocuments !== "function")
    throw new Error("Native item acquisition unavailable");
  const data = runtime.items.fromCompendium(item);
  if (!data || typeof data !== "object") throw new Error("Native compendium conversion refused");
  if(actor.type==="character"){
    data.system.quantity=1;
    if("equipped" in data.system)data.system.equipped=false;
    if("attuned" in data.system)data.system.attuned=false;
    if("container" in data.system)data.system.container=null;
    if(data.flags?.dnd5e){delete data.flags.dnd5e.advancementOrigin;delete data.flags.dnd5e.advancementRoot;}
  }
  const result = await actor.createEmbeddedDocuments("Item", [data]);
  if (!Array.isArray(result) || result.length !== 1 || !result[0]?.id)
    throw new Error("Item creation acknowledgement incomplete; inspect Foundry before retrying");
  if(actor.type==="character"&&(result[0].system?.quantity!==1||result[0]._stats?.compendiumSource!==sourceUuid||result[0].system?.equipped===true||result[0].system?.attuned===true))throw new Error("Inventory acknowledgement incomplete; inspect Foundry before retrying");
  return { status: "committed", id: result[0].id, sourceUuid };
}
