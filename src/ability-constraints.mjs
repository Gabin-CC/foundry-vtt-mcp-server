// Bounded reverse search for a proposed D&D 2024 ability progression.
// Exact historical replay and complete character legality are separate claims.
import { PRIMARY } from "./actor-multiclass.mjs";
export const ABIL=["str","dex","con","int","wis","cha"];
const own=(o,k)=>Object.hasOwn(o,k);
const scores=x=>Object.fromEntries(ABIL.map(k=>[k,x[k]]));
const valid=(x,min,max)=>x&&ABIL.every(k=>Number.isInteger(x[k])&&x[k]>=min&&x[k]<=max);
const cost={8:0,9:1,10:2,11:3,12:4,13:5,14:7,15:9};
const equal=(a,b)=>ABIL.every(k=>a[k]===b[k]);
const array=[8,10,12,13,14,15];
export function creationMethod(b){
  if(!valid(b,3,18))return null;
  if(Object.values(scores(b)).sort((a,b)=>a-b).every((v,i)=>v===array[i]))return "standard_array";
  if(ABIL.every(k=>own(cost,b[k]))&&ABIL.reduce((n,k)=>n+cost[b[k]],0)<=27)return "point_buy";
  return "possible_rolled_scores";
}
function* allocations(points,cap,allowed,at=0,out={}){
  if(at===allowed.length){if(points===0)yield {...out};return;}
  const k=allowed[at];
  for(let n=0;n<=Math.min(points,cap);n++){
    if(n)out[k]=n;else delete out[k];
    yield* allocations(points-n,cap,allowed,at+1,out);
  }
  delete out[k];
}
function allocationOk(a,s){
  return a&&typeof a==="object"&&!Array.isArray(a)&&Object.entries(a).every(([k,v])=>s.allowed.includes(k)&&Number.isInteger(v)&&v>0&&v<=s.cap)
    &&Object.values(a).reduce((n,v)=>n+v,0)===s.points;
}
function before(after,delta){
  const b=scores(after);for(const [k,v] of Object.entries(delta))b[k]-=v;
  return valid(b,3,20)?b:null;
}
function prereq(f,at,ctx,knownSaves,chosen){
  if(at.level<f.minLevel)return false;
  if((f.groups||[]).some(g=>!g.some(k=>at.before[k]>=13)))return false;
  if(f.spellcasting&&!ctx.spellcasting)return false;
  if(f.shield&&!ctx.shield)return false;
  if(f.resilient&&(knownSaves.has(chosen)||(f.allowedSaves&&!f.allowedSaves.includes(chosen))))return false;
  return true;
}
function validateForward(solution,input){
  let b=scores(solution.base),used=new Set(),saves=new Set(input.initialSaves||[]);
  const trace=[],slots=new Map(input.slots.map(s=>[s.key,s]));
  const origin=input.origin;
  const orig=solution.choices[origin.key];
  if(!allocationOk(orig,origin))return null;
  for(const [k,v] of Object.entries(orig))b[k]+=v;
  if(!valid(b,3,20))return null;
  let idx=0;
  for(const [i,id] of input.order.entries()){
    const level=i+1,ctx=input.contexts[i];
    if(ctx.newClass&&level>1){
      for(const cls of ctx.classes){
        if(!PRIMARY[cls]||PRIMARY[cls].some(group=>!group.some(k=>b[k]>=13)))return null;
      }
    }
    while(idx<input.slots.length&&input.slots[idx].level===level){
      const s=input.slots[idx++],selected=solution.choices[s.key],old=scores(b);
      if(selected?.feat){
        const f=input.feats.find(f=>f.uuid===selected.feat);
        if(!f||used.has(f.uuid)||!s.allowFeat)return null;
        const delta=solution.choices[f.asiKey];
        if(!allocationOk(delta,{allowed:f.allowed,cap:1,points:1}))return null;
        const chosen=Object.keys(delta)[0];
        if(!prereq(f,{level,before:old},ctx,saves,chosen))return null;
        if(f.resilient){
          if(!f.saveKey||solution.choices[f.saveKey]?.[0]!=="saves:"+chosen)return null;
          saves.add(chosen);
        }
        used.add(f.uuid);
        b[chosen]++;
      }else{
        if(!allocationOk(selected,s))return null;
        for(const [k,v] of Object.entries(selected))b[k]+=v;
      }
      if(!valid(b,3,20))return null;
      trace.push({level,classe:id,key:s.key,before:old,after:scores(b),choice:selected});
    }
  }
  return idx===input.slots.length&&used.size===input.feats.length&&equal(b,input.final)
    ?{...solution,trace,final:scores(b),saves:[...saves].sort()}:null;
}
/**
 * Input slots come from exact, verified class advancements, ordered by
 * character level; origin and feat increases come from exact origin/feat
 * definitions. The adapter verifies prerequisite evidence separately.
 * Stop on the second valid solution (multiple), or report an incomplete
 * search rather than claim impossibility after a budget is exhausted.
 */
export function solveAbilityConstraints(input,{maxNodes=200000,maxSolutions=2}={}){
  if(!valid(input.final,3,20))return {status:"incompatible",reason:"final_scores_outside_supported_range",solutions:[],exhaustive:true,visited:0};
  if(input.base&&!valid(input.base,3,18))throw Error("Invalid explicit pre-origin ability scores.");
  const methods=["any","point_buy","standard_array","possible_rolled_scores"];
  if(!methods.includes(input.method||"any"))throw Error("Unsupported ability generation method.");
  if(!Number.isInteger(maxNodes)||maxNodes<1||!Number.isInteger(maxSolutions)||maxSolutions<2)throw Error("Invalid solver limits.");
  const validSpec=s=>s&&typeof s.key==="string"&&s.key.length&&Number.isInteger(s.points)&&s.points>=1&&s.points<=3&&Number.isInteger(s.cap)&&s.cap>=1&&s.cap<=2&&Array.isArray(s.allowed)&&s.allowed.length&&new Set(s.allowed).size===s.allowed.length&&s.allowed.every(k=>ABIL.includes(k));
  if(!validSpec(input.origin)||input.origin.points!==3||!Array.isArray(input.order)||input.order.length<1||input.order.length>20||
    !Array.isArray(input.contexts)||input.contexts.length!==input.order.length||!Array.isArray(input.slots)||!Array.isArray(input.feats)||
    input.slots.some(s=>!validSpec(s)||s.points!==2||!Number.isInteger(s.level)||s.level<4||s.level>input.order.length)||
    input.slots.some((s,i)=>i>0&&s.level<input.slots[i-1].level)||
    input.feats.some(f=>!f.uuid||!f.asiKey||!Array.isArray(f.allowed)||!f.allowed.length||f.allowed.some(k=>!ABIL.includes(k))))
    throw Error("Invalid or unsupported progression constraint model.");
  const keys=[input.origin.key,...input.slots.map(s=>s.key),...input.feats.flatMap(f=>[f.asiKey,...(f.saveKey?[f.saveKey]:[])])];
  if(new Set(keys).size!==keys.length||new Set(input.feats.map(f=>f.uuid)).size!==input.feats.length)
    return {status:"unsupported",reason:"colliding_advancement_keys_or_repeatable_feat",solutions:[],exhaustive:false,visited:0};
  if(input.feats.length>input.slots.filter(s=>s.allowFeat).length)
    return {status:"incompatible",reason:"more_required_general_feats_than_slots",solutions:[],exhaustive:true,visited:0};
  const fixed=input.fixed||{};
  if(Object.keys(fixed).some(k=>!keys.includes(k)))throw Error("Unknown fixed ability choice.");
  let visited=0,budget=false,solutions=[],seen=new Set();
  const stopped=()=>budget||solutions.length>=maxSolutions;
  function tick(){if(++visited>maxNodes){budget=true;return false;}return true;}
  function dfs(i,after,remaining,choices){
    if(stopped()||!tick())return;
    if(i<0){
      if(remaining.length)return;
      const o=input.origin,opts=own(fixed,o.key)?[fixed[o.key]]:allocations(o.points,o.cap,o.allowed);
      for(const a of opts){
        if(stopped()||!tick())return;
        if(!allocationOk(a,o))continue;
        const base=before(after,a);
        if(!base||!valid(base,3,18)||(input.base&&!equal(base,input.base)))continue;
        const method=creationMethod(base),required=input.method||"any";
        if(required!=="any"&&required!==method&&!(required==="possible_rolled_scores"&&method)&&!(required==="point_buy"&&method==="standard_array"))continue;
        // A standard array also counts as point buy when it fits the budget.
        const candidate=validateForward({base,method,choices:{...choices,[o.key]:a}},input);
        if(candidate){
          const k=JSON.stringify(candidate.choices)+JSON.stringify(candidate.base);
          if(!seen.has(k)){seen.add(k);solutions.push(candidate);}
        }
      }
      return;
    }
    const s=input.slots[i];
    if(remaining.length>input.slots.slice(0,i+1).filter(x=>x.allowFeat).length)return;
    const locked=own(fixed,s.key)?fixed[s.key]:null;
    if(!locked?.feat){
      const opts=locked?[locked]:allocations(s.points,s.cap,s.allowed);
      for(const a of opts){
        if(stopped()||!tick())return;
        if(!allocationOk(a,s))continue;
        const b=before(after,a);
        if(b)dfs(i-1,b,remaining,{...choices,[s.key]:a});
      }
    }
    if(!s.allowFeat||locked&&!locked.feat)return;
    for(const f of remaining){
      if(locked?.feat&&locked.feat!==f.uuid)continue;
      if(s.level<f.minLevel)continue;
      const opts=own(fixed,f.asiKey)?[fixed[f.asiKey]]:f.allowed.map(k=>({[k]:1}));
      for(const a of opts){
        if(stopped()||!tick())return;
        if(!allocationOk(a,{points:1,cap:1,allowed:f.allowed}))continue;
        const k=Object.keys(a)[0],b=before(after,a);
        if(!b)continue;
        const sav=f.resilient?["saves:"+k]:null;
        if(sav&&own(fixed,f.saveKey)&&(fixed[f.saveKey]?.length!==1||fixed[f.saveKey][0]!==sav[0]))continue;
        dfs(i-1,b,remaining.filter(x=>x!==f),{...choices,[s.key]:{feat:f.uuid},[f.asiKey]:a,...(sav?{[f.saveKey]:sav}:{})});
      }
    }
  }
  dfs(input.slots.length-1,scores(input.final),input.feats,{});
  const exhaustive=!budget&&solutions.length<maxSolutions;
  return {status:solutions.length>=2?"multiple":budget?"search_incomplete":solutions.length===1?"unique":"incompatible",
    reason:budget?"node_budget_exhausted":solutions.length?null:"no_solution_under_declared_constraints",
    solutions,exhaustive,visited,scope:"ability_scores_and_supported_feat_acquisition_only",historical_order_certified:false};
}
