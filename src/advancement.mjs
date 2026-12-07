// Moteur d'avancement dnd5e côté serveur : rejoue ce que fait l'assistant de montée de niveau
// de Foundry (AdvancementManager) à partir des "advancements" décrits dans les objets
// (classe, sous-classe, espèce, historique, dons). Les choix sont demandés à l'appelant.
import { translateDoc, SKILLS, ABIL, SKILLS_EN, ABIL_EN } from "./dnd5e.mjs";
import { message } from "./i18n.mjs";
import { fixId, sanitizeItemData } from "./repair.mjs";
import { applyPatches } from "./patches.mjs";
import { book2024 } from "./book-sources.mjs";
import { discoverRootSources2024, loadRoot2024, rootIdentifier, parentIdentifier } from "./root-sources-2024.mjs";
import { approvedCorrection2024 } from "./edition.mjs";
import { synthesize, officialEquivalent, grantsFeatures, scaleUsesFormula, rebuiltAdvancements } from "./synth.mjs";
import { eligible2024AdvancementSpells, verifyExactSpellSource } from "./imported-2024-spells.mjs";
import { spellClassIdentifier, setSpellClass } from "./spell-class.mjs";

const advList = item => {
  const a = item?.system?.advancement;
  return Array.isArray(a) ? a : Object.values(a || {});
};
const LANGS = ["common", "sign", "draconic", "dwarvish", "elvish", "giant", "gnomish", "goblin", "halfling", "orc",
  "abyssal", "celestial", "deep", "infernal", "primordial", "sylvan", "undercommon", "druidic", "cant"];
const ARMOR = { lgt: message("light armor", "armures légères"), med: message("medium armor", "armures intermédiaires"),
  hvy: message("heavy armor", "armures lourdes"), shl: message("shields", "boucliers") };
// Pack IDs are registered package identities. Missing metadata is tolerated on
// Foundry 14, but an explicitly contradictory packageName must fail closed.
const isDnd5ePack = p => String(p?.id || "").startsWith("dnd5e.") &&
  (!p?.packageName || p.packageName === "dnd5e");

// ---------- accès compendium ----------
function parseUuid(uuid) {
  const m = /^Compendium\.([^.]+)\.([^.]+)\.(?:(\w+)\.)?([A-Za-z0-9]{16})$/.exec(uuid || "");
  return m ? { pack: `${m[1]}.${m[2]}`, type: m[3] || "Item", id: m[4] } : null;
}
export async function fetchUuid(fs, uuid) {
  // objets du monde : "Item.<id>" ou "Actor.<id>.Item.<id>"
  let m = /^Item\.([A-Za-z0-9]{16})$/.exec(uuid || "");
  if (m) { const d = (await fs.doc("get", "Item", { query: { _id: m[1] } })).find(x => x._id === m[1]); if (d) return synthesize(fs, d, structuredClone(d)); throw new Error(message(`Not found: ${uuid}`, `Introuvable : ${uuid}`)); }
  m = /^Actor\.([A-Za-z0-9]{16})\.Item\.([A-Za-z0-9]{16})$/.exec(uuid || "");
  if (m) { const d = (await fs.doc("get", "Item", { parentUuid: `Actor.${m[1]}`, query: {} })).find(x => x._id === m[2]); if (d) return d; throw new Error(message(`Not found: ${uuid}`, `Introuvable : ${uuid}`)); }
  const p = parseUuid(uuid);
  if (!p) throw new Error(message(`Invalid compendium UUID: ${uuid}`, `UUID de compendium invalide : ${uuid}`));
  const packs = (fs._packs2 ??= ((await fs.worldData()).packs || []));
  if (packs.some(x => x.id === p.pack)) {
    const d = (await fs.doc("get", p.type, { pack: p.pack, query: { _id: p.id } })).find(x => x._id === p.id);
    if (d) { const raw = structuredClone(d); return Object.assign(await synthesize(fs, await translateDoc(p.pack, d), raw), { __pack: p.pack }); }
  }
  // Ressource absente de ce compendium (ou compendium non installé) : on cherche la même
  // ressource (même _id) dans tous les compendiums installés du même type.
  const found = await findById(fs, p.type, p.id);
  if (found) { const raw = structuredClone(found.doc); return Object.assign(await synthesize(fs, await translateDoc(found.pack, found.doc), raw), { __pack: found.pack }); }
  throw new Error(message(`Resource not found in installed compendiums: ${uuid}`, `Ressource introuvable dans les compendiums installés : ${uuid}`));
}

async function findById(fs, type, id) {
  const packs = (fs._packs2 ??= ((await fs.worldData()).packs || [])).filter(x => x.type === type);
  fs._idIdx ??= new Map(); // pack -> Set(_id)
  for (const pk of packs) {
    if (!fs._idIdx.has(pk.id)) {
      let ids = [];
      try { ids = (await fs.doc("get", type, { pack: pk.id, query: {}, index: true, indexFields: ["_id"] })).map(x => x._id); } catch { /* ignore */ }
      fs._idIdx.set(pk.id, new Set(ids));
    }
    if (fs._idIdx.get(pk.id).has(id)) {
      const d = (await fs.doc("get", type, { pack: pk.id, query: { _id: id } })).find(x => x._id === id);
      if (d) return { pack: pk.id, doc: d };
    }
  }
  return null;
}

/** Resolve an explicit subclass choice for a new 2024 advancement, preserving
 * the actual selected source UUID. Historical replay intentionally opts out. */
export async function resolveSubclassChoice2024(fs, uuid, { load = fetchUuid, parent, preferMaintained = true } = {}) {
  const selected=await loadRoot2024(fs,uuid,{type:"subclass",parent,load});
  const sub=selected.doc;
  const requireFeatures=result=>{
    if(preferMaintained&&result.doc.flags?.plutonium&&!grantsFeatures(result.doc))
      throw Error("Incomplete 2024 subclass "+result.uuid+": mandatory feature advancements are missing; repair the exact source first.");
    return result;
  };
  if(!preferMaintained||!sub.__pack.startsWith("world."))return requireFeatures(selected);
  const packs=(await fs.worldData()).packs||[];
  const pack=packs.find(x=>x.id===sub.__pack&&x.type==="Item");
  const correction=await approvedCorrection2024(fs,packs,pack,sub);
  if(!correction)return requireFeatures(selected);
  const chosen=`Compendium.${correction.pack.id}.Item.${correction.id}`;
  const replacement=await loadRoot2024(fs,chosen,{type:"subclass",parent,load});
  if(replacement.evidence.replaces!==uuid)
    throw Error("Maintained subclass source changed during resolution");
  return requireFeatures({...replacement,replaces:uuid});
}

// ---------- classes des compendiums du monde (Plutonium) ----------
/**
 * Repli : classe d'un compendium du monde (importée par Plutonium) sans aucune aptitude, même après reconstruction
 * (synth.mjs). On utilise à la place la classe officielle équivalente (même system.identifier dans un compendium
 * du système dnd5e, ex. « fighter » -> dnd5e.classes24), et on le dit dans la réponse.
 * @returns {{root, src, note}} root/src inchangés si rien à faire ; note = message à remonter (ou null)
 */
// Strict character creation/progression cannot plan one root and apply a
// different one. Incomplete Plutonium imports must be repaired or explicitly
// replaced with a verified source before the first write.
export async function requireBuildableClass2024(fs,doc,uuid) {
  if(doc?.type!=="class"||doc.system?.source?.rules!=="2024"||
      !doc.flags?.plutonium||grantsFeatures(doc))return;
  const equivalent=await officialEquivalent(fs,doc);
  const suggestion=equivalent?.rules==="2024"?" Choose the exact equivalent "+equivalent.uuid+" explicitly.":" No same-edition publisher equivalent is installed.";
  throw Error("Incomplete 2024 class "+uuid+": mandatory feature advancements are missing."+suggestion);
}

export async function preferOfficialClass(fs, root, src) {
  if (root?.type !== "class" || !root.flags?.plutonium || grantsFeatures(root)) return { root, src, note: null };
  const ident = root.system?.identifier || "";
  const off = await officialEquivalent(fs, root);
  if (!off) return { root, src, note: message(
    `${root.name}: this world-compendium class grants no class feature and none could be rebuilt; no official class with identifier "${ident}" is installed — only hit points and proficiencies are applied.`,
    `${root.name} : cette classe du compendium du monde n'accorde aucune aptitude et aucune n'a pu être reconstruite ; aucune classe officielle d'identifiant « ${ident} » n'est installée — seuls les PV et les maîtrises sont appliqués.`) };
  const doc = await fetchUuid(fs, off.uuid);
  return { root: doc, src: off.uuid, note: message(
    `${root.name} (${src}) grants no class feature and none could be rebuilt from its Plutonium data: the official class "${doc.name}" (${off.uuid}, same identifier "${ident}") was used instead.`,
    `${root.name} (${src}) n'accorde aucune aptitude et aucune n'a pu être reconstruite depuis ses données Plutonium : la classe officielle « ${doc.name} » (${off.uuid}, même identifiant « ${ident} ») a été utilisée à la place.`) };
}

/**
 * Classe Plutonium déjà présente sur une fiche (importée avant la reconstruction) : avancements reconstruits
 * absents de l'objet. Les identifiants étant déterministes, une classe importée avec ses avancements reconstruits
 * ne renvoie rien.
 * @returns {{item, added}|null} item = copie de la classe complétée ; added = avancements à enregistrer sur l'objet
 */
export async function retrofitClass(fs, item) {
  if (item?.type !== "class" || !item.flags?.plutonium || grantsFeatures(item)) return null;
  const p = parseUuid(item._stats?.compendiumSource || item.flags?.dnd5e?.sourceId);
  if (!p) return null;
  const raw = (await fs.doc("get", "Item", { pack: p.pack, query: { _id: p.id } }).catch(() => [])).find(x => x._id === p.id);
  if (!raw?.flags?.plutonium) return null;
  const syn = await synthesize(fs, structuredClone(item), raw);
  const have = new Set(advList(item).map(a => a._id));
  const added = advList(syn).filter(a => !have.has(a._id));
  return added.length ? { item: syn, added } : null;
}

// ---------- listes de sorts de classe (pages de journal de type "spells") ----------
// A world/session can have different official spell compendiums. Never share
// a verified class list across independent Foundry connections.
const spellListCache = new WeakMap(); // Foundry session -> Map("class:cleric", Set(uuid))
export async function spellLists(fs) {
  const cached = spellListCache.get(fs);
  if (cached?.size) return cached;
  const lists = new Map();
  const w = await fs.worldData();
  // Foundry v14 installations can expose system packs without the legacy
  // `packageName` metadata (or with a different value). The registered pack
  // identity is authoritative: dnd5e.* identifies the installed system pack.
  // Never rely on packageName alone to discover the PHB 2024 spell lists.
  const systemJournals = (w.packs || []).filter(p => p.type === "JournalEntry" && isDnd5ePack(p));
  // PHB 2024 is the single source needed for these class-scoped lists. Read
  // it first; loading every SRD rules journal ahead of it is expensive.
  systemJournals.sort((a, b) => Number(b.id === "dnd5e.content24") - Number(a.id === "dnd5e.content24"));
  const complete = () => ["class:cleric", "class:druid", "class:paladin", "class:warlock", "class:wizard"]
    .every(key => lists.get(key)?.size);
  for (const p of systemJournals) {
    let docs = [];
    // dnd5e.content24 contains 53 journal entries, including very large class
    // chapters. Fetching the entire pack in one request may fail/truncate and
    // silently remove the 2024 Cleric/Paladin/etc spell lists. Fetch the exact
    // published Spells journal instead; it contains the eight class list pages.
    if (p.id === "dnd5e.content24") {
      try {
        docs = await fs.doc("get", "JournalEntry", {
          pack: p.id, query: { _id: "phbSpells0000000" } });
      } catch { /* Missing exact journal is not a class list. */ }
    }
    if (!Array.isArray(docs) || !docs.length) {
      try { docs = await fs.doc("get", "JournalEntry", { pack: p.id, query: {} }); }
      catch { continue; }
    }
    for (const j of docs) for (const pg of j.pages || []) {
      if (pg.type !== "spells" || !pg.system?.identifier) continue;
      const key = `${pg.system.type || "class"}:${pg.system.identifier}`;
      const set = lists.get(key) || new Set();
      for (const u of pg.system.spells || []) set.add(u);
      lists.set(key, set);
    }
    if (p.id === "dnd5e.content24" && complete()) break;
  }
  // An absent/partial corpus must not poison later retry attempts on the same
  // authenticated Foundry session. Positive data remains scoped per session.
  if (complete()) spellListCache.set(fs, lists);
  return lists;
}

// ---------- description lisible des options ----------
function traitLabel(k, labels) {
  if (labels instanceof Map && labels.has(k)) return `${labels.get(k)} (${k})`;
  const [t, a, b] = k.split(":");
  if (t === "skills") return `${message(SKILLS_EN[a], SKILLS[a]?.[1]) || a} (${k})`;
  if (t === "saves") return `${message(`Saving throw ${ABIL_EN[a] || a}`, `Sauvegarde ${ABIL[a] || a}`)} (${k})`;
  if (t === "armor") return `${ARMOR[a] || a} (${k})`;
  return k;
}
function expandPool(pool) {
  const out = [];
  for (const p of pool || []) {
    if (p === "skills:*") out.push(...Object.keys(SKILLS).map(k => `skills:${k}`));
    else if (/^languages:(standard|exotic)?:?\*$/.test(p) || p === "languages:*") out.push(...LANGS.map(l => `languages:standard:${l}`));
    else if (p === "saves:*") out.push(...Object.keys(ABIL).map(k => `saves:${k}`));
    else out.push(p);
  }
  return out;
}
// ---------- équipement de départ (system.startingEquipment) ----------
// Equipment/feat indexes are specific to a connected Foundry world. A shared
// process cache could reuse another world's mastery, tool or feat options.
const idxCache = new WeakMap(); // Foundry session -> Map(pack|fields, index)
async function packIdx(fs, pack, fields) {
  const k = pack + "|" + fields.join(",");
  let sessionCache = idxCache.get(fs);
  if (!sessionCache) { sessionCache = new Map(); idxCache.set(fs, sessionCache); }
  if (!sessionCache.has(k)) {
    let rows = [];
    try { rows = await fs.doc("get", "Item", { pack, query: {}, index: true, indexFields: ["_id", "name", ...fields] }); }
    catch { return []; /* A transient error must not poison future attempts. */ }
    if (Array.isArray(rows) && rows.length) sessionCache.set(k, rows);
  }
  return sessionCache.get(k) || [];
}

// Foundry's Trait choices resolve "weapon:*" and "tool:game:*" from the
// installed base equipment, not as literal values the player can select.
// Only ordinary 2024 base items are eligible; custom/magic variants must not
// silently become new weapon mastery or gaming-set proficiency choices.
async function equipmentTraitChoices(fs) {
  if (fs._equipmentTraitChoices) return fs._equipmentTraitChoices;
  const packs = ((fs._packs2 ??= ((await fs.worldData()).packs || [])))
    .filter(p => p.type === "Item" && p.id === "dnd5e.equipment24" && isDnd5ePack(p));
  const found = new Map();
  for (const pk of packs) {
    const rows = await packIdx(fs, pk.id, ["type", "system.type.value", "system.type.baseItem",
      "system.mastery", "system.ability", "system.source.rules", "system.rarity"]);
    for (const e of rows) {
      const type = e.system?.type?.value;
      const base = e.system?.type?.baseItem;
      // A base item's public identifier need not equal its proficiency key:
      // Playing Cards is "playing-cards" / "card", Dragonchess is
      // "dragonchess" / "chess" in the official 2024 equipment compendium.
      if (!base || (e.system?.rarity && e.system.rarity !== "common")) continue;
      if (e.system?.source?.rules && e.system.source.rules !== "2024") continue;
      let key;
      if (e.type === "weapon" && e.system?.mastery && /^(simple|martial)[MR]$/.test(type || ""))
        key = `weapon:${type.startsWith("simple") ? "sim" : "mar"}:${base}`;
      else if (e.type === "tool" && ["game", "art", "music"].includes(type)) key = `tool:${type}:${base}`;
      if (key && !found.has(key)) found.set(key, { key, label: e.name, ability: e.system?.ability });
    }
  }
  fs._equipmentTraitChoices = [...found.values()].sort((a, b) => a.key.localeCompare(b.key));
  return fs._equipmentTraitChoices;
}

async function concreteTraitPool(fs, pool, mode, weaponProfs) {
  const keys = new Set(expandPool(pool).filter(k => !k.includes("*")));
  const labels = new Map(), toolAbilities = {};
  // dnd5e 2024 classes use category-scoped mastery pools (weapon:sim:* and
  // weapon:mar:*), whereas older entries use weapon:* for both categories.
  const weaponWildcards = pool.filter(p => p === "weapon:*" || /^weapon:(?:sim|mar):\*$/.test(p));
  const toolWildcards = pool.filter(p => /^tool:(?:game|art|music):\*$/.test(p));
  if (weaponWildcards.length || toolWildcards.length) {
    for (const e of await equipmentTraitChoices(fs)) {
      if (!pool.some(p => p === "weapon:*" ? e.key.startsWith("weapon:") :
        /^weapon:(?:sim|mar):\*$/.test(p) ? e.key.startsWith(p.slice(0, -1)) :
        toolWildcards.includes(p) && e.key.startsWith(p.slice(0, -1)))) continue;
      // Foundry only offers mastery for weapons the actor can use proficiently.
      if (mode === "mastery" && e.key.startsWith("weapon:")) {
        const [, group, name] = e.key.split(":");
        if (!weaponProfs.has(group) && !weaponProfs.has(name)) continue;
      }
      keys.add(e.key);
      labels.set(e.key, e.label);
      if (e.key.startsWith("tool:") && e.ability) toolAbilities[e.key.split(":").at(-1)] = e.ability;
    }
  }
  return { keys: [...keys], labels, toolAbilities };
}
const FOCUS_NAMES = { holy: /holy symbol|symbole sacr|amulet|emblem|reliquar/i, arcane: /arcane focus|focaliseur arcan|crystal|orb|rod|staff|wand/i, druidic: /druidic focus|focaliseur druid|sprig|totem|yew|wooden staff/i };
async function categoryOptions(fs, entry) {
  const packs = ((fs._packs2 ??= ((await fs.worldData()).packs || []))).filter(p => p.type === "Item" && isDnd5ePack(p));
  const out = [];
  for (const pk of packs) {
    const idx = await packIdx(fs, pk.id, ["type", "system.type.value", "system.type.baseItem", "system.rarity", "system.properties"]);
    for (const e of idx) {
      if (e.system?.rarity && e.system.rarity !== "common" && e.system.rarity !== "") continue;
      const t = e.system?.type?.value;
      let ok = false;
      if (entry.type === "weapon" && e.type === "weapon") ok = entry.key === "sim" ? /^simple/.test(t) : entry.key === "mar" ? /^martial/.test(t) : (t === entry.key || e.system?.type?.baseItem === entry.key);
      else if (entry.type === "armor" && e.type === "equipment") ok = ({ lgt: "light", med: "medium", hvy: "heavy", shl: "shield" }[entry.key] || entry.key) === t;
      else if (entry.type === "tool" && e.type === "tool") ok = t === entry.key || e.system?.type?.baseItem === entry.key;
      else if (entry.type === "focus") ok = FOCUS_NAMES[entry.key]?.test(e.name) && ["loot", "equipment", "weapon"].includes(e.type) && !/[+]\\d/.test(e.name);
      if (ok) out.push(`${e.name} — Compendium.${pk.id}.Item.${e._id}`);
    }
  }
  return [...new Set(out)];
}
async function describeEntry(fs, e, kids) {
  if (e.type === "linked") { try { const d = await fetchUuid(fs, e.key); return `${e.count > 1 ? e.count + "× " : ""}${d.name}`; } catch { return e.key; } }
  if (e.type === "currency") return `${e.count} ${e.key}`;
  if (["AND", "OR"].includes(e.type)) { const parts = []; for (const k of kids(e._id)) parts.push(await describeEntry(fs, k, kids)); return parts.join(e.type === "AND" ? " + " : message(" OR ", " OU ")); }
  return `${e.count > 1 ? e.count + "× " : ""}${e.type}:${e.key} ${message("(choose one)", "(au choix)")}`;
}
export async function planStartingEquipment(fs, item, choices) {
  const entries = item.system?.startingEquipment || [];
  const pending = [], warnings = [], items = [], currency = {};
  if (!entries.length) return { pending, warnings, step: null };
  const kids = g => entries.filter(e => (e.group || "") === g).sort((a, b) => (a.sort || 0) - (b.sort || 0));
  async function walk(e) {
    const key = `equip:${e._id}`;
    if (e.type === "AND") { for (const k of kids(e._id)) await walk(k); return; }
    if (e.type === "OR") {
      const opts = kids(e._id);
      const val = choices[key];
      const pick = opts.find(o => o._id === val);
      if (!pick) {
        const options = [];
        for (const o of opts) options.push(`${await describeEntry(fs, o, kids)} — ${o._id}`);
        pending.push({ id: key, objet: item.name, niveau: 1, type: "StartingEquipment", titre: message("Starting equipment (choice)", "Équipement de départ (choix)"), nombre: 1, options, aide: message("Value = option identifier", "Valeur = l'identifiant de l'option") });
        return;
      }
      await walk(pick); return;
    }
    if (e.type === "linked") { items.push({ uuid: e.key, count: e.count || 1 }); return; }
    if (e.type === "currency") { currency[e.key] = (currency[e.key] || 0) + Number(e.count || 0); return; }
    // catégorie (arme, armure, outil, focaliseur) : choix d'un objet
    const val = choices[key];
    if (!val) {
      pending.push({ id: key, objet: item.name, niveau: 1, type: "StartingEquipment", titre: message(`Starting equipment: ${e.type} "${e.key}"`, `Équipement de départ : ${e.type} « ${e.key} »`), nombre: 1, options: (await categoryOptions(fs, e)).slice(0, 80), aide: message("Value = item UUID", "Valeur = l'UUID de l'objet") });
      return;
    }
    items.push({ uuid: val, count: e.count || 1 });
  }
  for (const root of kids("")) await walk(root);
  return { pending, warnings, step: { kind: "equipment", item, items, currency } };
}

// ---------- planification ----------
/**
 * Construit le plan d'avancement d'un objet (et récursivement des objets accordés).
 * @returns {steps, pending} — pending = choix manquants à demander.
 */
export async function plan(fs, actor, item, { fromLevel, toLevel, choices = {}, isFirstClass, depth = 0,
  skipStartingEquipment = false, traitContext = null, preferMaintained2024 = false, strictRequiredGrants = preferMaintained2024, choiceLineage = [] }) {
  const steps = [], pending = [], warnings = [];
  const selected2024Feats = new Set();
  const isClass = item.type === "class", isSub = item.type === "subclass";
  const weaponProfs = new Set(traitContext?.weaponProfs || actor.system?.traits?.weaponProf?.value || []);
  // The class grants proficiencies at level 1; recursively granted mastery
  // feats are planned before those grants have been applied to the preview actor.
  if (isClass) for (const a of advList(item)) {
    if (a.type !== "Trait" || a.configuration?.mode === "mastery" || Number(a.level || 0) > toLevel) continue;
    if (a.classRestriction === "primary" && !isFirstClass) continue;
    if (a.classRestriction === "secondary" && isFirstClass) continue;
    for (const k of a.configuration?.grants || []) if (k.startsWith("weapon:")) weaponProfs.add(k.split(":").at(-1));
  }
  const nestedTraits = { weaponProfs };
  const lvlOk = adv => { const l = Number(adv.level ?? 0); return l >= fromLevel && l <= toLevel; };
  const key = (adv, l) => adv._id + (l > 0 ? `@${l}` : "");
  const choice = (adv, l) => choices[key(adv, l)] ?? choices[adv._id];
  const ownerContext={owner_type:item.type,owner_identifier:item.system?.identifier||null,
    owner_source:item.__pack&&item._id?"Compendium."+item.__pack+".Item."+item._id:null};
  const descendantLineage=(adv,l)=>[...choiceLineage,{...ownerContext,advancement_id:adv._id,level:l,grant_type:adv.type}];

  /** Un choix ItemChoice au niveau l (count objets). */
  async function itemChoiceStep(adv, l, count) {
    const c = adv.configuration || {};
    const out = { steps: [], pending: [], warnings: [] };
    const val = choice(adv, l);
    const mysticArcanum = c.type === "spell" && item.type === "class" &&
      item.system?.source?.rules === "2024" && item.system?.identifier === "warlock" &&
      /(?:mystic\s+arcanum|arcanum\s+mystique)/i.test(String(adv.title || adv.name || ""));
    const arcanumLevel = mysticArcanum ? ({ 11: 6, 13: 7, 15: 8, 17: 9 })[l] : null;
    if (mysticArcanum && (!arcanumLevel || (c.restriction?.level != null &&
        c.restriction.level !== "" && Number(c.restriction.level) !== arcanumLevel)))
      throw new Error("2024 Warlock Mystic Arcanum has an inconsistent spell level.");
    const strictLists = c.type === "spell" && item.system?.source?.rules === "2024" &&
      (c.restriction?.list?.length ? c.restriction.list : arcanumLevel ? ["class:warlock"] : null);
    const strictPool = strictLists ? await eligible2024AdvancementSpells(fs,
      strictLists, arcanumLevel ?? Number(c.restriction.level)) : null;
    // dnd5e's Warlock 2024/Style choices can include legacy 2014 UUIDs in
    // their suggested pool. Resolve all candidate feats from exact 2024
    // system compendium entries before any grant.
    const strictFeat = c.type === "feat" && item.system?.source?.rules === "2024" &&
      ["eldritchInvocation", "fightingStyle"].includes(c.restriction?.subtype);
    const allowedFeats = new Map();
    if (strictFeat) {
      const installed = (await fs.worldData()).packs || [];
      // These subtypes exist in the 2024 class-feature and feat packs. Avoid
      // indexing huge unrelated monster/equipment/legacy Item compendiums.
      for (const id of ["dnd5e.classes24", "dnd5e.feats24"]) {
        const pk = installed.find(p => p.id === id && p.type === "Item" && isDnd5ePack(p));
        if (!pk) continue;
        for (const entry of await packIdx(fs, pk.id, ["type", "system.type.value", "system.type.subtype",
          "system.source.rules", "system.prerequisites.level", "system.prerequisites.repeatable"])) {
          if (entry.type !== "feat" || entry.system?.source?.rules !== "2024" ||
              entry.system?.type?.subtype !== c.restriction.subtype ||
              (c.restriction.type && entry.system?.type?.value !== c.restriction.type) ||
              Number(entry.system?.prerequisites?.level || 0) > l) continue;
          allowedFeats.set(`Compendium.${pk.id}.Item.${entry._id}`, entry);
        }
      }
      // Same subtype from 2024 books imported into world compendiums (the book,
      // not the carrying compendium, is the reference).
      for (const pk of installed.filter(p => p.type === "Item" && String(p.id || "").startsWith("world."))) {
        for (const entry of await packIdx(fs, pk.id, ["type", "system.type.value", "system.type.subtype",
          "system.source.rules", "system.source.book", "flags.plutonium.source",
          "system.prerequisites.level", "system.prerequisites.repeatable"])) {
          if (entry.type !== "feat" || !book2024(entry).ok ||
              entry.system?.type?.subtype !== c.restriction.subtype ||
              (c.restriction.type && entry.system?.type?.value !== c.restriction.type) ||
              Number(entry.system?.prerequisites?.level || 0) > l) continue;
          allowedFeats.set(`Compendium.${pk.id}.Item.${entry._id}`, entry);
        }
      }
      if (!allowedFeats.size)
        throw new Error(`2024 ${item.name}: no exact 2024 ${c.restriction.subtype} feat source is available.`);
    }
    if (!Array.isArray(val) || val.length < count) {
      let options = (c.pool || []).map(p => (typeof p === "string" ? p : p.uuid));
      if (strictPool) options = strictPool.options;
      else if (strictFeat) options = [...allowedFeats.keys()].filter(u =>
        !selected2024Feats.has(u));
      else if (!options.length && c.type === "spell" && c.restriction?.list?.length) {
        const lists = await spellLists(fs);
        const set = new Set();
        for (const ln of c.restriction.list) for (const u of lists.get(ln) || []) set.add(u);
        options = [...set];
        if (c.restriction.level !== "" && c.restriction.level != null && options.length) {
          const lv = Number(c.restriction.level);
          const keep = [];
          for (const u of options) { const p = parseUuid(u); if (p) keep.push({ u, p }); }
          const byPack = {};
          keep.forEach(k => (byPack[k.p.pack] ??= []).push(k));
          options = [];
          for (const [pk, arr] of Object.entries(byPack)) {
            const idx = await fs.doc("get", "Item", { pack: pk, query: {}, index: true, indexFields: ["_id", "name", "system.level"] });
            const ok = new Set(idx.filter(x => x.system?.level === lv).map(x => x._id));
            options.push(...arr.filter(k => ok.has(k.p.id)).map(k => k.u));
          }
        }
      }
      // catégorie de dons (ex. manifestations occultes : type « class », sous-type « eldritchInvocation ») :
      // tous les dons de cette catégorie des compendiums dnd5e, dont le niveau prérequis est atteint.
      // Aussi quand la liste n'est pas vide mais que l'avancement accepte les dépôts (allowDrops) : ex. Style de
      // combat du paladin 2024 = « Combattant béni » OU n'importe quel don de style de combat.
      if (!strictFeat && (!options.length || c.allowDrops) && c.type === "feat" && c.restriction?.subtype) {
        const packs = ((fs._packs2 ??= ((await fs.worldData()).packs || []))).filter(p => p.type === "Item" && isDnd5ePack(p));
        const taken = new Set((actor.items || []).map(i => i.system?.identifier).filter(Boolean));
        for (const pk of packs) {
          const idx = await packIdx(fs, pk.id, ["type", "system.type.value", "system.type.subtype", "system.prerequisites.level", "system.prerequisites.repeatable", "system.identifier"]);
          for (const e of idx) {
            if (e.type !== "feat" || e.system?.type?.subtype !== c.restriction.subtype) continue;
            if (c.restriction.type && e.system?.type?.value !== c.restriction.type) continue;
            if (Number(e.system?.prerequisites?.level || 0) > l) continue;
            if (taken.has(e.system?.identifier) && !e.system?.prerequisites?.repeatable) continue;
            const u = `Compendium.${pk.id}.Item.${e._id}`;
            if (!options.includes(u)) options.push(u);
          }
        }
      }
      const labels = [];
      for (const u of options.slice(0, 150)) { try { const d = await fetchUuid(fs, u); labels.push(`${d.name} — ${u}`); } catch { /* compendium absent */ } }
      if (!labels.length && options.length) labels.push(message("(options from compendiums that are not installed — provide the UUID of your choice)", "(options dans des compendiums non installés — fournis l'UUID de ton choix)"));
      out.pending.push({ id: key(adv, l), objet: item.name, niveau: l, type: "ItemChoice", titre: adv.title || adv.name || message("Choice", "Choix"),
        aide: strip(adv.hint) || (c.restriction?.list?.length ? message(`Lists: ${c.restriction.list.join(", ")}, level ${c.restriction.level}`, `Listes : ${c.restriction.list.join(", ")}, niveau ${c.restriction.level}`) : ""),
        nombre: count, options: labels });
      return out;
    }
    if (strictPool) {
      if (val.length !== count || new Set(val).size !== count)
        throw new Error(`2024 ${item.name}: exactly ${count} distinct class spell choices are required.`);
      for (const u of val) {
        if (!strictPool.options.includes(u))
          throw new Error(`2024 ${item.name}: ${u} is outside the exact class spell list or level.`);
        const doc = await fetchUuid(fs, u);
        if (![...strictPool.eligibility].some(([cls, sources]) => sources.allowed.has(u) &&
            verifyExactSpellSource(u, doc, sources, cls)))
          throw new Error(`2024 ${item.name}: ${u} has no verified exact spell source.`);
      }
    }
    if (strictFeat) {
      if (val.length !== count || new Set(val).size !== count)
        throw new Error(`2024 ${item.name}: exactly ${count} distinct feat choices are required.`);
      for (const u of val) {
        const source = allowedFeats.get(u);
        if (!source || (selected2024Feats.has(u) && !source.system?.prerequisites?.repeatable))
          throw new Error(`2024 ${item.name}: ${u} is not a distinct, eligible 2024 ${c.restriction.subtype} feat.`);
        const d = await fetchUuid(fs, u);
        if (d.__pack !== u.split(".").slice(1, 3).join(".") || d.type !== "feat" ||
            d.system?.source?.rules !== "2024" || d.system?.type?.subtype !== c.restriction.subtype ||
            (c.restriction.type && d.system?.type?.value !== c.restriction.type))
          throw new Error(`2024 ${item.name}: ${u} has no verified exact feat source.`);
        selected2024Feats.add(u);
      }
    }
    const docs = [], subSteps = [];
    for (const u of val.slice(0, count)) {
      let d;
      try { d = await fetchUuid(fs, u); } catch (e) { out.warnings.push(e.message); continue; }
      docs.push({ uuid: u, doc: d });
      if (depth < 3 && advList(d).length) {
        const sub = await plan(fs, actor, d, { fromLevel: 0, toLevel: Math.max(toLevel, 0), choices, isFirstClass, depth: depth + 1, traitContext: nestedTraits, strictRequiredGrants, preferMaintained2024, choiceLineage:descendantLineage(adv,l) });
        subSteps.push(...sub.steps); out.pending.push(...sub.pending); out.warnings.push(...sub.warnings);
      }
    }
    const abilityNote = spellAbilityDefaultWarning(item, adv, `${key(adv, l)}:ability`, c.spell, choices, docs);
    if (abilityNote) out.warnings.push(abilityNote);
    out.steps.push({ kind: "grant", item, adv, level: l, docs, spell: c.spell, choiceStore: true, spellAbility: choices[`${key(adv, l)}:ability`] }, ...subSteps);
    return out;
  }

  // PHB 2024 (p. 38) : une espèce d'un ancien livre ne donne pas ses augmentations de caractéristique ;
  // seules celles de l'historique s'appliquent (monde en règles « modernes »).
  let legacySpecies = false;
  if (item.type === "race" && String(item.system?.source?.rules || "") !== "2024") {
    fs._rulesVersion ??= await fs.doc("get", "Setting", { query: { key: "dnd5e.rulesVersion" } }).then(r => { try { return JSON.parse(r?.[0]?.value ?? '"modern"'); } catch { return r?.[0]?.value || "modern"; } }).catch(() => "modern");
    legacySpecies = fs._rulesVersion !== "legacy";
  }
  for (const adv of advList(item)) {
    // ItemChoice à plusieurs niveaux (ex. manifestations occultes : 1 au niv. 1, +2 au niv. 2, +2 au niv. 5…) :
    // un choix par niveau de configuration.choices compris dans [fromLevel, toLevel]
    if (adv.type === "ItemChoice" && adv.level == null) {
      const lv = Object.entries(adv.configuration?.choices || {}).map(([k, v]) => [Number(k), Number(v?.count ?? v) || 0]).filter(([, n]) => n > 0);
      if (lv.length && lv.some(([k]) => k > 0)) {
        for (const [L, n] of lv) {
          if (L < fromLevel || L > toLevel) continue;
          const r = await itemChoiceStep(adv, L, n);
          steps.push(...r.steps); pending.push(...r.pending); warnings.push(...r.warnings);
        }
        continue;
      }
    }
    if (legacySpecies && adv.type === "AbilityScoreImprovement") {
      warnings.push(message(`${item.name}: species from an older book — ability score improvements ignored (PHB 2024, p. 38)`, `${item.name} : espèce d'un ancien livre — augmentations de caractéristique ignorées (PHB 2024, p. 38)`));
      continue;
    }
    if (adv.type === "HitPoints" && isClass) {
      for (let l = Math.max(1, fromLevel); l <= toLevel; l++) steps.push({ kind: "hp", item, adv, level: l });
      continue;
    }
    if (!lvlOk(adv)) continue;
    const l = Number(adv.level ?? 0);
    if (adv.classRestriction === "primary" && isClass && !isFirstClass) continue;
    if (adv.classRestriction === "secondary" && isClass && isFirstClass) continue;
    const c = adv.configuration || {};
    switch (adv.type) {
      case "ItemGrant": {
        const docs = [], subSteps = [];
        for (const it of c.items || []) {
          const uuid = typeof it === "string" ? it : it.uuid;
          const skip = it.optional && Array.isArray(choice(adv, l)) && !choice(adv, l).includes(uuid);
          if (skip) continue;
          let d;
          try { d = await fetchUuid(fs, uuid); } catch (e) {
            if(strictRequiredGrants&&!it.optional)pending.push({id:key(adv,l),objet:item.name,niveau:l,type:"MissingRequiredGrant",source:uuid,
              titre:message("Mandatory source missing","Source obligatoire manquante"),
              aide:message("Install or repair the exact source before applying this advancement.","Installer ou réparer la source exacte avant d’appliquer cet avancement.")});
            warnings.push(message(`${item.name} lvl. ${l} — skipped: ${e.message}`,`${item.name} niv. ${l} — ignoré : ${e.message}`)); continue;
          }
          docs.push({ uuid, doc: d });
          if (depth < 3 && advList(d).length) {
            const sub = await plan(fs, actor, d, { fromLevel: 0, toLevel: Math.max(toLevel, 0), choices, isFirstClass, depth: depth + 1, traitContext: nestedTraits, strictRequiredGrants, preferMaintained2024, choiceLineage:descendantLineage(adv,l) });
            subSteps.push(...sub.steps); pending.push(...sub.pending); warnings.push(...sub.warnings);
          }
        }
        steps.push({ kind: "grant", item, adv, level: l, docs, spell: c.spell }, ...subSteps);
        break;
      }
      case "Trait": {
        const chosen = [...(c.grants || [])];
        let missing = false;
        const raw = choice(adv, l);
        const submitted = Array.isArray(raw) ? raw : [];
        const availableKeys = new Set(), labels = new Map(), toolAbilities = {};
        const expectedPicks = (c.choices || []).reduce((n, ch) => n + ((ch.pool || []).length ? ch.count : 0), 0);
        const concreteWildcards = (c.choices || []).some(ch => (ch.pool || []).some(k =>
          k === "weapon:*" || /^weapon:(?:sim|mar):\*$/.test(k) || k === "tool:game:*"));
        for (const [i, ch] of (c.choices || []).entries()) {
          if (!(ch.pool || []).length) continue; // choix sans liste (défaut de données) : ignoré, comme dans Foundry
          const pool = await concreteTraitPool(fs, ch.pool, c.mode, weaponProfs);
          pool.keys.forEach(k => availableKeys.add(k));
          for (const [k, v] of pool.labels) labels.set(k, v);
          Object.assign(toolAbilities, pool.toolAbilities);
          const picks = submitted.filter(v => pool.keys.includes(v) && !chosen.includes(v));
          if (picks.length < ch.count) {
            missing = true;
            pending.push({ id: key(adv, l), objet: item.name, niveau: l, type: "Trait", titre: adv.title || adv.name || message("Proficiencies", "Maîtrises"),
              aide: strip(adv.hint), nombre: ch.count, options: pool.keys.filter(o => !(c.grants || []).includes(o)).map(o => traitLabel(o, labels)) });
          } else chosen.push(...picks.slice(0, ch.count));
        }
        // Invalid and duplicate values must not be silently ignored if a few
        // valid picks also happen to satisfy the required number of choices.
        // Foundry persists auto-granted traits in value.chosen as well as
        // selected ones; replay may legitimately submit both sets together.
        const invalid = submitted.filter(k => !availableKeys.has(k) && !(c.grants || []).includes(k));
        if (submitted.length !== new Set(submitted).size || invalid.length ||
          (concreteWildcards && submitted.filter(k => !(c.grants || []).includes(k)).length > expectedPicks)) {
          missing = true;
          pending.push({ id: key(adv, l), objet: item.name, niveau: l, type: "Trait",
            titre: adv.title || adv.name || message("Proficiencies", "Maîtrises"),
            aide: message(`Invalid, repeated or excessive choices: ${invalid.join(", ") || "check the number of selections"}`,
              `Choix invalides, répétés ou trop nombreux : ${invalid.join(", ") || "vérifier le nombre de sélections"}`),
            options: [...availableKeys].map(k => traitLabel(k, labels)) });
        }
        if (!missing) steps.push({ kind: "trait", item, adv, level: l, chosen, mode: c.mode, toolAbilities });
        break;
      }
      case "AbilityScoreImprovement": {
        const val = choice(adv, l);
        const fixed = Object.entries(c.fixed || {}).filter(([, v]) => v).length;
        if (!val && !fixed) {
          pending.push({ id: key(adv, l), objet: item.name, niveau: l, type: "AbilityScoreImprovement", titre: adv.title || message("Ability score improvement", "Amélioration de caractéristique"),
            aide: strip(adv.hint) || message(`Allocate ${c.points ?? 2} points (max +${c.cap ?? 2} per ability), or { "feat": "<feat UUID>" }`, `Répartir ${c.points ?? 2} points (max +${c.cap ?? 2} par carac), ou { "feat": "<uuid du don>" }`),
            points: c.points ?? 2, max_par_carac: c.cap ?? 2, verrouillees: c.locked || [] });
          break;
        }
        let featDoc = null, featSub = null;
        if (val?.feat) {
          featDoc = await fetchUuid(fs, val.feat);
          if (depth < 3 && advList(featDoc).length) featSub = await plan(fs, actor, featDoc, { fromLevel: 0, toLevel: Math.max(toLevel, 0), choices, isFirstClass, depth: depth + 1, traitContext: nestedTraits, strictRequiredGrants, preferMaintained2024, choiceLineage:descendantLineage(adv,l) });
        } else if (val) {
          const pts = Object.values(val).reduce((a, b) => a + Number(b || 0), 0);
          if (pts > (c.points ?? 2) || Object.entries(val).some(([k, v]) => v > (c.cap ?? 2) || (c.locked || []).includes(k)))
            throw new Error(message(
              `Invalid allocation for "${adv.title || "ASI"}": ${JSON.stringify(val)} (points ${c.points ?? 2}, max +${c.cap ?? 2}, locked ${(c.locked || []).join(",") || "none"})`,
              `Répartition invalide pour « ${adv.title || "ASI"} » : ${JSON.stringify(val)} (points ${c.points ?? 2}, max +${c.cap ?? 2}, verrouillées ${(c.locked || []).join(",") || "aucune"})`));
        }
        steps.push({ kind: "asi", item, adv, level: l, assignments: val?.feat ? {} : { ...(c.fixed || {}), ...(val || {}) }, featDoc, featUuid: val?.feat });
        if (featSub) { steps.push(...featSub.steps); pending.push(...featSub.pending); warnings.push(...featSub.warnings); }
        break;
      }
      case "ItemChoice": {
        const count = Object.entries(c.choices || {}).filter(([lv]) => Number(lv) === l || (Number(lv) === 0 && l === 0)).reduce((a, [, v]) => a + Number(v.count ?? v), 0) || 1;
        const r = await itemChoiceStep(adv, l, count);
        steps.push(...r.steps); pending.push(...r.pending); warnings.push(...r.warnings);
        break;
      }
      case "ItemChoice__legacy": {
        const val = choice(adv, l);
        const count = 1;
        if (!Array.isArray(val) || val.length < count) {
          let options = (c.pool || []).map(p => (typeof p === "string" ? p : p.uuid));
          if (!options.length && c.type === "spell" && c.restriction?.list?.length) {
            const lists = await spellLists(fs);
            const set = new Set();
            for (const ln of c.restriction.list) for (const u of lists.get(ln) || []) set.add(u);
            options = [...set];
            // filtre par niveau de sort
            if (c.restriction.level !== "" && c.restriction.level != null && options.length) {
              const lv = Number(c.restriction.level);
              const keep = [];
              for (const u of options) { const p = parseUuid(u); if (!p) continue; keep.push({ u, p }); }
              const byPack = {};
              keep.forEach(k => (byPack[k.p.pack] ??= []).push(k));
              options = [];
              for (const [pk, arr] of Object.entries(byPack)) {
                const idx = await fs.doc("get", "Item", { pack: pk, query: {}, index: true, indexFields: ["_id", "name", "system.level"] });
                const ok = new Set(idx.filter(x => x.system?.level === lv).map(x => x._id));
                options.push(...arr.filter(k => ok.has(k.p.id)).map(k => k.u));
              }
            }
          }
          const labels = [];
          for (const u of options.slice(0, 150)) { try { const d = await fetchUuid(fs, u); labels.push(`${d.name} — ${u}`); } catch { /* compendium absent */ } }
          if (!labels.length && options.length) labels.push(message("(options from compendiums that are not installed — provide the UUID of your choice)", "(options dans des compendiums non installés — fournis l'UUID de ton choix)"));
          pending.push({ id: key(adv, l), objet: item.name, niveau: l, type: "ItemChoice", titre: adv.title || message("Choice", "Choix"),
            aide: strip(adv.hint) || (c.restriction?.list ? message(`Lists: ${c.restriction.list.join(", ")}, level ${c.restriction.level}`, `Listes : ${c.restriction.list.join(", ")}, niveau ${c.restriction.level}`) : ""),
            nombre: count, options: labels });
          break;
        }
        const docs = [], subSteps = [];
        for (const u of val.slice(0, count)) {
          let d;
          try { d = await fetchUuid(fs, u); } catch (e) { warnings.push(e.message); continue; }
          docs.push({ uuid: u, doc: d });
          if (depth < 3 && advList(d).length) {
            const sub = await plan(fs, actor, d, { fromLevel: 0, toLevel: Math.max(toLevel, 0), choices, isFirstClass, depth: depth + 1, traitContext: nestedTraits, strictRequiredGrants, preferMaintained2024, choiceLineage:descendantLineage(adv,l) });
            subSteps.push(...sub.steps); pending.push(...sub.pending); warnings.push(...sub.warnings);
          }
        }
        const abilityNote = spellAbilityDefaultWarning(item, adv, `${key(adv, l)}:ability`, c.spell, choices, docs);
        if (abilityNote) warnings.push(abilityNote);
        steps.push({ kind: "grant", item, adv, level: l, docs, spell: c.spell, choiceStore: true, spellAbility: choices[`${key(adv, l)}:ability`] }, ...subSteps);
        break;
      }
      case "Subclass": {
        const val = choice(adv, l);
        if (!val) {
          const catalog=item.system?.source?.rules==="2024"?
            await discoverRootSources2024(fs,{type:"subclass",parent:rootIdentifier(item)}):null;
          const options=catalog?.rows.map(row=>`${row.name} — Compendium.${row.__pack}.Item.${row._id}`);
          pending.push({ id: key(adv, l), objet: item.name, niveau: l, type: "Subclass", titre: message("Subclass", "Sous-classe"),
            aide: message("Choose an exact subclass UUID; imported 2024 book sources and maintained corrections are eligible with verified provenance.", "Choisir l’UUID exact de sous-classe ; les imports de livres 2024 et correctifs maintenus sont admissibles si leur provenance est vérifiée."),
            ...(options?{options, sources_2024:catalog.rows.map(row=>({uuid:`Compendium.${row.__pack}.Item.${row._id}`,nom:row.name,identifiant:rootIdentifier(row),provenance:row.__evidence.kind,livre:row.__evidence.book,...(row.__evidence.replaces?{remplace:row.__evidence.replaces}:{})})),diagnostics:catalog.failures}:{}) });
          break;
        }
        const selected = item.system?.source?.rules === "2024"
          ? await resolveSubclassChoice2024(fs, val, {parent:rootIdentifier(item),preferMaintained:preferMaintained2024})
          : { doc: await fetchUuid(fs, val), uuid: val };
        const sub = selected.doc;
        if (selected.replaces) warnings.push(`Maintained 2024 subclass: ${selected.replaces} -> ${selected.uuid}`);
        steps.push({ kind: "subclass", item, adv, level: l, doc: sub, uuid: selected.uuid });
        const p = await plan(fs, actor, sub, { fromLevel: 0, toLevel, choices, isFirstClass, depth: depth + 1, traitContext: nestedTraits, strictRequiredGrants, preferMaintained2024, choiceLineage:descendantLineage(adv,l) });
        steps.push(...p.steps.map(s => ({ ...s, ofSubclass: true }))); pending.push(...p.pending); warnings.push(...p.warnings);
        break;
      }
      case "Size": {
        const val = choice(adv, l) || (c.sizes?.length === 1 ? c.sizes[0] : null);
        if (!val) pending.push({ id: key(adv, l), objet: item.name, niveau: l, type: "Size", titre: message("Size", "Taille"), options: c.sizes });
        else steps.push({ kind: "size", item, adv, level: l, size: val });
        break;
      }
      default: break; // ScaleValue & co : calculés par Foundry, rien à appliquer
    }
  }
  // équipement de départ : historique à l'import, classe au niveau 1 de la 1re classe
  if (!skipStartingEquipment && depth === 0 && ((item.type === "background" && fromLevel <= 0) || (isClass && isFirstClass && fromLevel <= 1 && toLevel >= 1))) {
    const se = await planStartingEquipment(fs, item, choices);
    pending.push(...se.pending); warnings.push(...se.warnings);
    if (se.step && !se.pending.length) steps.push(se.step);
  }
  for (const p of pending) {
    if (p.choice_context) continue;
    const adv=advList(item).find(a=>a._id===p.id?.split("@")[0]);
    p.choice_context={...ownerContext,ancestors:choiceLineage,
      ...(adv?{advancement_id:adv._id,title:adv.title||"",restriction:adv.configuration?.restriction||null,
        mode:adv.configuration?.mode||null,trait_choices:adv.configuration?.choices||[],trait_grants:adv.configuration?.grants||[]}: {})};
  }
  return { steps, pending, warnings };
}
/** A spell grant offering several casting abilities is a player choice: say when the first one is used by default. */
function spellAbilityDefaultWarning(item, adv, k, spellCfg, choices, docs) {
  const options = (Array.isArray(spellCfg?.ability) ? spellCfg.ability : []).filter(Boolean);
  if (options.length < 2 || choices[k] || !docs.some(d => d.doc?.type === "spell")) return null;
  return message(`${item.name} — ${adv.title || adv.type}: spellcasting ability defaults to ${options[0]}; pass "${k}" (${options.join("/")}) to choose.`,
    `${item.name} — ${adv.title || adv.type} : caractéristique d'incantation par défaut ${options[0]} ; fournir "${k}" (${options.join("/")}) pour choisir.`);
}
const strip = h => String(h || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 300);

// ---------- application ----------
/** Class identifier owning spells granted directly by this class or subclass item, else null. */
export function grantingClassIdentifier(item) {
  const id = item?.type === "class" ? item.system?.identifier : item?.type === "subclass" ? item.system?.classIdentifier : null;
  return String(id || "").trim().toLowerCase() || null;
}

// dnd5e 5.x replaced system.preparation.mode with system.method/prepared. Raw
// compendium sources read over the socket can still carry the legacy shape;
// Foundry's own advancement creates spells from migrated documents, so do the
// same here instead of leaving an empty casting method on the actor.
const LEGACY_SPELL_MODES = { prepared: "spell", always: "spell", pact: "pact", atwill: "atwill", innate: "innate", ritual: "ritual" };
export function normalizeLegacySpellPreparation(d) {
  const sys = d.system ??= {};
  const legacy = sys.preparation;
  if (!String(sys.method || "").trim()) sys.method = LEGACY_SPELL_MODES[legacy?.mode] || "spell";
  if (legacy && typeof legacy === "object" && sys.prepared == null)
    sys.prepared = legacy.mode === "always" ? 2 : legacy.prepared ? 1 : 0;
  if (legacy !== undefined) delete sys.preparation;
  return d;
}

export async function apply(fs, actor, rootItemId, steps, { hpMode = "avg", isFirstClass }) {
  const A = `Actor.${actor._id}`;
  const actorUpd = {};
  const advValues = {}; // itemId -> { advId -> value }
  const log = [];
  // identifiant d'avancement corrigé comme à la création de l'objet (repair.mjs) : les deux restent alignés
  const setAdv = (itemId, advId0, patch) => { const advId = fixId(advId0); ((advValues[itemId] ??= {})[advId] ??= {}); Object.assign(advValues[itemId][advId], patch); };
  const created = new Map(); // uuid du doc source (subclass/feat) -> id créé
  const abil = structuredClone(actor.system.abilities || {});
  const tr = structuredClone(actor.system.traits || {});
  const skills = structuredClone(actor.system.skills || {});
  const tools = structuredClone(actor.system.tools || {});
  const addTo = (arr, v) => { if (!arr.includes(v)) arr.push(v); };

  // advancementRoot (comme dnd5e : createItemData) : objet racine (classe, espèce, historique) de la chaîne
  // d'avancements ; la fiche s'en sert pour ranger l'aptitude (ex. « Ordre divin : Thaumaturge » sous Clerc).
  const rootOf = new Map((actor.items || []).map(i => [i._id, i.flags?.dnd5e?.advancementRoot]));
  const known = new Map((actor.items || []).map(i => [i._id, i])); // owned + created during this run
  async function createItems(docs, originId, advId, spellCfg, abilityPick, originItem) {
    const origin = `${originId}.${fixId(advId)}`, root = rootOf.get(originId) ?? origin;
    // Spells granted directly by a class or subclass advancement belong to that
    // class (dnd5e derives the spellcasting ability and limits from the class
    // recorded in sourceItem, "class:<identifier>").
    // Feat/species/background grants keep no class: their advancementOrigin is
    // the attribution, never an invented class.
    // A class feature (feat of type "class", e.g. a smite or steed feature)
    // granting a spell belongs to the class at the root of its advancement chain.
    const rootItem = known.get(String(rootOf.get(originId) || "").split(".")[0]);
    const owningClass = grantingClassIdentifier(originItem) ??
      (originItem?.type === "feat" && originItem.system?.type?.value === "class" ? grantingClassIdentifier(rootItem) : null);
    const data = docs.map(({ uuid, doc }) => {
      const d = structuredClone(doc);
      delete d._id; delete d.folder; delete d.sort; delete d.ownership; delete d.__pack;
      const p = applyPatches(d);   // entrées de compendium à structure incomplète (cantrips d'arme…)
      Object.keys(d).forEach(k => delete d[k]); Object.assign(d, p.doc);
      sanitizeItemData(d);
      d._stats = { ...(d._stats || {}), compendiumSource: uuid };
      d.flags = { ...(d.flags || {}), dnd5e: { ...(d.flags?.dnd5e || {}), sourceId: uuid, ...(advId === "startingEquipment" ? {} : { advancementOrigin: origin, advancementRoot: root }) } };
      if (d.type === "spell") normalizeLegacySpellPreparation(d);
      // A newly gained feature starts with all its uses (an original import may carry spent uses),
      // and a feature fuelled by its parent's dice (e.g. superiority dice) gets that pool as its uses.
      if (d.system?.uses && Number(d.system.uses.spent)) d.system.uses.spent = 0;
      const scaled = d.type === "feat" && originItem ? scaleUsesFormula(d, originItem) : null;
      if (scaled) d.system.uses.max = scaled;
      if (d.type === "spell" && owningClass && !spellClassIdentifier(d)) setSpellClass(d.system, owningClass);
      if (spellCfg && d.type === "spell") {
        const ab = abilityPick || (Array.isArray(spellCfg.ability) ? spellCfg.ability.filter(Boolean)[0] : spellCfg.ability);
        if (ab) d.system.ability = ab;
        if (spellCfg.method) d.system.method = spellCfg.method;
        if (spellCfg.prepared != null) d.system.prepared = spellCfg.prepared;
        if (spellCfg.uses?.max) d.system.uses = { max: String(spellCfg.uses.max), spent: 0, recovery: spellCfg.uses.per ? [{ period: spellCfg.uses.per, type: "recoverAll" }] : [] };
      }
      return d;
    });
    if (!data.length) return [];
    const r = await fs.doc("create", "Item", { parentUuid: A, data, modifiedTime: Date.now() });
    if (advId !== "startingEquipment") r.forEach(x => rootOf.set(x._id, root));
    // Foundry does not guarantee that created documents come back in request
    // order: pair each created item with its own recorded source, so
    // value.added never maps an item ID to another grant's UUID.
    const pending = docs.map(d => d.uuid);
    return r.map((x, i) => {
      const own = x._stats?.compendiumSource || x.flags?.dnd5e?.sourceId;
      const at = own && pending.includes(own) ? pending.indexOf(own) : pending.indexOf(docs[i]?.uuid) >= 0 ? pending.indexOf(docs[i].uuid) : 0;
      const [uuid] = pending.splice(at, 1);
      return { id: x._id, name: x.name, uuid };
    });
  }

  const originOf = s => s.item._id || rootItemId;

  for (const s of steps) {
    switch (s.kind) {
      case "hp": {
        const v = s.level === 1 && isFirstClass ? "max" : hpMode;
        setAdv(s.item._id, s.adv._id, { [`value.${s.level}`]: v });
        break;
      }
      case "grant": {
        const res = await createItems(s.docs, originOf(s), s.adv._id, s.spell, s.spellAbility, s.item);
        for (const r of res) { created.set(r.uuid, r.id); const src = s.docs.find(d => d.uuid === r.uuid).doc; src._id = r.id; known.set(r.id, src); }
        const added = Object.fromEntries(res.map(r => [r.id, r.uuid]));
        if (s.item._id) setAdv(s.item._id, s.adv._id, s.choiceStore ? { [`value.added.${s.level}`]: added } : { "value.added": added });
        log.push(message(`${s.item.name} lvl. ${s.level} — ${s.adv.title || s.adv.type}: ${res.map(r => r.name).join(", ")}`, `${s.item.name} niv. ${s.level} — ${s.adv.title || s.adv.type} : ${res.map(r => r.name).join(", ")}`));
        break;
      }
      case "trait": {
        for (const k of s.chosen) {
          const [t, a, b] = k.split(":");
          if (t === "saves") abil[a] = { ...(abil[a] || {}), proficient: 1 };
          else if (t === "skills") skills[a] = { ...(skills[a] || {}), value: Math.max(Number(skills[a]?.value) || 0, s.mode === "expertise" ? 2 : 1) };
          else if (t === "armor") { tr.armorProf ??= { value: [] }; addTo(tr.armorProf.value, a); }
          else if (t === "weapon") {
            tr.weaponProf ??= { value: [] };
            if (s.mode === "mastery") {
              tr.weaponProf.mastery ??= { value: [] };
              addTo(tr.weaponProf.mastery.value, k.split(":").at(-1));
            } else addTo(tr.weaponProf.value, k.split(":").at(-1));
          }
          else if (t === "tool") {
            const tool = k.split(":").at(-1);
            tools[tool] = { ...(tools[tool] || {}), value: s.mode === "expertise" ? 2 : 1,
              ...(!tools[tool]?.ability && s.toolAbilities?.[tool] ? { ability: s.toolAbilities[tool] } : {}) };
          }
          else if (t === "languages") { tr.languages ??= { value: [] }; addTo(tr.languages.value, b || a); }
          else if (["di", "dr", "dv", "ci"].includes(t)) { tr[t] ??= { value: [] }; addTo(tr[t].value, a); }
        }
        if (s.item._id) setAdv(s.item._id, s.adv._id, { "value.chosen": s.chosen });
        log.push(message(`${s.item.name} lvl. ${s.level} — ${s.adv.title || "Proficiencies"}: ${s.chosen.map(traitLabel).join(", ")}`, `${s.item.name} niv. ${s.level} — ${s.adv.title || "Maîtrises"} : ${s.chosen.map(traitLabel).join(", ")}`));
        break;
      }
      case "asi": {
        if (s.featDoc) {
          const res = await createItems([{ uuid: s.featUuid, doc: s.featDoc }], originOf(s), s.adv._id);
          created.set(s.featUuid, res[0]?.id); s.featDoc._id = res[0]?.id;
          if (s.item._id) setAdv(s.item._id, s.adv._id, { "value.type": "feat", "value.feat": { [res[0].id]: s.featUuid } });
          log.push(message(`${s.item.name} lvl. ${s.level} — Feat: ${res[0]?.name}`, `${s.item.name} niv. ${s.level} — Don : ${res[0]?.name}`));
        } else {
          const ch = [];
          for (const [k, v] of Object.entries(s.assignments)) if (v) {
            const before = Number(abil[k]?.value) || 10;
            abil[k] = { ...(abil[k] || {}), value: Math.min(20, before + Number(v)) };
            ch.push(`${message(ABIL_EN[k], ABIL[k])} ${before}→${abil[k].value}`);
          }
          if (s.item._id) setAdv(s.item._id, s.adv._id, { "value.type": "asi", "value.assignments": s.assignments });
          log.push(message(`${s.item.name} lvl. ${s.level} — Improvement: ${ch.join(", ")}`, `${s.item.name} niv. ${s.level} — Amélioration : ${ch.join(", ")}`));
        }
        break;
      }
      case "subclass": {
        const res = await createItems([{ uuid: s.uuid, doc: s.doc }], originOf(s), s.adv._id);
        created.set(s.uuid, res[0].id); s.doc._id = res[0].id; known.set(res[0].id, s.doc);
        if (s.item._id) setAdv(s.item._id, s.adv._id, { "value.document": res[0].id, "value.uuid": s.uuid });
        log.push(message(`${s.item.name} lvl. ${s.level} — Subclass: ${res[0].name}`, `${s.item.name} niv. ${s.level} — Sous-classe : ${res[0].name}`));
        break;
      }
      case "equipment": {
        const names = [];
        for (const { uuid, count } of s.items) {
          let doc;
          try { doc = await fetchUuid(fs, uuid); } catch (e) { log.push(message(`Equipment skipped: ${e.message}`, `Équipement ignoré : ${e.message}`)); continue; }
          // un objet pris seul dans le compendium ne garde pas son conteneur de compendium (ex. sac de couchage d'un paquetage)
          const sys = { ...doc.system, container: null, ...(count > 1 ? { quantity: count } : {}) };
          const res = await createItems([{ uuid, doc: { ...doc, system: sys } }], originOf(s), "startingEquipment");
          names.push(`${count > 1 ? count + "× " : ""}${res[0]?.name}`);
          // contenu d'un paquetage / conteneur : objets du même compendium rattachés à ce conteneur
          if (doc.type === "container" && doc.__pack && res[0]) {
            const idx = await packIdx(fs, doc.__pack, ["system.container"]);
            const contents = idx.filter(x => x.system?.container === doc._id);
            const cdocs = [];
            for (const c of contents) { try { cdocs.push({ uuid: `Compendium.${doc.__pack}.Item.${c._id}`, doc: await fetchUuid(fs, `Compendium.${doc.__pack}.Item.${c._id}`) }); } catch { /* */ } }
            for (const cd of cdocs) cd.doc = { ...cd.doc, system: { ...cd.doc.system, container: res[0].id } };
            if (cdocs.length) { await createItems(cdocs, originOf(s), "startingEquipment"); names.push(message(`(contents: ${cdocs.map(c => c.doc.name).join(", ")})`, `(contenu : ${cdocs.map(c => c.doc.name).join(", ")})`)); }
          }
        }
        for (const [k, v] of Object.entries(s.currency)) actorUpd[`system.currency.${k}`] = (Number(actor.system?.currency?.[k]) || 0) + v;
        log.push(message(`${s.item.name} — Starting equipment: ${names.join(", ")}${Object.keys(s.currency).length ? " ; " + Object.entries(s.currency).map(([k, v]) => `${v} ${k}`).join(", ") : ""}`, `${s.item.name} — Équipement de départ : ${names.join(", ")}${Object.keys(s.currency).length ? " ; " + Object.entries(s.currency).map(([k, v]) => `${v} ${k}`).join(", ") : ""}`));
        break;
      }
      case "size":
        actorUpd["system.traits.size"] = s.size;
        if (s.item._id) setAdv(s.item._id, s.adv._id, { "value.size": s.size });
        break;
    }
  }

  Object.assign(actorUpd, { "system.abilities": abil, "system.traits": tr, "system.skills": skills, "system.tools": tools });
  await fs.doc("update", "Actor", { updates: [{ _id: actor._id, ...actorUpd }], diff: true, modifiedTime: Date.now() });
  // enregistre les valeurs d'avancement sur les objets (pour que Foundry sache qu'elles sont appliquées)
  const iu = [];
  for (const [itemId, advs] of Object.entries(advValues)) {
    const u = { _id: itemId };
    for (const [advId, patch] of Object.entries(advs)) for (const [k, v] of Object.entries(patch)) u[`system.advancement.${advId}.${k}`] = v;
    iu.push(u);
  }
  if (iu.length) await fs.doc("update", "Item", { parentUuid: A, updates: iu, diff: true, modifiedTime: Date.now() });
  return log;
}
