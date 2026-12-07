/** Plan bounded D&D 2024 equipment and prepared-spell edits on an existing actor. */
import { classMaxSpellLevel, LONG_REST_FULL_LIST } from "./class-spell-access.mjs";
import { scaleBonus } from "./spells.mjs";
import { spellClassIdentifier } from "./spell-class.mjs";

const plain = x => x !== null && typeof x === "object" && !Array.isArray(x);
const advList = cls => Array.isArray(cls.system?.advancement)
  ? cls.system.advancement : Object.values(cls.system?.advancement || {});

function preparedMax(cls) {
  const adv = advList(cls).find(x => x.type === "ScaleValue" && x.configuration?.identifier === "max-prepared");
  if (!adv) return null;
  let value = null;
  const level = Number(cls.system?.levels) || 0;
  for (const [l, entry] of Object.entries(adv.configuration?.scale || {}).sort((a, b) => Number(a[0]) - Number(b[0])))
    if (Number(l) <= level) value = Number(entry?.value ?? entry?.number);
  return Number.isFinite(value) ? value : null;
}

const armorKind = item => {
  const type = item.system?.type?.value;
  if (["light", "lgt"].includes(type)) return "lgt";
  if (["medium", "med"].includes(type)) return "med";
  if (["heavy", "hvy"].includes(type)) return "hvy";
  if (["shield", "shl"].includes(type)) return "shl";
  return null;
};

function checkEquipment(actor, resulting, warnings) {
  const armorProf = new Set(actor.system?.traits?.armorProf?.value || []);
  const weaponProf = new Set(actor.system?.traits?.weaponProf?.value || []);
  const worn = (actor.items || []).filter(i => ["weapon", "equipment"].includes(i.type) &&
    (resulting.has(i._id) ? resulting.get(i._id) : !!i.system?.equipped));
  const armor = worn.filter(i => i.type === "equipment" && armorKind(i) && armorKind(i) !== "shl");
  const shields = worn.filter(i => i.type === "equipment" && armorKind(i) === "shl");
  const weapons = worn.filter(i => i.type === "weapon");
  if (armor.length > 1 || shields.length > 1)
    throw new Error("Equip at most one suit of armor and one shield. Unequip the replaced item in the same request.");
  for (const i of armor) if (!armorProf.has(armorKind(i)))
    warnings.push(`${i.name}: armor without training; Strength/Dexterity D20 tests have Disadvantage and the character cannot cast spells (D&D 2024).`);
  for (const i of shields) if (!armorProf.has("shl"))
    warnings.push(`${i.name}: shield without training; its Armor Class bonus does not apply (D&D 2024).`);
  for (const i of weapons) {
    const type = String(i.system?.type?.value || "");
    const baseItem = i.system?.type?.baseItem;
    if (!((type.startsWith("simple") && weaponProf.has("sim")) ||
      (type.startsWith("martial") && weaponProf.has("mar")) || weaponProf.has(baseItem)))
      warnings.push(`${i.name}: usable without weapon proficiency, but attack rolls do not add Proficiency Bonus (D&D 2024).`);
  }
  if (shields.length && weapons.some(i => (i.system?.properties || []).includes("two")))
    throw new Error("A two-handed weapon and a shield cannot be equipped together.");
  if (weapons.length > 1)
    warnings.push("Multiple weapons are marked equipped; check how many hands are used when actually attacking.");
}

export function planActorEdits(actor, { equipment = {}, prepared_spells = {}, quantities = {} } = {}, { allowIncrease = false } = {}) {
  const classes = (actor.items || []).filter(i => i.type === "class");
  if (actor.type !== "character" || !classes.length || classes.some(c=>c.system?.source?.rules !== "2024"))
    throw new Error("edit_actor requires an existing D&D 2024 character.");
  if (!plain(equipment) || !plain(prepared_spells) || !plain(quantities))
    throw new Error("equipment, prepared_spells and quantities must be objects mapping owned item IDs to values.");
  const byId = new Map((actor.items || []).map(i => [i._id, i]));
  const updates = new Map(), gear = [], spells = [], inventory = [], warnings = [];
  const afterEquipment = new Map();
  for (const [id, flag] of Object.entries(equipment)) {
    if (typeof flag !== "boolean") throw new Error(`equipment.${id} must be a boolean.`);
    const item = byId.get(id);
    if (!item || !["equipment", "weapon"].includes(item.type))
      throw new Error(`equipment.${id}: unknown or non-equippable character item.`);
    afterEquipment.set(id, flag);
    if (!!item.system?.equipped !== flag) {
      updates.set(id, { _id: id, "system.equipped": flag });
      gear.push({ id, name: item.name, avant: !!item.system?.equipped, apres: flag });
    }
  }
  if (Object.keys(equipment).length) checkEquipment(actor, afterEquipment, warnings);

  // Positive stock edits only. Use use_item for actual consumption and
  // a GM-authorized workflow for acquisitions or removal of the final item.
  for (const [id, quantity] of Object.entries(quantities)) {
    const item = byId.get(id);
    if (!item || !["loot","consumable","weapon","equipment","tool","container"].includes(item.type))
      throw new Error(`quantities.${id}: not an owned inventory item.`);
    const old = item.system?.quantity;
    if (!Number.isSafeInteger(old) || old < 1 || !Number.isSafeInteger(quantity) || quantity < 1)
      throw new Error(`quantities.${id}: existing and desired quantities must be positive integers.`);
    if (quantity > old && !allowIncrease) throw new Error("Only a GM can increase inventory stock.");
    if (item.type === "container" && quantity !== old) throw new Error("Container quantities cannot be changed through this workflow.");
    if (quantity !== old) {
      updates.set(id,{...(updates.get(id)||{_id:id}),"system.quantity":quantity});
      inventory.push({id,name:item.name,avant:old,apres:quantity});
    }
  }

  const afterSpells = new Map(), touched = new Map();
  for (const [id, flag] of Object.entries(prepared_spells)) {
    if (typeof flag !== "boolean") throw new Error(`prepared_spells.${id} must be a boolean.`);
    const item = byId.get(id);
    const classId = item ? spellClassIdentifier(item, actor.items) : undefined;
    const matches = classes.filter(c=>c.system?.identifier === classId);
    if (!item || item.type !== "spell" || Number(item.system?.level) < 1 ||
        typeof classId !== "string" || !classId || matches.length !== 1 ||
        item.system?.source?.rules !== "2024" || ![0,1].includes(Number(item.system?.prepared)))
      throw new Error(`prepared_spells.${id}: not an editable owned 2024 class spell.`);
    const cls=matches[0];
    const rule=classId==="wizard"?"any":LONG_REST_FULL_LIST[classId];
    if(!rule)throw new Error(`${cls.name}: prepared spells may only be changed through the appropriate class progression or another verified rules workflow.`);
    const base=preparedMax(cls);
    const max=base==null?null:base+scaleBonus(actor,classId,"max-prepared");
    if(!Number.isSafeInteger(max)||max<0)
      throw new Error(`Cannot verify maximum prepared spells for ${cls.name}; edit refused.`);
    const unlocked=classMaxSpellLevel(cls);
    if (flag && Number(item.system?.level) > unlocked)
      throw new Error(`${item.name}: spell level exceeds unlocked class spell slots (${unlocked}).`);
    const desired=flag?1:0, old=Number(item.system.prepared);
    afterSpells.set(id,desired);
    if(!touched.has(classId))touched.set(classId,{cls,max,rule,added:0,removed:0});
    if(old!==desired){
      const change=touched.get(classId);
      if(desired)change.added++;else change.removed++;
      updates.set(id,{_id:id,"system.prepared":desired});
      spells.push({id,name:item.name,avant:old,apres:desired});
    }
  }
  const preparation=[];
  for(const [classId,{cls,max,rule,added,removed}] of touched){
    const count=(actor.items||[]).filter(i=>i.type==="spell"&&spellClassIdentifier(i,actor.items)===classId&&
      (afterSpells.get(i._id)??Number(i.system?.prepared))===1).length;
    if(count>max)throw new Error(`Too many prepared class spells for ${cls.name}: ${count} > ${max}. Unprepare others in the same request.`);
    if(rule==="one"&&(added!==removed||added>1))
      throw new Error(`${cls.name}: replace at most one prepared spell after a Long Rest; provide both sides of the swap.`);
    preparation.push({classe:cls.name,identifiant:classId,utilises:count,maximum:max});
  }
  if(spells.length)warnings.push("Preparation changes assume the appropriate Long Rest has occurred. Elapsed time and repeated calls within a rest are not tracked.");
  return { simulation: true, pret: true, acteur: { id: actor._id, name: actor.name },
    changements: { equipement: gear, sorts_prepares: spells, ...(inventory.length ? { inventaire: inventory } : {}) },
    ...(preparation.length===1 ? { preparation: { utilises:preparation[0].utilises, maximum:preparation[0].maximum } } : {}),
    ...(preparation.length&&classes.length>1 ? { preparation_classes:preparation } : {}),
    modifications: [...updates.values()],
    avertissements: warnings,
    rappel: "Preview is read-only. Set apply=true to commit these item states with a recovery snapshot." };
}
