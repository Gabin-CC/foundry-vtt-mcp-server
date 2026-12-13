#!/usr/bin/env node
// Real-browser qualification, no mocks, no fallback, no resume after uncertainty.
import {readFile,stat,mkdir,open} from "node:fs/promises";
import {resolve,join} from "node:path";
import {inspectQualificationNamespace} from "./character-qualification-network.mjs";
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
import {isDeepStrictEqual as equal} from "node:util";
import {template,validate,fixtureName,hash,assertReceipt,assertReadReceipt,verifyCheckpoint,canonical,keys,qualificationSourceMode,assertZeroPreviewWrites} from "./character-qualification-stream.mjs";
import {CLASSES,ID,qualificationSourceUuids} from "./character-qualification-core.mjs";
import {persistentCharacterEvidence} from "./character-qualification-persistent.mjs";
import {assertTestWorld,parseFoundryAuth,protectSessionDocuments} from "./integration-guard.mjs";
import {installQualificationSocket} from "../native-client/qualification-boundary.mjs";
const args=process.argv.slice(2);
if(args.length===1&&args[0]==="--template"){console.log(JSON.stringify(template(),null,2));process.exit(0);}
if(args.length!==4||args[0]!=="--manifest"||args[2]!=="--evidence")throw Error("Use --manifest <private JSON> --evidence <new private directory>");
async function privateFile(f){if((await stat(f)).mode&0o077)throw Error("Private file required");return JSON.parse(await readFile(f,"utf8"));}
const m=validate(await privateFile(args[1]));
const sourceMode=qualificationSourceMode(m);
const oldCandidate="b03f0c01bc4c4e02bd7e0b63e6f0948a6eda24b7";
const recenteredBase="cd55631c90d6c5dedc67c08b800dbe952681ff90";
if(m.candidate_sha!==oldCandidate&&m.candidate_sha!==m.checkout_sha||sourceMode==="native-declared"&&m.candidate_sha===oldCandidate)
  throw Error("Exact operator-pinned recentered candidate required");
if((process.env.FOUNDRY_NATIVE_SOURCE_MODE??"certified")!==sourceMode)throw Error("Server and manifest source modes differ");
for(const p of m.paths){const choices=p.levels[0].mcp[0].args.choices;if(!choices||!Object.hasOwn(choices,"equipment:class")||!Object.hasOwn(choices,"equipment:background"))throw Error("Explicit native class/background equipment decisions required");}
const git=(...a)=>execFileSync("git",a,{encoding:"utf8"}).trim();
if(git("rev-parse","HEAD")!==m.checkout_sha||git("status","--porcelain","--untracked-files=no"))throw Error("Wrong or dirty checkout");
git("merge-base","--is-ancestor",m.candidate_sha,m.checkout_sha);
if(m.candidate_sha!==oldCandidate)git("merge-base","--is-ancestor",recenteredBase,m.checkout_sha);
if(process.env.FOUNDRY_URL!==m.origin||process.env.FOUNDRY_TEST_WORLD_ID!==m.world_id||process.env.FOUNDRY_TEST_WORLD_TITLE!==m.title||
   process.env.FOUNDRY_TEST_WRITE!=="yes"||process.env.FOUNDRY_TEST_CONFIRM_WORLD_ID!==m.world_id||
   process.env.FOUNDRY_NATIVE_ADVANCEMENT!=="1"||process.env.FOUNDRY_NATIVE_WORLD_STAGING!=="1"||process.env.FOUNDRY_QUALIFICATION_ISOLATED!=="yes")
  throw Error("Missing explicit isolation and staging consent");
// The worker shares this namespace. No external interface or host namespace permitted.
// Operator must also ensure no other Foundry service is bound on its loopback.
const namespaceEvidence=inspectQualificationNamespace(m.origin);
const storage=resolve(process.env.FOUNDRY_UI_STORAGE_STATE||"");
await privateFile(storage);
const pw=process.env.FOUNDRY_QUALIFICATION_PLAYWRIGHT;
if(!pw?.startsWith("/"))throw Error("Absolute path to operator-installed Playwright module required");
const out=resolve(args[3]);await mkdir(out,{mode:0o700}); // no existing run or replay
let previous=null,sequence=0;
async function persist(kind,data){
  const entry={sequence:++sequence,kind,previous,at:new Date().toISOString(),data};
  const digest=hash(entry), file=await open(join(out,String(sequence).padStart(6,"0")+"-"+kind+".json"),"wx",0o600);
  try{await file.writeFile(JSON.stringify({...entry,digest}));await file.sync();}finally{await file.close();}
  const dir=await open(out,"r");try{await dir.sync();}finally{await dir.close();}
  previous=digest;
}
const names=side=>m.paths.map(p=>fixtureName(m,p.key,side));
const policy=side=>({version:1,netNamespace:namespaceEvidence.netNamespace,initNamespace:namespaceEvidence.initNamespace,origin:m.origin,worldId:m.world_id,title:m.title,userId:side==="ui"?m.ui_user_id:m.mcp_user_id,names:names(side)});
process.env.FOUNDRY_CHARACTER_QUALIFICATION_POLICY=JSON.stringify(policy("mcp"));
process.env.NO_LISTEN="1";process.env.MCP_LOCALE="fr";process.env.MAX_OUT="20000000";
process.env.SNAPSHOT_DIR=join(out,"receipts");
const approved=m.approved_items.join(",");
if(process.env.FOUNDRY_NATIVE_WORLD_APPROVED_ITEMS!==undefined&&process.env.FOUNDRY_NATIVE_WORLD_APPROVED_ITEMS!==approved)throw Error("Gear allowlist mismatch");
process.env.FOUNDRY_NATIVE_WORLD_APPROVED_ITEMS=approved;
await persist("manifest",m);
await persist("network-preflight",namespaceEvidence);
const {FoundrySession}=await import("../src/foundry.mjs");
const {handleTool}=await import("../src/server.mjs");
const {loadNativeCatalogue}=await import("../src/native-catalogue.mjs");
const {chromium}=await import(pathToFileURL(pw).href);
const oracleScript=await readFile(new URL("./character-qualification-ui-oracle.js",import.meta.url),"utf8");
let session,browser,page,context;
const results=[],all=keys.flatMap(k=>CLASSES.includes(k)?Array.from({length:20},(_,i)=>k+"-"+String(i+1).padStart(2,"0")):[k]);
const selected=new Set(m.paths.flatMap(p=>p.levels.map(l=>CLASSES.includes(p.key)?p.key+"-"+String(l.level).padStart(2,"0"):p.key)));
let active=null,phase="preflight";
try{
  const {username,password}=parseFoundryAuth(process.env.FOUNDRY_AUTH);
  session=await FoundrySession.login(username,password);
  assertTestWorld(process.env,session?.world,{writes:true,role:session?.user?.role});
  if(session.userId!==m.mcp_user_id||session.world.coreVersion!=="14.371")throw Error("Wrong MCP identity/runtime");
  protectSessionDocuments(session,{writes:false}); // all writes must be native worker
  const catalogue=await loadNativeCatalogue(m.world_id);
  if((catalogue?.revision??null)!==m.catalogue_revision||sourceMode==="certified"&&!catalogue)throw Error("Catalogue mismatch");
  browser=await chromium.launch({headless:true});
  context=await browser.newContext({storageState:storage,serviceWorkers:"block"});
  await context.route("**/*",route=>new URL(route.request().url()).origin===m.origin?route.continue():route.abort());
  page=await context.newPage();page.setDefaultTimeout(30000);
  await page.goto(m.origin+"/game",{waitUntil:"domcontentloaded"});
  await page.waitForFunction(()=>globalThis.game?.ready===true,{},{timeout:180000});
  await page.evaluate(({source,policy})=>{globalThis.__qualificationController=(0,eval)("("+source+")")(policy,game);},{source:installQualificationSocket.toString(),policy:policy("ui")});
  await page.evaluate(oracleScript);
  const identity=async()=> {
    const network=inspectQualificationNamespace(m.origin);
    if(network.netNamespace!==namespaceEvidence.netNamespace||network.initNamespace!==namespaceEvidence.initNamespace)
      throw Error("Runner network namespace changed");
    if(new URL(page.url()).origin!==m.origin)throw Error("Browser origin changed");
    const x=await page.evaluate(()=>({id:game.world.id,title:game.world.title,user:game.user.id,role:game.user.role,core:game.version,system:game.system.version,guard:game.socket.__qualificationGuard===true,fence:globalThis.__qualificationController.check(),active:game.users.filter(u=>u.active).map(u=>u.id)}));
    if(x.id!==m.world_id||x.title!==m.title||x.user!==m.ui_user_id||x.role!==4||x.core!=="14.371"||x.system!=="6.1.0"||!x.guard||
      x.active.some(id=>![m.ui_user_id,m.mcp_user_id].includes(id)))throw Error("Browser identity or isolation changed");
    return x;
  };
  await identity();
  const find=async name=>page.evaluate(n=>game.actors.filter(a=>a.name===n).map(a=>({id:a.id,type:a.type})),name);
  for(const n of [...names("ui"),...names("mcp")])if((await find(n)).length)throw Error("Fixture name already exists; no resume");
  const readTools=new Set(["world_info","get_document","actor_sheet","validate_actor","compare_actors"]);
  async function call(tool,a,mutating=false){
    if(!readTools.has(tool)&&!["build_actor","progress_actor","complete_actor","edit_actor","give_loot"].includes(tool))throw Error("Tool not allowlisted");
    await identity();
    const id=mutating?a.operation_id:"char-"+m.run_id+"-read-"+(sequence+1);
    if(!mutating&&Object.hasOwn(a,"operation_id"))throw Error("Unexpected read correlation ID");
    const args={...a,operation_id:id};
    await persist(mutating?"mutation-intent":"public-call",{tool,args});
    const response=await handleTool(session,{name:tool,arguments:args},{profile:"focused"});
    await persist("public-response",{tool,response});
    if(response?.isError||response?.content?.length!==1)throw Error("Public tool refused");
    const v=JSON.parse(response.content[0].text);
    if(v?.next_cursor||v?.pagination||v?.page&&v?.pages)throw Error("Incomplete paged response");
    if(sourceMode==="native-declared"&&["build_actor","progress_actor","complete_actor"].includes(tool)&&
      (v.source_policy?.mode!==sourceMode||v.source_policy?.non_spell_certification!=="not_claimed"||v.source_policy?.spell_certification!=="not_claimed"))
      throw Error("Native-declared worker source policy not observed");
    if(mutating)assertReceipt(response,v,id);
    else {
      const boot=assertReadReceipt(response,v,{tool,args,id});
      if(boot)await persist("native-boot-receipt",{tool,receipt:boot,zero_write_proof:"NOT_CLAIMED"});
    }
    return v;
  }
  const info=await call("world_info",{});
  if(info.world?.id!==m.world_id||info.connecte_en_tant_que?.id!==m.mcp_user_id)throw Error("Public world identity mismatch");
  async function raw(id){const d=await call("get_document",{type:"Actor",id});if(d._id!==id||d.type!=="character"||!Array.isArray(d.items))throw Error("Incomplete public raw document");return d;}
  async function evidence(d,{historical=false}={}){
    const sources=new Map();
    let uuids;
    try{uuids=qualificationSourceUuids(d,catalogue,{sourceMode});}
    catch(error){if(historical)return null;throw error;}
    // Never swallow a public-call failure or uncertain boot receipt as an
    // ordinary historical provenance gap. Only local content checks may fail.
    for(const u of uuids){
      const [,scope,pack,,id]=u.split(".");
      const s=await call("get_document",{type:"Item",pack:scope+"."+pack,id});
      if(s._id!==id)throw Error("Wrong canonical source");
      sources.set(u,s);
    }
    try{return canonical(d,catalogue,sources,{sourceMode});}
    catch(error){if(historical)return null;throw error;}
  }
  async function capture(id,method){await identity();return page.evaluate(({id,method})=>({...globalThis.captureMcpCharacterOracle(id),method}),{id,method});}
  async function ui(actions){
    for(const a of actions){
      await identity();await persist("ui-intent",a);
      const l=page.locator(a.selector);
      if(a.action==="click")await l.click();
      else if(a.action==="dblclick")await l.dblclick();
      else if(a.action==="fill")await l.fill(a.value);
      else if(a.action==="select")await l.selectOption(a.value);
      else if(a.action==="check")await l.check();
      else if(a.action==="uncheck")await l.uncheck();
      else if(a.action==="drag")await l.dragTo(page.locator(a.to));
      else if(a.action==="wait")await l.waitFor({state:"visible"});
      else if(a.action==="wait_hidden")await l.waitFor({state:"hidden"});
      await persist("ui-action",{action:a.action,selector:a.selector});
    }
  }
  const identify=async n=>{const x=await find(n);if(x.length!==1||x[0].type!=="character"||!ID.test(x[0].id))throw Error("Fixture identity missing or ambiguous");return x[0].id;};
  for(const path of m.paths){
    const cls=CLASSES.includes(path.key);
    let target,reference,history,historyDocs;
    if(!cls){history=await raw(path.history.actor_id);historyDocs=await evidence(history,{historical:true});}
    for(const l of path.levels){
      active=cls?path.key+"-"+String(l.level).padStart(2,"0"):path.key;
      phase="ui";
      await persist("checkpoint-start",{key:active,scenario:l.scenario,previous});
      await page.evaluate(n=>globalThis.__qualificationController.scope(n),fixtureName(m,path.key,"ui"));
      await ui(l.ui);
      await page.evaluate(()=>globalThis.__qualificationController.scope(null));
      const rid=await identify(fixtureName(m,path.key,"ui"));
      if(reference&&reference!==rid)throw Error("Reference actor replaced");reference=rid;
      const oracle=await capture(reference,"automated-native-ui"), refBefore=await raw(reference);
      if(oracle.prepared.level!==l.level)throw Error("Native UI level not reached");
      await persist("native-ui-oracle",{key:active,oracle,raw:refBefore,identity:await identity()});
      phase="mcp";
      for(const [index,c] of l.mcp.entries()){
        const a=structuredClone(c.args);
        if(c.tool==="build_actor")a.name=fixtureName(m,path.key,"mcp");
        else{
          if(!target)throw Error("Target missing");a.actor=target;
          const d=await raw(target);
          const resolveItem=u=>{const ids=d.items.filter(i=>i._stats?.compendiumSource===u).map(i=>i._id);if(ids.length!==1)throw Error("Ambiguous exact owned item");return ids[0];};
          if(c.tool==="progress_actor"&&a.item)a.item=resolveItem(a.item);
          if(c.tool==="edit_actor")for(const k of ["equipment","prepared_spells","quantities"])if(a[k])a[k]=Object.fromEntries(Object.entries(a[k]).map(([u,v])=>[resolveItem(u),v]));
        }
        const beforeTarget=target?await raw(target):null;
        const beforeNames=await page.evaluate(()=>game.actors.map(x=>x.id).sort());
        const preview=await call(c.tool,{...a,apply:false});
        if(["build_actor","progress_actor","complete_actor","edit_actor"].includes(c.tool))assertZeroPreviewWrites(preview);
        const afterNames=await page.evaluate(()=>game.actors.map(x=>x.id).sort());
        if(!equal(beforeNames,afterNames)||target&&!equal(beforeTarget,await raw(target))||!equal(refBefore,await raw(reference)))
          throw Error("Persistent fixture state changed during preview");
        await persist("preview-zero-write",{key:active,tool:c.tool,actorIdsUnchanged:true,targetUnchanged:true,referenceUnchanged:true,
          nativeObserver:preview.native_completion??null});
        if(c.tool==="give_loot"){
          if(preview.simulation!==true||preview.pret!==true||preview.articles?.length!==1||preview.articles[0].uuid!==a.compendium_items[0].uuid||
             preview.articles[0].quantity!==1)throw Error("Exact gear preview not acknowledged");
        }else if(preview.status!=="preview"||preview.apply_possible===false)throw Error("Preview incomplete or not executable; no inferred decisions");
        const operation_id="char-"+m.run_id+"-"+active+"-"+index;
        const v=await call(c.tool,{...a,apply:true,operation_id},true);
        if(c.tool==="build_actor"){target=await identify(a.name);if(v.actor?.id!==target)throw Error("Committed actor ID mismatch");}
      }
      phase="compare";
      const before=await raw(target), targetOracle=await capture(target,"native-browser-observation"), actualDocs=await evidence(before),referenceDocs=await evidence(refBefore);
      const sheet=await call("actor_sheet",{actor:target}),audit=await call("validate_actor",{actor:target}),comparison=await call("compare_actors",{source:reference,target});
      const unchanged=equal(before,await raw(target))&&equal(refBefore,await raw(reference))&&(!history||equal(history,await raw(path.history.actor_id)));
      const row={key:active,...(cls?{class:path.key,level:l.level}:{historical_id:path.history.actor_id,history:{evidence:path.history.evidence}}),target_id:target,reference_id:reference,scenario:l.scenario};
      const actualPersistent=persistentCharacterEvidence(before), referencePersistent=persistentCharacterEvidence(refBefore);
      const result=verifyCheckpoint(row,{worldId:m.world_id,level:l.level,actualOracle:targetOracle,referenceOracle:oracle,sheet,actualDocs,referenceDocs,audit,comparison,unchanged,historyDocs,historyObserved:!!history,actualPersistent,referencePersistent});
      await persist("checkpoint",{key:active,result,oracle,targetOracle,actualDocs,referenceDocs,actualPersistent,referencePersistent,before,referenceRaw:refBefore,sheet,audit,comparison,unchanged});
      results.push(result);active=null;
      if(!unchanged||result.status!=="PASS")throw Error("Checkpoint not qualified; no further mutation");
    }
  }
}catch(error){
  if(active&&!results.some(x=>x.key===active))results.push({key:active,status:"BLOCKED",reasons:[phase==="mcp"?"mutation_or_preview_unqualified_stop":"live_evidence_or_ui_unavailable_stop"]});
  await persist("stop",{phase,key:active,message:String(error.message)});
}finally{session?.close();await browser?.close();}
for(const key of all)if(!results.some(x=>x.key===key))results.push({key,status:"NOT_RUN",reasons:[selected.has(key)?"previous_stop_or_preflight":"outside_selected_scope"]});
const totals=Object.fromEntries(["PASS","FAIL","BLOCKED","NOT_RUN"].map(s=>[s,results.filter(x=>x.status===s).length]));
const scopeComplete=[...selected].every(k=>results.some(x=>x.key===k&&x.status==="PASS"));
const qualification=sourceMode==="native-declared"
  ?totals.PASS===268?"DECLARED_PARITY_FULL_PASS":scopeComplete?"DECLARED_PARITY_PARTIAL_PASS":"INCOMPLETE"
  :totals.PASS===268?"FULL_PASS":scopeComplete?"PARTIAL_SCOPE_PASS":"INCOMPLETE";
const scope={source_mode:sourceMode,certification:sourceMode==="native-declared"?"NOT_CLAIMED":"OPERATOR_CATALOGUE_SCOPE_ONLY"};
await persist("summary",{totals,results,qualification,...scope,selected_paths:m.paths.map(p=>p.key),level_limits:m.level_limits??{},candidate_sha:m.candidate_sha,checkout_sha:m.checkout_sha});
console.log(JSON.stringify({totals,qualification,...scope,evidence:out}));process.exitCode=scopeComplete?0:1;
