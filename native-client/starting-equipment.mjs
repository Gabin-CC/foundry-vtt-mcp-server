import {assertRuntimeSource,checkRuntimeSource,nativeSourcePolicyMetadata} from "./source-policy.mjs";
import {canonicalRef} from "./rules-admission.mjs";

// A native template may reference the publisher PHB equipment pack. D&D5e
// 6.1.0 registers its own equipment24 redirect when the PHB module is inactive.
// Follow ONLY that exact installed registry entry, in ordinary mode, for a
// link supplied by the native template (not a caller-chosen UUID or alias).
// Admit the resolved document itself, never the missing publisher document.
export function nativeEquipmentLinkMatches(link,doc){
  if(typeof link!=="string"||!doc)return false;
  if(nativeSourcePolicyMetadata().mode!=="native-declared"||
     !/^Compendium\.dnd-players-handbook\.equipment\.Item\.[A-Za-z0-9]{16}$/.test(link))
    return doc.uuid===link;
  const target=canonicalRef(link);
  if(target===link)return doc.uuid===link;
  if(globalThis.game?.modules?.get?.("dnd-players-handbook")?.active===true)return false;
  return doc.uuid===target;
}
// Read-only projection of the native StartingEquipmentTemplate (dnd5e 6.1.0).
// dnd5e 6.1.0 provides equipment data and native document lifecycle, not a complete acquisition dialog.
// This adapter validates selections against that model; native Item.createWithContents and document writes perform acquisition.
export async function startingEquipmentOptions(docs, { resolve = uuid => fromUuid(uuid), user = game.user } = {}) {
  const sources = [];
  for (const doc of docs.filter(Boolean)) {
    if (!doc.testUserPermission(user, "OBSERVER")) throw new Error("Starting equipment source unavailable");
    const entries = [];
    for (const e of doc.system.startingEquipment ?? []) {
      const row = { id: e._id, group: e.group ?? null, sort: e.sort, type: e.type,
        count: e.count ?? null, requires_proficiency: !!e.requiresProficiency };
      if (e.type === "linked") {
        let linked;
        try { linked = await resolve(e.key); } catch { /* do not expose inaccessible references */ }
        if (linked?.testUserPermission(user, "OBSERVER") && nativeEquipmentLinkMatches(e.key,linked)) {
          row.uuid = linked.uuid; row.name = linked.name;
        } else row.unavailable = true;
      } else if (e.key !== undefined) row.key = e.key;
      entries.push(row);
    }
    sources.push({ uuid: doc.uuid, name: doc.name, type: doc.type, entries, wealth_formula: doc.system.wealth || null,
      ...(entries.length || doc.system.wealth ? {} : { data_missing: true }) });
  }
  return { status: "not_requested", sources,
    note: "Supply choices[\"equipment:class\"] / choices[\"equipment:background\"] to acquire equipment during build_actor. No grant without explicit decisions." };
}

// Registry source UUIDs are native base-item references, not an unrestricted compendium query.
function categoryIds(entry, config) {
  switch (entry.type) {
    case "weapon": return Object.values(config.weaponIds ?? {});
    case "armor": return [...Object.values(config.armorIds ?? {}), ...Object.values(config.shieldIds ?? {})];
    case "tool": return Object.values(config.tools ?? {}).map(t => t.id);
    case "focus": return Object.entries(config.focusTypes ?? {}).filter(([k]) => !entry.key || k === entry.key)
      .flatMap(([, v]) => Object.values(v.itemIds ?? {}));
    default: throw new Error("Unsupported native equipment entry type");
  }
}
function matchesCategory(entry, item, config) {
  const type = item.system.type?.value;
  switch (entry.type) {
    case "weapon": return item.type === "weapon" && (!entry.key || type === entry.key || config.weaponProficienciesMap?.[type] === entry.key);
    case "armor": return item.type === "equipment" && item.system.isArmor && (!entry.key || type === entry.key);
    case "tool": return item.type === "tool" && (!entry.key || type === entry.key);
    case "focus": return true; // category membership comes from native focusTypes.itemIds, not names
    default: return false;
  }
}
const positiveCount = n => Number.isSafeInteger(n) && n > 0 && n <= 1000;
const decision = (key, source, field, options, count) => ({
  key, type: "starting_equipment", source: { uuid: source.uuid, name: source.name }, field, options,
  ...(count === undefined ? {} : { count })
});
const owns = (object, key) => Object.hasOwn(object, key);
const validObject = o => !!o && typeof o === "object" && !Array.isArray(o);
const error = message => { throw new Error(message); };
const readablePhysical = (doc, user) => doc?.system?.isPhysical === true && doc.testUserPermission(user, "OBSERVER");

/** Resolve only the source model, with the explicit player decisions. No inventory or actor writes. */
export async function planStartingEquipment(docs, actor, choices, {
  user = game.user, config = CONFIG.DND5E, resolve = uuid => fromUuid(uuid),
  proficient = item => new Item.implementation(game.items.fromCompendium(item), { parent: actor }).system.proficiencyMultiplier > 0
} = {}) {
  const sources = docs.filter(Boolean), selected = [], currency = {}, required = [];
  const keys = new Set(sources.map(d => "equipment:" + d.type));
  if (Object.keys(choices).some(k => !keys.has(k))) error("Unknown starting equipment source");
  function addCurrency(key, value) {
    if (!owns(config.currencies, key) || !positiveCount(value)) error("Invalid native starting currency");
    currency[key] = (currency[key] ?? 0) + value;
  }
  for (const source of sources) {
    const key = "equipment:" + source.type;
    if (!source.testUserPermission(user, "OBSERVER") || source.system.source?.rules !== "2024") error("Readable 2024 equipment source required");
    await assertRuntimeSource(source,source.uuid,user,"sources",source.type);
    const entries = [...(source.system.startingEquipment ?? [])];
    const byId = new Map(entries.map(e => [e._id, e]));
    if (byId.size !== entries.length || entries.some(e => !e._id || (e.group && !byId.has(e.group))))
      error("Invalid native equipment tree");
    // Validate all parent paths (including disconnected cycles) before selecting a branch.
    for (const entry of entries) {
      const chain = new Set([entry._id]);
      let node = entry;
      while (node.group) {
        node = byId.get(node.group);
        if (!node || !["AND","OR"].includes(node.type) || chain.has(node._id)) error("Invalid or cyclic native equipment tree");
        chain.add(node._id);
        if (chain.size > 4) error("Invalid or cyclic native equipment tree");
      }
    }
    const roots = entries.filter(e => !e.group);
    const wealth = String(source.system.wealth ?? "");
    const fixedWealth = /^\d+$/.test(wealth) && positiveCount(Number(wealth));
    const modes = [...(roots.length ? [{ id: "equipment" }] : []), ...(fixedWealth ? [{ id: "wealth", count: Number(wealth), currency: config.defaultCurrency }] : [])];
    if (!modes.length) error("No supported equipment or fixed wealth data for " + source.name);
    const choice = choices[key];
    if (choice === undefined) { required.push(decision(key, source, "mode", modes)); continue; }
    if (!validObject(choice) || Object.keys(choice).some(k => !["mode","selections"].includes(k)) ||
        !modes.some(m => m.id === choice.mode) || (choice.selections !== undefined && !validObject(choice.selections)))
      error("Invalid starting equipment mode or selections");
    const selections = choice.selections ?? {};
    if (choice.mode === "wealth") {
      if (Object.keys(selections).length) error("Wealth and equipment selections are mutually exclusive");
      addCurrency(config.defaultCurrency, Number(wealth)); continue;
    }
    const seen = new Set(), used = new Set();
    const visit = async (e, depth = 1) => {
      if (seen.has(e._id) || depth > 4) error("Invalid or cyclic native equipment tree");
      seen.add(e._id);
      const n = e.count ?? 1;
      if (!positiveCount(n)) error("Invalid native equipment count");
      if (e.type === "AND" || e.type === "OR") {
        // The native model labels repeated groups, but does not define an acquisition dialog.
        // Never silently grant a single copy or infer repeated-OR selections.
        if (n !== 1) error("Repeated native equipment group acquisition not qualified");
        const children = [...e.children]; // native EquipmentEntryData.children, preserves native grouping/sort
        if (!children.length) error("Empty native equipment group");
        if (e.type === "AND") { for (const c of children) await visit(c, depth+1); return; }
        if (children.length === 1 && !owns(selections, e._id)) { await visit(children[0], depth+1); return; }
        const id = selections[e._id];
        if (id === undefined) { required.push(decision(key, source, e._id, children.map(c => ({ id: c._id, type: c.type })))); return; }
        used.add(e._id);
        const child = children.find(c => c._id === id);
        if (!child) error("Equipment option is not a child of the selected group");
        await visit(child, depth+1); return;
      }
      if (e.type === "currency") { addCurrency(e.key, n); return; }
      if (e.type === "linked") {
        const item = await resolve(e.key);
        if (!readablePhysical(item, user) || !nativeEquipmentLinkMatches(e.key,item)) error("Required native equipment document unavailable");
        await assertRuntimeSource(item,item.uuid,user,"equipment",item.type);
        if(!nativeEquipmentLinkMatches(e.key,item))error("Native equipment link changed");
        if (e.requiresProficiency && !proficient(item)) error("Required equipment proficiency not satisfied");
        selected.push({ uuid: item.uuid, count: n, source: source.uuid }); return;
      }
      const options = [];
      for (const uuid of new Set(categoryIds(e, config).filter(Boolean))) {
        let item;
        try { item = await resolve(uuid); } catch { continue; }
        if (!readablePhysical(item, user) || item.uuid !== uuid || !matchesCategory(e, item, config) ||
            (e.requiresProficiency && !proficient(item))) continue;
        // A denied alternative cannot block all the other native options.
        // Mandatory linked grants still fail closed, and selected equipment
        // is independently revalidated during native document preparation.
        const evidence = await checkRuntimeSource(item,uuid,user,"equipment",item.type);
        if (evidence.blocking) continue;
        options.push({ uuid, name: item.name });
      }
      if (!options.length) error("No readable native base items for equipment category");
      const picks = selections[e._id];
      if (picks === undefined) { required.push(decision(key, source, e._id, options, n)); return; }
      used.add(e._id);
      if (!Array.isArray(picks) || picks.length !== n || picks.some(uuid => !options.some(o => o.uuid === uuid)))
        error("Equipment category selection does not match native options/count");
      for (const uuid of picks) selected.push({ uuid, count: 1, source: source.uuid });
    };
    for (const root of roots) await visit(root);
    if (Object.keys(selections).some(k => !used.has(k))) error("Unused equipment selection");
  }
  return required.length ? { status:"decision_required", decisions:required } : { status:"planned", items:selected, currency, sourceUuids:sources.map(d=>d.uuid) };
}

/** Build native container/kit data without writes; every nested source must be readable. */
export async function prepareEquipmentDocuments(plan, { user = game.user, resolve = uuid => fromUuid(uuid),
  createWithContents = (items, options) => Item.implementation.createWithContents(items, options), recordSource = () => {} } = {}) {
  const data = [];
  for (const grant of plan.items) {
    const item = await resolve(grant.uuid);
    if (!readablePhysical(item,user) || item.uuid !== grant.uuid) error("Native equipment document unavailable");
    await assertRuntimeSource(item,grant.uuid,user,"equipment",item.type);recordSource(item.uuid);
    // Containers have native quantity=1; each copy gets its own native child IDs.
    const copies = item.type === "container" ? grant.count : 1;
    for (let i=0; i<copies; i++) {
      let visited=0;
      const prepared = await createWithContents([item], {
        async transformAll(doc) {
          if (!readablePhysical(doc,user)) error("Native equipment contents unavailable");
          await assertRuntimeSource(doc,doc.uuid,user,"equipment",doc.type);recordSource(doc.uuid);visited++;
          if (doc.system.activities?.getByType?.("cast")?.length) error("Equipment has asynchronous Cast lifecycle; native grant not yet qualified");
          return doc;
        },
        transformFirst(doc) {
          return doc.clone({ "system.quantity": item.type === "container" ? 1 : grant.count }, { keepId: true });
        }
      });
      if (!prepared?.length || prepared.length!==visited || prepared.some(row => !row._id)) error("Native equipment contents preparation failed");
      data.push(...prepared);
      if (data.length > 500) error("Starting equipment exceeds bounded document count");
    }
  }
  if (new Set(data.map(row => row._id)).size !== data.length) error("Native equipment ID collision");
  return data;
}

/** Only called during new actor build. A pending marker is never cleared or replayed on failure. */
export async function acquireStartingEquipment(actor, plan, options = {}) {
  const user = options.user ?? game.user;
  if (!actor.canUserModify(user,"update") || actor.getFlag("world","nativeFirstStartingEquipment"))
    error("Starting equipment already attempted or actor unavailable; inspect before retrying");
  const resolve=options.resolve??(uuid=>fromUuid(uuid));
  const verifyOrigin=async()=>{if(!Array.isArray(plan.sourceUuids)||!plan.sourceUuids.length)error("Missing equipment origin proof");for(const uuid of plan.sourceUuids){const doc=await resolve(uuid);await assertRuntimeSource(doc,uuid,user,"sources",doc?.type);}};
  await verifyOrigin();
  const uuids=new Set();
  const data = await prepareEquipmentDocuments(plan, {...options,recordSource:uuid=>uuids.add(uuid)});
  if (!actor.canUserModify(user,"update") || actor.getFlag("world","nativeFirstStartingEquipment") ||
      data.some(row => actor.items.has(row._id))) error("Starting equipment state changed before grant");
  await actor.setFlag("world","nativeFirstStartingEquipment",{ status:"pending" });
  if (!actor.canUserModify(user,"update")) error("Starting equipment permission changed");
  await verifyOrigin();
  for(const uuid of uuids){const doc=await resolve(uuid);await assertRuntimeSource(doc,uuid,user,"equipment",doc?.type);}
  if (!actor.canUserModify(user,"update")) error("Starting equipment permission changed");
  const created = data.length ? await actor.createEmbeddedDocuments("Item",data,{keepId:true}) : [];
  if (created.length !== data.length || data.some(row => !actor.items.has(row._id)))
    error("Native equipment write incomplete; inspect before retrying");
  const update = {};
  for (const [key, count] of Object.entries(plan.currency)) {
    const current = actor.system.currency?.[key];
    if (!Number.isSafeInteger(current) || !Number.isSafeInteger(current+count)) error("Native currency unavailable");
    update["system.currency."+key] = current+count;
  }
  if (Object.keys(update).length) {await verifyOrigin();if(!actor.canUserModify(user,"update"))error("Currency permission changed");await actor.update(update);}
  for (const [path,value] of Object.entries(update)) if (actor.system.currency[path.split(".").at(-1)] !== value)
    error("Native currency result uncertain; inspect before retrying");
  await actor.setFlag("world","nativeFirstStartingEquipment",{status:"acquired",items:created.map(i=>i.id),currency:plan.currency});
  return {status:"acquired",items:created.map(i=>i.id),currency:plan.currency};
}
