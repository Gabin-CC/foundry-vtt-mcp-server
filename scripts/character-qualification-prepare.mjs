// Offline deterministic compiler. No browser, world, MCP, or invented decisions.
import {fixtureName,validate,selectedKeys,pathCheckpointCount} from "./character-qualification-stream.mjs";
import {CLASSES} from "./character-qualification-core.mjs";
const obj=x=>x&&typeof x==="object"&&!Array.isArray(x);
const copy=structuredClone;
function interpolate(v,values){
  if(typeof v==="string")return v.replace(/\$\{([a-zA-Z0-9_]+)\}/g,(_,k)=>{
    if(!Object.hasOwn(values,k)||!["string","number"].includes(typeof values[k]))throw Error("Missing UI macro value: "+k);
    return String(values[k]);
  });
  if(Array.isArray(v))return v.map(x=>interpolate(x,values));
  if(obj(v))return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,interpolate(x,values)]));
  return v;
}
function actions(rows,macros,vars){
  if(!Array.isArray(rows)||!rows.length)throw Error("Explicit UI actions or macro calls required");
  return rows.flatMap(row=>{
    if(!row?.macro)return [interpolate(row,vars)];
    if(!Array.isArray(macros[row.macro])||!macros[row.macro].length||row.with!==undefined&&!obj(row.with)||
      Object.keys(row.with??{}).some(k=>Object.hasOwn(vars,k)))throw Error("Unknown macro or reserved parameter");
    return macros[row.macro].map(a=>interpolate(a,{...row.with,...vars}));
  });
}
function tail(entry,steps){
  if(entry.spellbook!==undefined){if(!obj(entry.spellbook))throw Error("Spellbook choices must be explicit");steps.push({tool:"complete_actor",args:{choices:copy(entry.spellbook)}});}
  if(entry.acquire!==undefined){if(!Array.isArray(entry.acquire))throw Error("Explicit acquisition list required");for(const uuid of entry.acquire)steps.push({tool:"give_loot",args:{compendium_items:[{uuid,quantity:1}]}});}
  if(entry.edit!==undefined){if(!obj(entry.edit))throw Error("Explicit edit maps required");steps.push({tool:"edit_actor",args:copy(entry.edit)});}
}
export function compilePrivatePlan(plan){
  if(plan?.format!=="character-stream-input-v1"||!obj(plan.manifest)||!Array.isArray(plan.paths)||!obj(plan.macros??{})||
     plan.paths.length!==selectedKeys(plan.manifest).length||new Set(plan.paths.map(p=>p.key)).size!==selectedKeys(plan.manifest).length)throw Error("Incomplete private plan");
  const m={...copy(plan.manifest),version:2,paths:[]};
  for(const key of selectedKeys(m)){
    const p=plan.paths.find(x=>x.key===key),cls=CLASSES.includes(key);
    if(!p||!obj(p.build)||!Array.isArray(p.levels)||p.levels.length!==pathCheckpointCount(m,key))throw Error("Missing class or historical scenario plan");
    const levels=[];
    for(const [i,l] of p.levels.entries()){
      const steps=[];
      // A qualification input must never silently discard the companion
      // choices. Only the reviewed existing-Wizard next-level path is in scope.
      if(Object.hasOwn(p.build,"learn_spells")||
         Object.hasOwn(l,"learn_spells")&&(!cls||key!=="wizard"||i===0))
        throw Error("Wizard learning requires an existing next-level checkpoint");
      if(i===0){
        const {level=1,choices,...build}=p.build;
        if(!obj(choices??l.choices)||!obj(l.choices??choices))throw Error("Explicit build choices required");
        const extra=l.choices??{};
        if(Object.keys(extra).some(k=>Object.hasOwn(choices??{},k)))throw Error("Conflicting build choice keys");
        steps.push({tool:"build_actor",args:{...copy(build),level,choices:{...copy(choices??{}),...copy(extra)}}});
      }else{
        if(!obj(l.choices))throw Error("Explicit next-level choices required");
        steps.push({tool:"progress_actor",args:{item:p.build.class_source,level:l.level,choices:copy(l.choices),hp:l.hp??p.build.hp,
          ...(Object.hasOwn(l,"learn_spells")?{learn_spells:copy(l.learn_spells)}:{})}});
      }
      if(!cls){
        if(!Array.isArray(l.progressions??[]))throw Error("Historical progression plan must be explicit");
        for(const v of l.progressions??[]){
          if(Object.hasOwn(v,"learn_spells"))throw Error("Historical Wizard learning checkpoint not qualified");
          if(!obj(v.choices))throw Error("Explicit historical class choices required");
          const args={choices:copy(v.choices),hp:v.hp??p.build.hp};
          if(v.class_source)args.class_source=v.class_source;else{args.item=v.item_source;args.level=v.level;}
          steps.push({tool:"progress_actor",args});tail(v,steps);
        }
      }
      tail(l,steps);
      levels.push({level:l.level,scenario:copy(l.scenario),mcp:steps,ui:actions(l.ui,plan.macros??{},
        {fixture:fixtureName(m,key,"ui"),level:l.level,key,class_source:p.build.class_source,species_source:p.build.species_source,background_source:p.build.background_source})});
    }
    m.paths.push({key,history:p.history??null,levels});
  }
  return validate(m);
}
