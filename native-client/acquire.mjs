// Adding compendium content to an actor or to the world with Foundry's and dnd5e's own client code, as the
// calling user: WorldCollection#fromCompendium, Item5e.createWithContents (container contents),
// Item5e.createScrollFromSpell, EnchantActivity#applyEnchantment, and dnd5e's onCreateActivities, which creates
// the cached spells of Cast activities after the item is created. Nothing is copied or rebuilt by hand.
import { applyPatches } from "./compendium-patches.mjs";

// Content that dnd5e adds through its advancement manager (a sheet drop would open it): the character tools apply it.
const ADVANCED_TYPES = new Set(["class", "subclass", "race", "background"]);
const advancementTypes = item => [...(item.system?.advancement?.values?.() ?? [])].map(a => a.constructor.typeName);
const needsManager = item => ADVANCED_TYPES.has(item.type) ||
  advancementTypes(item).some(t => !["Size", "ScaleValue"].includes(t));

const setPath = (data, path, value) => foundry.utils.setProperty(data, path, value);

async function sourceItem(entry, context) {
  const doc = await fromUuid(entry.uuid);
  if (!doc) context.fail(`Unknown or unreadable document: ${entry.uuid}`);
  return doc;
}

// Cast activities: dnd5e creates the cached spells without awaiting them; wait until they exist (bounded).
async function cachedSpells(actor, created) {
  const casts = created.flatMap(item => [...(item.system?.activities?.getByType?.("cast") ?? [])]);
  if (!casts.length) return [];
  for (let i = 0; i < 50 && casts.some(a => !a.cachedSpell); i++) await new Promise(r => setTimeout(r, 100));
  return casts.map(a => a.cachedSpell?.name).filter(Boolean);
}

async function enchant(entry, target, context) {
  const source = await fromUuid(entry.enchant.uuid);
  const activities = [...(source?.system?.activities?.getByType?.("enchant") ?? [])];
  if (!activities.length) context.fail(`No enchant activity in ${entry.enchant.uuid}`);
  const wanted = String(entry.enchant.effect ?? "").trim().toLowerCase();
  const options = activities.flatMap(activity => activity.effects.map(profile => ({ activity, profile, effect: source.effects.get(profile._id) })));
  const match = options.find(o => o.profile._id === entry.enchant.effect) ??
    options.find(o => wanted && o.effect?.name?.toLowerCase() === wanted) ?? (options.length === 1 ? options[0] : null);
  if (!match) context.fail(`Enchantment "${entry.enchant.effect ?? ""}" not found in ${source.name} (available: ${options.map(o => o.effect?.name).join(", ")})`);
  const applied = await match.activity.applyEnchantment(match.profile._id, target, { strict: true });
  if (!applied) context.fail(`dnd5e refused to apply ${match.effect?.name} to ${target.name}`);
  return applied.name;
}

async function acquire(request, context) {
  const actor = request.actorId ? game.actors.get(request.actorId) : null;
  if (request.actorId && (!actor || !actor.isOwner)) context.fail("Actor ownership required");
  const Item5e = CONFIG.Item.documentClass;
  const prepared = [], notes = [];
  for (const entry of request.entries) {
    let item;
    if (entry.scroll) {
      const spell = await fromUuid(entry.scroll);
      if (spell?.type !== "spell") context.fail(`Not a spell: ${entry.scroll}`);
      // As dnd5e's "Create Scroll" with its defaults (spell level, reference text), without the dialog.
      item = await Item5e.createScrollFromSpell(spell, {}, { dialog: false });
      if (!item) context.fail(`dnd5e did not make a scroll from ${spell.name}`);
    } else {
      item = await sourceItem(entry, context);
      if (item.documentName !== "Item") {
        if (actor) context.fail(`Cannot add a ${item.documentName} to an actor`);
        // Same boundary as the generic tools: character sheets are made with build_actor.
        if (item.documentName === "Actor" && item.type === "character") context.fail("Character sheets are created with build_actor");
        prepared.push({ entry, world: item });
        continue;
      }
      if (actor && needsManager(item)) context.fail(`${item.name} has dnd5e advancements (${item.type}): use build_actor, progress_actor or complete_actor so that dnd5e applies them`);
    }
    prepared.push({ entry, item });
  }
  const created = [];
  if (actor) {
    // Container contents come with their container; the first data object of each group is the entry itself.
    const groups = [];
    for (const { entry, item } of prepared) {
      const data = await Item5e.createWithContents([item], { transformFirst: d => {
        // Same conversion as createWithContents itself (compendium source recorded by Foundry).
        const own = d instanceof Item ? game.items.fromCompendium(d, { clearSort: false, keepId: true, clearOwnership: false }) : d;
        const patched = applyPatches(own).doc ?? own;
        if (entry.quantity != null) setPath(patched, "system.quantity", entry.quantity);
        if (entry.equipped != null) setPath(patched, "system.equipped", entry.equipped);
        // Some imported items are stored attuned; attuning is the player's action, so acquisitions can reset it.
        if (entry.attuned != null && patched.system && "attuned" in patched.system) setPath(patched, "system.attuned", entry.attuned);
        for (const [path, value] of Object.entries(entry.overrides ?? {})) setPath(patched, path, value);
        return patched;
      } });
      groups.push({ entry, data });
    }
    const docs = await actor.createEmbeddedDocuments("Item", groups.flatMap(g => g.data), { keepId: true });
    let offset = 0;
    for (const { entry, data } of groups) {
      const target = docs[offset]; offset += data.length;
      const row = { id: target?.id, name: target?.name, type: target?.type, quantity: target?.system?.quantity };
      if (entry.enchant && target) row.enchantment = await enchant(entry, target, context);
      created.push(row);
    }
    const spells = await cachedSpells(actor, docs);
    if (spells.length) notes.push(`Cast activity spells added by dnd5e: ${spells.join(", ")}`);
  } else {
    for (const { entry, item, world } of prepared) {
      const doc = world ?? item;
      const collection = game.collections.get(doc.documentName);
      const data = collection.fromCompendium(doc);
      if (request.folder) data.folder = request.folder;
      for (const [path, value] of Object.entries(entry.overrides ?? {})) setPath(data, path, value);
      const [made] = await CONFIG[doc.documentName].documentClass.createDocuments([data]);
      if (entry.enchant && made?.documentName === "Item") await enchant(entry, made, context);
      created.push({ id: made?.id, name: made?.name, type: made?.type, documentName: doc.documentName });
    }
  }
  return { status: "created", actor: actor?.name ?? null, created, notes };
}

export const ACQUIRE_ACTIONS = { acquire };
