// Adapter for the dnd5e 6.1.0 Item5e.use / ActivityChoiceDialog.create contract.
const SIMPLE = new Set(["attack", "save", "damage", "heal", "utility", "check"]);
const norm = t => String(t ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
export const activityOption = a => ({ id: a.id, name: a.name || a.type, type: a.type });
export const usableActivities = item => [...(item.system.activities ?? [])].filter(a => a.canUse);
export function selectActivity(item, ref, { parent } = {}) {
  const available = usableActivities(item);
  const field = parent ? "cast_activity" : "activity";
  const exact = available.find(a => a.id === ref);
  const matches = ref === undefined ? available : exact ? [exact] : available.filter(a => norm(a.name) === norm(ref));
  if (matches.length === 1) return { activity: matches[0] };
  return { result: { status: ref === undefined && available.length > 1 ? "decision_required" : "invalid_decision",
    step: { key: parent ? `activity:${parent.item.id}:${parent.id}:linked` : `activity:${item.id}`,
      type: field, item: { id: item.id, name: item.name }, ...(parent ? { source_activity: activityOption(parent) } : {}),
      options: available.map(activityOption), decision: { [field]: "activity ID" } },
    ...(available.length ? {} : { errors: ["No usable activity"] }) } };
}
export function activitySupported(activity, { linked = false } = {}) {
  return SIMPLE.has(activity.type) || (!linked && activity.type === "cast");
}
// Never create a cache while discovering choices: Cast.use may otherwise persist a new Item before the dialog.
export function ownedCachedSpell(activity, actor) {
  const spell = activity.cachedSpell;
  return spell?.parent === actor && spell.isOwner && spell.type === "spell" && actor.items.get(spell.id) === spell ? spell : null;
}
// Scope the single native choice callback to this invocation and exact cached document. Do not execute the child
// directly: Cast.use supplies native linked-spell hooks and consumption. The outer headless guard also restores
// this callback on timeout and recycles the worker; no replay after an uncertain result.
export async function withNativeCastChoice(Dialog, spell, selected, run, registerCleanup = () => {}) {
  const descriptor = Object.getOwnPropertyDescriptor(Dialog ?? {}, "create");
  if (typeof descriptor?.value !== "function" || !descriptor.configurable) throw new Error("Unsupported native activity choice API");
  let active = true;
  const choose = async item => {
    if (!active || item !== spell || !spell.isOwner) throw new Error("Unexpected native linked activity choice");
    const current = usableActivities(spell).find(a => a.id === selected.id && a.type === selected.type);
    if (!current) throw new Error("Linked activity is no longer available");
    return current;
  };
  Object.defineProperty(Dialog, "create", { ...descriptor, value: choose });
  const restore = () => {
    if (!active) return;
    active = false;
    Object.defineProperty(Dialog, "create", descriptor);
  };
  try { registerCleanup(restore); return await run(); } finally { restore(); }
}
