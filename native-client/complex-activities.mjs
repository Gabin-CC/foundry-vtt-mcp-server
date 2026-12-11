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

// OrderUsageDialog computes the native defaults and the selected building size's costs.
// No manual cost override, no payment or bastion-turn simulation.
export async function planOrder(activity, size, quote, config=CONFIG.DND5E.facilities) {
  if (activity.item.type!=="facility" || !activity.item.isOwner || !activity.canUse ||
      !Object.hasOwn(config.orders,activity.order) || config.orders[activity.order].hidden ||
      ["craft","harvest","trade","change"].includes(activity.order))
    throw new Error("This native facility order needs a separate qualified decision workflow");
  const dialog=new activity.metadata.usage.dialog({activity,config:activity._prepareUsageConfig({})});
  const context={};
  await dialog._prepareOrderContext(context,{});
  const usage={costs:{days:context.costs?.days?.value,gold:context.costs?.gold?.value}};
  if(activity.order==="build") {
    const choices=Object.entries(context.build.choices).map(([id,c])=>({id,name:c.label,days:c.days,gold:c.value}));
    if (!choices.some(c=>c.id===size)) return result(activity,"order_size",choices,size);
    usage.building={size};
    dialog._prepareBuildData(usage);
  } else if(size!==undefined) throw new Error("Order size only applies to building");
  if (Object.values(usage.costs).some(v=>!Number.isSafeInteger(v)||v<0)) throw new Error("Native facility costs unavailable");
  if (quote===undefined || quote.days!==usage.costs.days || quote.gold!==usage.costs.gold) {
    return {result:{status:quote===undefined?"decision_required":"invalid_decision",
      step:{key:`activity:${activity.item.id}:${activity.id}:order_quote`,type:"order_quote",
        order:activity.order,options:[usage.costs],decision:{order_quote:"confirm exact native days and gold"}}}};
  }
  return {usage};
}

// Native form-mode transform uses the card's original callback, including #transformToForm and modifyBatch.
// No token geometry or transformation data reconstruction. Scope to the owned world actor, without canvas targets.
const FORMLESS="formless";
function removableForms(activity,actor,user,relative) {
  if(!activity.transform.formless || !activity.item.isOwner || !actor.canUserModify?.(user,"update"))return null;
  const origin=relative(activity.uuid,actor.uuid);
  const related=[...actor.effects].filter(e=>e.system.origin?.activity===origin);
  const declared=new Set([...activity.effects].map(p=>p._id));
  if(!related.length || related.some(e=>!declared.has(e.system.origin.profile) ||
    !e.canUserModify?.(user,"delete")))return null;
  return related.map(e=>e.id).sort();
}
export async function planForm(activity, actor, profileRef, user, relative=(uuid,parent)=>foundry.utils.buildRelativeUuid(uuid,parent)) {
  if (activity.transform.mode!=="form" || !activity.canTransform || !actor.isOwner || actor.isToken ||
      activity.actor!==actor || actor.getActiveTokens().length)
    throw new Error("Transform requires native form mode on the owned actor without active canvas targets");
  const profiles=[];
  for(const p of activity.availableProfiles) {
    const effect=activity.item.effects.get(p._id);
    if(effect?.testUserPermission(user,"OBSERVER")) profiles.push({id:p._id,name:effect.name});
  }
  // The actual 6.1.0 TransformUsageDialog offers value "" for NoForm.
  // Expose an explicit nonempty MCP decision, map it to that native value only.
  const remove=activity.transform.formless?removableForms(activity,actor,user,relative):null;
  if(remove)profiles.push({id:FORMLESS,name:"No Form"});
  if(profileRef===FORMLESS && remove)return {profile:FORMLESS,nativeProfile:"",effectIds:remove};
  if(profileRef===FORMLESS || !profiles.some(p=>p.id===profileRef)) return result(activity,"transform_profile",profiles,profileRef);
  return {profile:profileRef};
}
export async function applyNativeForm(activity, actor, plan, message, user, relative=(uuid,parent)=>foundry.utils.buildRelativeUuid(uuid,parent)) {
  const current=await planForm(activity,actor,plan.profile,user,relative);
  const formless=plan.profile===FORMLESS;
  const flag=message.getFlag("dnd5e","transform.profile");
  if(current.result || (formless ? (flag!=null&&flag!=="") ||
      JSON.stringify(current.effectIds)!==JSON.stringify(plan.effectIds) : flag!==plan.profile))
    throw new Error("Native transform changed after usage; inspect Foundry before retrying");
  const action=activity.metadata.usage.actions?.transformActor;
  if(typeof action!=="function") throw new Error("Native form action unavailable after usage; inspect Foundry before retrying");
  // The actual card callback awaits the private native workflow, unlike fire-and-forget use().
  await action.call(activity,undefined,undefined,message);
  const origin=relative(activity.uuid,actor.uuid);
  const effects=[...actor.effects].filter(e=>e.system.origin?.activity===origin);
  if(formless){
    if(effects.length)throw Error("Native formless outcome uncertain; inspect Foundry before retrying");
    return {profile:FORMLESS,effect:null,actor:actor.id,removed:plan.effectIds};
  }
  const active=effects.filter(e=>e.system.origin.profile===plan.profile && !e.disabled);
  if(active.length!==1 || effects.some(e=>e.system.origin.profile!==plan.profile))
    throw new Error("Native form outcome uncertain; inspect Foundry before retrying");
  return {profile:plan.profile,effect:active[0].id,actor:actor.id};
}
