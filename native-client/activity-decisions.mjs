// Adapter for the dnd5e 6.1.0 Item5e.use / ActivityChoiceDialog.create contract.
const SIMPLE = new Set(["attack", "save", "damage", "heal", "utility", "check"]);
const norm = t => String(t ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
export const activityOption = a => ({ id: a.id, name: a.name || a.type, type: a.type });
export const usableActivities = item => [...(item.system.activities ?? [])].filter(a => a.canUse);
export function selectActivity(item, ref, { parent, cached = true } = {}) {
  const available = usableActivities(item);
  const field = parent ? "cast_activity" : "activity";
  const exact = available.find(a => a.id === ref);
  const matches = ref === undefined ? available : exact ? [exact] : available.filter(a => norm(a.name) === norm(ref));
  if (matches.length === 1) return { activity: matches[0] };
  return { result: { status: ref === undefined && available.length > 1 ? "decision_required" : "invalid_decision",
    step: { key: parent ? `activity:${parent.item.id}:${parent.id}:linked` : `activity:${item.id}`,
      type: field, item: { ...(cached ? { id: item.id } : { source_uuid: parent.spell.uuid, cached: false }), name: item.name }, ...(parent ? { source_activity: activityOption(parent) } : {}),
      options: available.map(activityOption), decision: { [field]: "activity ID" } },
    ...(available.length ? {} : { errors: ["No usable activity"] }) } };
}
export function activitySupported(activity, { linked = false } = {}) {
  return SIMPLE.has(activity.type) || (!linked && ["cast", "enchant", "forward", "order", "transform"].includes(activity.type));
}
// Native Cast.use may persist an Item before showing a choice. Prepare native cache data on a detached actor first.
export function ownedCachedSpell(activity, actor) {
  const spell = activity.cachedSpell;
  return spell?.parent === actor && spell.isOwner && spell.type === "spell" && actor.items.get(spell.id) === spell ? spell : null;
}
// Scope the single native choice callback to this invocation and exact cached document. Do not execute the child
// directly: Cast.use supplies native linked-spell hooks and consumption. The outer headless guard also restores
// this callback on timeout and recycles the worker; no replay after an uncertain result.
export async function withNativeCastChoice(Dialog, spell, selected, run, registerCleanup = () => {}, { resolveActual = () => spell, validate = async () => {} } = {}) {
  const descriptor = Object.getOwnPropertyDescriptor(Dialog ?? {}, "create");
  if (typeof descriptor?.value !== "function" || !descriptor.configurable) throw new Error("Unsupported native activity choice API");
  let active = true, answered = false;
  const choose = async item => {
    if (!active || answered || item !== resolveActual() || !item?.isOwner) throw new Error("Unexpected native linked activity choice");
    const current = usableActivities(item).find(a => a.id === selected.id && a.type === selected.type);
    if (!current) throw new Error("Linked activity is no longer available");
    await validate(current);
    if (!active || answered || item !== resolveActual() || !item.isOwner || !current.canUse) throw new Error("Linked activity changed before use");
    answered = true;
    return current;
  };
  Object.defineProperty(Dialog, "create", { ...descriptor, value: choose });
  const restore = () => {
    if (!active) return;
    active = false;
    Object.defineProperty(Dialog, "create", descriptor);
  };
  try { registerCleanup(restore); const result = await run(); if (!answered) throw new Error("Native linked choice not acknowledged; inspect Foundry before retrying"); return result; } finally { restore(); }
}

// D&D5e 6.1.0 CastActivity#getCachedSpellData is the same native data builder called by Cast.use.
// No createEmbeddedDocuments, preCreate hook, chat or consumption is run here. The detached clone is never saved.
export async function planCastSpell(activity, actor, { user = game.user, resolve = uuid => fromUuid(uuid),
  randomID = () => foundry.utils.randomID() } = {}) {
  const cached = ownedCachedSpell(activity, actor);
  if (cached) return { spell: cached, cached: true };
  if (activity.cachedSpell) throw new Error("Native linked spell unavailable");
  const source = await resolve(activity.spell.uuid);
  if (!source || source.type !== "spell" || !source.testUserPermission(user, "OBSERVER"))
    throw new Error("Native linked spell unavailable");
  const data = await activity.getCachedSpellData();
  if (!data || data.type !== "spell" || data._stats?.compendiumSource !== source.uuid ||
      data.flags?.dnd5e?.cachedFor !== activity.relativeUUID) throw new Error("Native linked spell data unavailable");
  const clone = actor.clone({}, { keepId: true });
  if (clone === actor || clone.items === actor.items) throw new Error("Native preview clone unavailable");
  const id = randomID();
  if (clone.items.has(id)) throw new Error("Native preview ID collision");
  clone.updateSource({ items: [{ ...data, _id: id }] });
  clone.reset();
  const spell = clone.items.get(id);
  if (!spell || spell.parent !== clone || spell.type !== "spell")
    throw new Error("Native linked spell preview unavailable");
  return { spell, cached: false };
}
