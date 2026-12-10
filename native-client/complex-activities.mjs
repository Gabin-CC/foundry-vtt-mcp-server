// Explicit, bounded adapters for native 6.1.0 activity workflows. No writes in planning.
const SIMPLE = new Set(["attack","save","damage","heal","utility","check"]);
export function resolveForward(activity) {
  const child = activity.item.system.activities.get(activity.activity?.id);
  if (!child || !child.canUse || child.id === activity.id || !SIMPLE.has(child.type))
    throw new Error("Forward requires a usable direct native activity; nested or complex forwarding unavailable");
  return child;
}
function result(activity, field, options, ref) {
  return { result: { status: ref === undefined && options.length ? "decision_required" : "invalid_decision",
    step: {key: `activity:${activity.item.id}:${activity.id}:${field}`,type:field,
      options,decision:{[field]:"ID"}}, ...(options.length ? {} : {errors:["No eligible native option"]}) } };
}
function eligible(activity, actor, item, chatMessage) {
  return !!item && actor.isOwner && item.parent === actor && actor.items.get(item.id) === item && item.isOwner
    && activity.enchantableTypes.has(item.type) && activity.canEnchant(item, {chatMessage}) === true;
}
export async function planEnchantment(activity, actor, profileRef, itemRef, user) {
  if (activity.enchant.self || activity.canScale || activity.requiresSpellSlot)
    throw new Error("Only non-self, unscaled native enchantment is supported");
  const profiles = [];
  for (const profile of activity.availableEnchantments) {
    const effect = await profile.getEffect();
    if (effect?.testUserPermission(user,"OBSERVER")) profiles.push({id:profile._id,name:effect.name});
  }
  const profile = profiles.find(p=>p.id===profileRef);
  if (!profile) return result(activity,"enchantment_profile",profiles,profileRef);
  const items = [...actor.items].filter(i=>eligible(activity,actor,i)).map(i=>({id:i.id,name:i.name}));
  const target = actor.items.get(itemRef);
  if (!items.some(i=>i.id===itemRef)) return result(activity,"enchantment_item",items,itemRef);
  return {profile:profile.id,target};
}
export async function applyNativeEnchantment(activity, actor, plan, message, user) {
  if (!actor.isOwner || !activity.item.isOwner || message.getFlag("dnd5e","use.enchantmentProfile") !== plan.profile)
    throw new Error("Native enchantment usage changed; inspect Foundry before retrying");
  const current = await planEnchantment(activity,actor,plan.profile,plan.target.id,user);
  if (current.result || current.target !== plan.target || !eligible(activity,actor,current.target,message))
    throw new Error("Native enchantment target changed after usage; inspect Foundry before retrying");
  const concentrationId = message.system.concentration;
  const concentration = concentrationId ? actor.effects.get(concentrationId) : undefined;
  if (concentrationId && !concentration) throw new Error("Native concentration ended after usage; inspect Foundry before retrying");
  const effect = await activity.applyEnchantment(plan.profile,current.target,{chatMessage:message,concentration,strict:true});
  if (!effect?.id || !current.target.effects.has(effect.id))
    throw new Error("Native enchantment creation not acknowledged; inspect Foundry before retrying");
  return {item:current.target.id,effect:effect.id,profile:plan.profile};
}
