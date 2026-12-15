// Native D&D5e 6.1.0 Trait UI adapter. Never computes proficiency, expertise,
// mastery, replacement pools, or slot assignments. Only the native model
// supplies the next selectable keys and applies one selection at a time.
import {valueDigest as nativeValueDigest} from "./source-ref.mjs";
const fail=message=>{throw Error(message);};
const sorted=values=>[...values].sort();
function assertVersion(version){if(version!=="6.1.0")fail("Native Trait flow supports the dnd5e 6.1.0 interface only");}
function keys(values){
  if(values==null)return [];
  if(!Array.isArray(values)&&!(values instanceof Set))fail("Native Trait chosen state unavailable");
  const list=[...values];
  if(list.some(k=>typeof k!=="string"||!k)||new Set(list).size!==list.length)fail("Invalid native Trait keys");
  return list;
}
function chosen(adv){return keys(adv.value?.chosen);}
function identical(a,b){return nativeValueDigest(a)===nativeValueDigest(b);}
async function offered(adv){
  if(typeof adv.availableChoices!=="function")fail("Native Trait availableChoices unavailable");
  const view=await adv.availableChoices();
  if(view===null)return {keys:[],label:null};
  if(!view||typeof view.choices?.asSet!=="function")fail("Native Trait choices unavailable");
  return {keys:sorted(keys(view.choices.asSet())),label:typeof view.label==="string"?view.label:null};
}
function assertFlow(flow,version){
  assertVersion(version);
  const adv=flow?.advancement;
  if(!adv||adv.constructor.typeName!=="Trait"||!adv.actor||!flow.item||
     !Number.isInteger(flow.level)||typeof adv.apply!=="function")fail("Native Trait flow unavailable");
  if(flow.retainedData)fail("Retained Trait restoration requires a fresh native flow");
  return adv;
}
function copyOf(flow,version){
  const adv=assertFlow(flow,version), actor=adv.actor;
  const copy=actor.clone({}, {keepId:true});
  if(!copy||copy===actor||copy.items===actor.items)fail("Detached native Trait actor clone unavailable");
  const item=copy.items.get(flow.item.id), copyAdv=item?.system?.advancement?.get(adv.id);
  if(!item||item===flow.item||!copyAdv||copyAdv===adv||copyAdv.actor!==copy||
     copyAdv.constructor.typeName!=="Trait"||typeof copyAdv.apply!=="function")
    fail("Detached native Trait advancement unavailable");
  if(!identical(sorted(chosen(copyAdv)),sorted(chosen(adv))))fail("Native Trait clone changed existing choices");
  return copyAdv;
}
async function initialize(adv,level,apply){
  const before=chosen(adv);
  // Same initial call as AdvancementManager.render for a manual V2 flow.
  await apply(level,{}, {initial:true});
  const after=chosen(adv);
  if(before.some(k=>!after.includes(k)))fail("Native Trait initialization changed prior choices");
  return {before:sorted(before),initial:sorted(after.filter(k=>!before.includes(k)))};
}
export async function inspectNativeTrait(flow,version){
  const adv=copyOf(flow,version);
  const {before,initial}=await initialize(adv,flow.level,adv.apply.bind(adv));
  const next=await offered(adv);
  // The slot count is diagnostic only. Native availableChoices is the authority
  // on the next key; an exhausted/replacement slot may make a count ambiguous.
  const unfulfilled=await adv.unfulfilledChoices();
  if(!Array.isArray(unfulfilled?.available)||unfulfilled.available.some(a=>typeof a.choices?.asSet!=="function"))
    fail("Native Trait slot diagnostics unavailable");
  const counts=unfulfilled.available.map(a=>keys(a.choices.asSet()).length);
  return {before,initial,options:next.keys,label:next.label,
    count:next.keys.length===0?0:counts.length&&counts.every(n=>n>0)?counts.length:null,
    remaining_slots:counts.length};
}
export async function replayNativeTrait(adv,level,answer,apply=adv.apply.bind(adv),{allowIncomplete=false,canContinue=()=>true}={}){
  if(!answer||!Array.isArray(answer.chosen))fail("chosen must be an array of native option keys");
  const requested=keys(answer.chosen);
  const check=()=>{if(!canContinue())fail("Native Trait replay context changed");};
  check();
  const {before,initial}=await initialize(adv,level,apply);
  check();
  const manual=[],observed=[];
  for(const key of requested){
    if(before.includes(key))fail("A prior Trait choice cannot be selected again");
    // Older clients may include the deterministic choices applied by the UI
    // initializer. Acknowledge only exact observed initial choices.
    if(initial.includes(key))continue;
    const next=await offered(adv);
    check();
    if(!next.keys.includes(key))fail("Trait key is not offered by the current native flow: "+key);
    const prior=chosen(adv);
    // Same call as TraitFlow._handleForm. Do not send a batched chosen array:
    // subsequent native options can differ after the actor's state changes.
    await apply(level,{key});
    check();
    const after=chosen(adv);
    if(!identical(sorted(after),sorted([...prior,key])))fail("Native Trait did not retain the exact selection");
    manual.push(key);observed.push({key,options:next.keys});
  }
  const next=await offered(adv);
  check();
  if(next.keys.length&&!allowIncomplete)fail("Native Trait choices remain; explicit selection required");
  return {before,initial,manual,observed,final:sorted(chosen(adv)),...(next.keys.length?{pending:next}:{})};
}
export async function previewNativeTrait(flow,answer,version,options){
  const adv=copyOf(flow,version);
  return replayNativeTrait(adv,flow.level,answer,adv.apply.bind(adv),options);
}
// Install a single-use adapter only on the manager clone's advancement. Its
// native #forward captures the before-Item state before invoking this function.
// The existing native completion and database boundary remain authoritative.
export function installNativeTraitReplay({manager,step,answer,expected,version,canContinue,onFailure,onObserved}){
  const flow=step.flow,adv=assertFlow(flow,version);
  // dnd5e may re-instantiate granted items and their advancements between steps: compare the
  // manager step and the actor clone, not object identity of the item or advancement.
  if(manager.actor===manager.clone)fail("Native Trait manager has no detached clone");
  if(manager.step!==step)fail("Native Trait manager step changed");
  if(adv.actor!==manager.clone)fail("Native Trait advancement is not on the manager clone");
  if(expected?.pending)fail("Incomplete native Trait replay cannot be installed");
  const original=adv.apply,descriptor=Object.getOwnPropertyDescriptor(adv,"apply");
  const restore=()=>descriptor?Object.defineProperty(adv,"apply",descriptor):delete adv.apply;
  Object.defineProperty(adv,"apply",{configurable:true,writable:true,value:async (level,data,options)=>{
    restore();
    try{
      if(!canContinue()||manager.step!==step||adv.actor!==manager.clone||level!==flow.level||
         options?.automatic!==true||!identical(data,answer))fail("Native Trait replay context changed");
      const actual=await replayNativeTrait(adv,level,answer,original.bind(adv),{canContinue:()=>canContinue()&&manager.step===step&&adv.actor===manager.clone});
      if(!canContinue()||!identical(actual,expected))fail("Native Trait options or decisions changed since detached preview");
      onObserved();
    }catch(error){
      onFailure(error);
      throw new adv.constructor.ERROR(error.message);
    }
  }});
  return restore;
}
