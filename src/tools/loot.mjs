import { nativeAcquire } from "../native-actions.mjs";
import { assertNativeEnabled, nativeOperation, withActorSnapshot } from "../native-advancement.mjs";
import { acquireInventory } from "../inventory-acquisition.mjs";
import { message } from "../i18n.mjs";
import { out, findActor, whisperFor, esc, lootWeight } from "../tool-context.mjs";

const aliases = new Map(Object.entries({ po: "gp", pa: "sp", pc: "cp", pe: "ep" }));
const denominations = new Set(["gp", "sp", "cp", "ep", "pp"]);
const plain = v => v && typeof v === "object" && !Array.isArray(v);

export function planLoot({ currency = {}, items = [], weight_unit }) {
  if (!plain(currency) || !Array.isArray(items) || items.length > 50)
    throw Error("Expected currency and up to 50 descriptive items");
  if (weight_unit !== undefined && !["kg", "lb"].includes(weight_unit)) throw Error("Invalid weight unit");
  const amounts = {};
  for (const [label, amount] of Object.entries(currency)) {
    const key = aliases.get(label) ?? label;
    if (!denominations.has(key) || !Number.isSafeInteger(amount) || !amount) throw Error("Invalid currency or amount");
    if (Object.hasOwn(amounts, key)) throw Error("Use one denomination per currency, without aliases");
    amounts[key] = amount;
  }
  if (!Object.keys(amounts).length && !items.length) throw Error("Specify currency, items or compendium_items");
  const data = items.map(i => {
    if (!plain(i) || typeof i.name !== "string" || !i.name.trim() ||
        (i.type !== undefined && i.type !== "loot") ||
        (i.quantity !== undefined && (!Number.isSafeInteger(i.quantity) || i.quantity < 1)) ||
        [i.price_gp, i.weight].some(n => n !== undefined && (!Number.isFinite(n) || n < 0)) ||
        [i.img, i.description, i.rarity].some(s => s !== undefined && typeof s !== "string"))
      throw Error("Invalid descriptive loot. Use compendium_items for functional gear");
    return { name: i.name, type: "loot", img: i.img || undefined,
      system: { quantity: i.quantity ?? 1, description: { value: i.description ? `<p>${esc(i.description)}</p>` : "" },
        price: { value: i.price_gp ?? 0, denomination: "gp" }, weight: lootWeight(i.weight, weight_unit), rarity: i.rarity || "" } };
  });
  return { currency: amounts, items: data };
}

export async function runLoot({ fs, session, a }) {
  if (a.apply !== undefined && typeof a.apply !== "boolean") throw Error("apply must be a boolean");
  const actor = await findActor(fs, a.actor);
  const readActor = id => findActor(fs, id);
  const apply = a.apply === true;
  if (a.compendium_items !== undefined) {
    if (a.currency !== undefined || a.items !== undefined)
      throw Error("Exact-source acquisitions must be submitted separately from currency and descriptive loot.");
    return out(await acquireInventory(fs, actor, a.compendium_items, {
      apply, readActor, create: entries => nativeAcquire(session, { actorId: actor._id, entries })
    }));
  }
  const plan = planLoot(a);
  const delivery = await whisperFor(fs, a.mode);
  if (!apply) return out({ status: "preview", simulation: true, pret: true, a: actor.name,
    currency: plan.currency, articles: plan.items, mode: a.mode ?? "public" });
  assertNativeEnabled(session);
  const result = await withActorSnapshot(fs, actor, "give_loot", true, async () => {
    const granted = await nativeOperation(session, { action: "loot", actorId: actor._id, ...plan, delivery,
      flavor: message("Loot", "Butin"), verb: message("receives:", "reçoit :") });
    const fresh = await readActor(actor._id);
    if (Object.keys(plan.currency).some(key => !Number.isFinite(granted.balances?.[key]) ||
          fresh.system?.currency?.[key] !== granted.balances[key]) ||
        granted.articles?.length !== plan.items.length ||
        granted.articles.some(row => !fresh.items?.some(i => i._id === row.id && i.type === "loot" && i.system?.quantity === row.quantity)))
      throw Error("Actor readback does not match the native award");
    return granted;
  });
  return out(result);
}
