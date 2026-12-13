import {CLASSES,ID,ABILITIES,SKILLS,checkRow,documents} from "./character-qualification-core.mjs";
import {createHash} from "node:crypto";
import {isDeepStrictEqual as equal} from "node:util";
import {comparePersistentCharacterEvidence} from "./character-qualification-persistent.mjs";
import {mutationNeedsReconciliation} from "../src/mutation-outcome.mjs";
export const hash=v=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
export const keys=[...CLASSES,...Array.from({length:8},(_,i)=>"R"+String(i+1).padStart(2,"0"))];
const obj=v=>v&&typeof v==="object"&&!Array.isArray(v);
const UUID=/^Compendium\.[^.]+\.[^.]+\.Item\.[A-Za-z0-9]{16}$/;
const allowed=new Set(["build_actor","progress_actor","complete_actor","edit_actor","give_loot"]);
export function template(){
  return {version:2,candidate_sha:null,checkout_sha:null,world_id:null,title:"[MCP TEST] Character qualification",origin:"http://127.0.0.1:30001",ui_user_id:null,mcp_user_id:null,catalogue_revision:null,run_id:null,approved_items:[],paths:keys.map(key=>({key,history:null,levels:Array.from({length:CLASSES.includes(key)?20:1},(_,i)=>({level:CLASSES.includes(key)?i+1:null,scenario:null,ui:[],mcp:[]}))}))};
}
export function selectedKeys(m){
  if(m.selected_paths===undefined)return keys;
  if(!Array.isArray(m.selected_paths)||!m.selected_paths.length||m.selected_paths.some(k=>!keys.includes(k))||new Set(m.selected_paths).size!==m.selected_paths.length||!equal(m.selected_paths,keys.filter(k=>m.selected_paths.includes(k))))throw Error("Invalid explicit path selection");
  return m.selected_paths;
}
export function pathCheckpointCount(m,key){
  const limits=m.level_limits??{};
  const selected=selectedKeys(m);
  if(!obj(limits)||Object.entries(limits).some(([k,n])=>!selected.includes(k)||!CLASSES.includes(k)||!Number.isInteger(n)||n<1||n>20))
    throw Error("Invalid explicit class checkpoint limit");
  return CLASSES.includes(key)?limits[key]??20:1;
}
export function qualificationSourceMode(m){
  const mode=m.source_mode??"certified";
  if(!["certified","native-declared"].includes(mode)||mode==="certified"&&!m.catalogue_revision||
    mode==="native-declared"&&m.catalogue_revision!==null&&(typeof m.catalogue_revision!=="string"||!m.catalogue_revision))
    throw Error("Explicit qualification source policy required");
  return mode;
}
export function fixtureName(m,key,side){return "[MCP TEST] "+m.run_id+" "+key+" "+side;}
export function validate(m){
  if(m?.version!==2||!(/^[a-z0-9-]{8,32}$/.test(m.run_id??""))||!(/^[a-f0-9]{40}$/.test(m.candidate_sha??""))||!(/^[a-f0-9]{40}$/.test(m.checkout_sha??""))||
     !m.world_id||!m.title?.startsWith("[MCP TEST] ")||!/^http:\/\/127\.0\.0\.1:[1-9]\d{1,4}$/.test(m.origin??"")||new URL(m.origin).port==="30000"||
     !ID.test(m.ui_user_id??"")||!ID.test(m.mcp_user_id??"")||m.ui_user_id===m.mcp_user_id||
     !Array.isArray(m.approved_items)||m.approved_items.some(u=>!UUID.test(u))||new Set(m.approved_items).size!==m.approved_items.length||!Array.isArray(m.paths)||!equal(m.paths.map(p=>p.key),selectedKeys(m)))throw Error("Invalid private qualification manifest");
  qualificationSourceMode(m);
  const historical=new Set();
  for(const p of m.paths){
    const cls=CLASSES.includes(p.key);
    if(!Array.isArray(p.levels)||p.levels.length!==pathCheckpointCount(m,p.key))throw Error("Invalid path cardinality");
    if(!cls){if(!ID.test(p.history?.actor_id??"")||historical.has(p.history.actor_id)||!Array.isArray(p.history.evidence)||!p.history.evidence.length)throw Error("Missing distinct historical evidence");historical.add(p.history.actor_id);}
    for(const [i,l] of p.levels.entries()){
      if(!Number.isInteger(l.level)||l.level<1||l.level>20||cls&&l.level!==i+1||
        !obj(l.scenario?.decisions)||!Array.isArray(l.scenario.decisions.advancements)||!l.scenario.decisions.advancements.length||!Array.isArray(l.scenario.spells)||!Array.isArray(l.scenario.equipment)||
        !Array.isArray(l.ui)||!l.ui.length||!Array.isArray(l.mcp)||!l.mcp.length)throw Error("Missing declared checkpoint inputs");
      for(const a of l.ui){
        if(!["click","dblclick","fill","select","check","uncheck","drag","wait","wait_hidden"].includes(a.action)||typeof a.selector!=="string"||!a.selector||
          a.action==="drag"&&typeof a.to!=="string")throw Error("Invalid UI action");
      }
      for(const [j,c] of l.mcp.entries()){
        if(!allowed.has(c.tool)||!obj(c.args)||Object.keys(c.args).some(k=>["operation_id","apply","actor","name","choices_from","folder"].includes(k)))throw Error("Invalid public tool plan");
        if(c.tool==="build_actor"&&(i!==0||j!==0||!Number.isInteger(c.args.level)||c.args.level<1||c.args.level>l.level||cls&&c.args.level!==1||
          !["class_source","species_source","background_source"].every(k=>UUID.test(c.args[k]??""))))throw Error("Build must start with exact declared origin sources");
        if(Object.hasOwn(c.args,"learn_spells")){
          const refs=c.args.learn_spells;
          if(c.tool!=="progress_actor"||!cls||p.key!=="wizard"||i===0||
             !Array.isArray(refs)||refs.length!==2||refs.some(u=>typeof u!=="string"||!UUID.test(u))||
             new Set(refs).size!==2)
            throw Error("Wizard learning qualification requires two explicit exact spell sources at a next-level checkpoint");
        }
        if(c.tool==="progress_actor"){
          const owned=UUID.test(c.args.item??""),fresh=UUID.test(c.args.class_source??"");
          if(owned===fresh||owned&&(!Number.isInteger(c.args.level)||c.args.level<2||c.args.level>20)||fresh&&c.args.level!==undefined||
             cls&&(i===0||!owned||c.args.level!==l.level||c.args.item!==p.levels[0].mcp[0].args.class_source))throw Error("Class progress must use an exact declared source and one next level");
        }
        if(c.tool==="give_loot"){
          const item=c.args.compendium_items?.[0];
          if(Object.keys(c.args).some(k=>k!=="compendium_items")||!Array.isArray(c.args.compendium_items)||c.args.compendium_items.length!==1||
             !m.approved_items.includes(item?.uuid)||Object.keys(item).some(k=>!["uuid","quantity"].includes(k))||item.quantity!==undefined&&item.quantity!==1)
            throw Error("Gear must be one explicitly approved exact source");
        }
        if(c.tool==="edit_actor")for(const k of ["equipment","prepared_spells","quantities"])if(c.args[k]&&Object.keys(c.args[k]).some(u=>!UUID.test(u)))throw Error("Exact edit source required");
      }
      const progress=l.mcp.filter(c=>c.tool==="progress_actor");
      if(i===0&&l.mcp[0].tool!=="build_actor"||cls&&i>0&&progress.length!==1||cls&&i===0&&progress.length||
         !cls&&l.mcp[0].args.level+progress.length!==l.level)throw Error("Missing or repeated advancement");
    }
  }
  return m;
}
export function assertReceipt(response,value,id){
  const receipt=response?._meta?.["foundry/operation"];
  if(response?.isError||receipt?.id!==id||receipt.status!=="acknowledged"||Object.hasOwn(receipt,"scope")||mutationNeedsReconciliation(value)||
    value?.status!=="committed"||value?.actor?.partial||value?.native_completion?.requires_reconciliation!==false)
    throw Error("Mutation not proven acknowledged; stop and reconcile");
}
// Only native-capable reads and explicit previews can carry a boot-only receipt.
// Warm reads may have no receipt. A parent-only give_loot preview is not native
// readiness. A boot acknowledgement proves no absence of server writes.
const nativeReadTools=new Set(["actor_sheet","validate_actor","compare_actors"]);
const nativePreviewTools=new Set(["build_actor","progress_actor","complete_actor","edit_actor"]);
export function assertReadReceipt(response,value,{tool,args,id}){
  if(response?.isError||mutationNeedsReconciliation(value))throw Error("Read or preview outcome requires reconciliation");
  const metadata=response?._meta;
  if(!metadata||!Object.hasOwn(metadata,"foundry/operation"))return null;
  const receipt=metadata["foundry/operation"];
  const allowed=nativeReadTools.has(tool)||nativePreviewTools.has(tool)&&args?.apply===false;
  if(!allowed||!obj(receipt)||Object.keys(receipt).length!==3||
     receipt.scope!=="native_boot"||receipt.status!=="acknowledged"||receipt.id!==id||args?.operation_id!==id||
     typeof id!=="string"||!/^[A-Za-z0-9][A-Za-z0-9_.-]{7,127}$/.test(id))
    throw Error("Unexpected or uncertain read receipt; stop and reconcile");
  return receipt;
}
const finite=x=>typeof x==="number"&&Number.isFinite(x);
export function completePrepared(p){
  return p&&["level","prof","hp_max","ac","initiative"].every(k=>finite(p[k]))&&
    ABILITIES.every(k=>["value","mod","save"].every(f=>finite(p.abilities?.[k]?.[f]))&&typeof p.abilities[k].save_proficient==="boolean")&&
    SKILLS.every(k=>["total","passive","proficient"].every(f=>finite(p.skills?.[k]?.[f])))&&
    Array.isArray(p.classes)&&p.classes.length>0&&p.classes.every(c=>typeof c.identifier==="string"&&finite(c.levels))&&
    Array.isArray(p.slots)&&p.slots.every(s=>typeof s.key==="string"&&finite(s.max))&&
    Array.isArray(p.resources)&&p.resources.every(s=>typeof s.key==="string"&&finite(s.max))&&
    Array.isArray(p.item_uses)&&p.item_uses.length>0&&p.item_uses.every(s=>typeof s.uuid==="string"&&(s.uses===null||finite(s.uses))&&Array.isArray(s.activities)&&s.activities.every(finite))&&
    (p.spellcasting===null||Array.isArray(p.spellcasting)&&p.spellcasting.every(s=>typeof s.identifier==="string"&&finite(s.dc)&&finite(s.attack)&&(s.prepared===null||finite(s.prepared?.max)&&finite(s.prepared?.value))))&&
    Array.isArray(p.weapon_proficiencies?.value)&&Array.isArray(p.weapon_proficiencies?.mastery)&&obj(p.movement)&&obj(p.defenses)&&obj(p.currency);
}
// Prepared spell affiliation is a separate native-browser observation.
 // Old noncaster captures without spells remain compatible. Caster captures
 // cannot pass with an omitted per-item prepared model or substituted row.
export function compareNativePreparedSpells(actual,reference){
  const nullableString=v=>v===null||typeof v==="string";
  const validLevel=v=>Number.isInteger(v)&&v>=0&&v<=9;
  const rawKeys=["uuid","level","prepared","method","source_item","source_target","ability","grant_origin","grant_root","cached_for"];
  const preparedKeys=["raw","class_identifier","counts_prepared","source_item","source_target","ability","level","prepared","method"];
  const targetValid=p=>nullableString(p.source_item)&&(p.source_item?UUID.test(p.source_target??""):p.source_target===null);
  const exactKeys=(v,keys)=>obj(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
  const rawValid=p=>exactKeys(p,rawKeys)&&UUID.test(p.uuid??"")&&validLevel(p.level)&&
    Number.isInteger(p.prepared)&&typeof p.method==="string"&&
    targetValid(p)&&["ability","grant_origin","grant_root","cached_for"].every(k=>nullableString(p[k]));
  // Canonical key order only; preserve all values and multiplicity.
  const rawRow=p=>rawKeys.map(k=>p[k]);
  const valid=c=>{
    if(!Array.isArray(c?.spells)||!c.spells.every(rawValid))return false;
    if(!c.spells.length)return c.prepared_spells===undefined||Array.isArray(c.prepared_spells)&&!c.prepared_spells.length;
    return Array.isArray(c.prepared_spells)&&c.prepared_spells.length===c.spells.length&&
      c.prepared_spells.every(p=>exactKeys(p,preparedKeys)&&rawValid(p.raw)&&typeof p.class_identifier==="string"&&
        typeof p.counts_prepared==="boolean"&&validLevel(p.level)&&Number.isInteger(p.prepared)&&
        typeof p.method==="string"&&targetValid(p)&&nullableString(p.ability))&&
      equal(c.prepared_spells.map(p=>JSON.stringify(rawRow(p.raw))).sort(),c.spells.map(p=>JSON.stringify(rawRow(p))).sort());
  };
  if(!valid(actual)||!valid(reference))return {status:"BLOCKED",reasons:["missing_native_prepared_spell_affiliation"]};
  const rows=c=>(c.prepared_spells??[]).map(p=>JSON.stringify([rawRow(p.raw),...preparedKeys.slice(1).map(k=>p[k])])).sort();
  return equal(rows(actual),rows(reference))?{status:"PASS",reasons:[]}:
    {status:"FAIL",reasons:["native_prepared_spell_affiliation_differ"]};
}
export function verifyCheckpoint(row,input){
  // The target's prepared browser observation supplements, not replaces, the public MCP comparison.
  const a=input.actualOracle,b=input.referenceOracle;
  if(!a||!b||a.actor_id!==row.target_id||b.actor_id!==row.reference_id||a.actor_id===b.actor_id||
    a.world_id!==input.worldId||b.world_id!==input.worldId||a.core!=="14.371"||b.core!=="14.371"||a.system!=="6.1.0"||b.system!=="6.1.0")
    return {key:row.key,status:"BLOCKED",reasons:["missing_or_wrong_native_capture"]};
  if(!completePrepared(a.prepared)||!completePrepared(b.prepared)||b.method!=="automated-native-ui"||a.method!=="native-browser-observation")return {key:row.key,status:"BLOCKED",reasons:["incomplete_or_misattributed_prepared_state"]};
  const sheet=input.sheet;
  if(sheet?.engine!=="native"||sheet._id!==row.target_id||sheet.pv_max_source!=="dnd5e"||sheet.niveau!==a.prepared.level||sheet.pv?.max!==a.prepared.hp_max||sheet.ca!==a.prepared.ac||sheet.bonus_maitrise!==a.prepared.prof)
    return {key:row.key,status:"FAIL",reasons:["public_sheet_mismatch"]};
  if(a.prepared.level!==input.level||b.prepared.level!==input.level)return {key:row.key,status:"FAIL",reasons:["checkpoint_level_mismatch"]};
  const base=checkRow({...row,oracle:b},{actual:a.prepared,reference:b.prepared,actualDocs:input.actualDocs,referenceDocs:input.referenceDocs,audit:input.audit,comparison:input.comparison,unchanged:input.unchanged,historyDocs:input.historyDocs,historyObserved:input.historyObserved});
  const persisted=comparePersistentCharacterEvidence(input.actualPersistent,input.referencePersistent);
  const spellBindings=compareNativePreparedSpells(a,b);
  const statuses=[base.status,persisted.status,spellBindings.status];
  return {...base,status:statuses.includes("FAIL")?"FAIL":statuses.includes("BLOCKED")?"BLOCKED":"PASS",
    reasons:[...base.reasons,...persisted.reasons,...spellBindings.reasons],persistent_parity:persisted.status,
    prepared_spell_affiliation_parity:spellBindings.status};
}
export function canonical(raw,catalogue,sources,options){
  return documents(raw,catalogue,sources,options);
}
export function assertZeroPreviewWrites(preview){
  const o=preview?.native_completion;
  if(o?.database_calls!==0||o.requires_reconciliation!==false)
    throw Error("Native preview zero-write observer unavailable");
}
