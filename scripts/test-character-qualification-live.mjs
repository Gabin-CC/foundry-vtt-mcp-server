#!/usr/bin/env node
// Run only on a loopback, disposable staging copy. No apply, no cleanup, no
// actor creation, no production access. Native backend read observer required.
import {readFile,writeFile,mkdtemp,stat} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
import {isDeepStrictEqual as equal} from "node:util";
import {assertTestWorld,parseFoundryAuth,protectSessionDocuments} from "./integration-guard.mjs";
import {template,validateManifest,prepared,documents,checkRow} from "./character-qualification-core.mjs";
const args=process.argv.slice(2);
if(args.length===1&&args[0]==="--template"){console.log(JSON.stringify(template(),null,2));process.exit(0);}
if(args.length!==2||args[0]!=="--manifest")throw Error("Usage: --template or --manifest <private JSON>");
const f=args[1];
if((await stat(f)).mode&0o077)throw Error("Manifest must be private (chmod 600)");
const m=validateManifest(JSON.parse(await readFile(f,"utf8")));
const sha=execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim();
if(m.candidate_sha!==sha||m.world_id!==process.env.FOUNDRY_TEST_WORLD_ID)throw Error("Manifest SHA/world mismatch");
if(execFileSync("git",["status","--porcelain","--untracked-files=no"],{encoding:"utf8"}).trim())throw Error("Tracked checkout must be clean");
const url=new URL(process.env.FOUNDRY_URL||"");
if(!["127.0.0.1","[::1]"].includes(url.hostname)||!url.port||url.port==="30000"||url.username||url.password||url.pathname!=="/"||url.search||url.hash)throw Error("Use an explicit isolated loopback staging port, not 30000");
if(process.env.FOUNDRY_NATIVE_ADVANCEMENT!=="1"||process.env.FOUNDRY_NATIVE_WORLD_STAGING!=="1"||process.env.FOUNDRY_TEST_WRITE!=="yes"||process.env.FOUNDRY_TEST_CONFIRM_WORLD_ID!==m.world_id)throw Error("Existing staging observer consent required; harness itself is read-only");
const {username,password}=parseFoundryAuth(process.env.FOUNDRY_AUTH);
process.env.NO_LISTEN="1";process.env.MCP_LOCALE="fr";
const temp=await mkdtemp(join(tmpdir(),"mcp-character-qualification-"));
process.env.SNAPSHOT_DIR=join(temp,"snapshots"); // retained, never production journals
const {FoundrySession}=await import("../src/foundry.mjs");
const {handleTool}=await import("../src/server.mjs");
const {nativeSheetData}=await import("../src/native-actions.mjs");
const {loadNativeCatalogue}=await import("../src/native-catalogue.mjs");
let session;
const rows=[...m.checkpoints,...m.comparisons];
const results=[];
try{
  session=await FoundrySession.login(username,password);
  assertTestWorld(process.env,session?.world,{writes:true,role:session?.user?.role});
  if(session.world.coreVersion!==m.core)throw Error("Wrong core");
  protectSessionDocuments(session,{writes:false});
  const catalogue=await loadNativeCatalogue(m.world_id);
  if(!catalogue||catalogue.revision!==m.catalogue_revision)throw Error("Reviewed catalogue revision mismatch");
  const call=async(name,arguments_)=>{
    if(!["world_info","validate_actor","compare_actors","actor_sheet"].includes(name))throw Error("Tool is not read-only allowlisted");
    const a=await handleTool(session,{name,arguments:arguments_},{profile:"focused"});
    if(a?.isError||a?._meta?.["foundry/operation"])throw Error("Read tool refused or returned unexpected mutation metadata");
    return JSON.parse(a.content[0].text);
  };
  const info=await call("world_info",{});
  if(info.world?.id!==m.world_id||info.world?.coreVersion!==m.core)throw Error("World identity changed");
  // Native UI oracle is required to attest exact system version for every row;
  // independently check served system manifest before reading any actor.
  const response=await fetch(url.origin+"/systems/dnd5e/system.json",{redirect:"error",headers:{cookie:"session="+session.session}});
  if(!response.ok||(await response.json()).version!==m.system)throw Error("Wrong or unavailable dnd5e version");
  const raw=async id=>{
    const d=(await session.doc("get","Actor",{query:{_id:id}}))?.find(x=>x._id===id);
    if(!d||d.type!=="character")throw Error("Actor unavailable");
    return d;
  };
  const verified=new Map();
  async function evidence(d){
    for(const i of d.items??[]){
      const u=i._stats?.compendiumSource;
      if(typeof u!=="string"||!/^Compendium\.[^.]+\.[^.]+\.Item\.[A-Za-z0-9]{16}$/.test(u))throw Error("Missing source");
      if(!verified.has(u)){
        const [,scope,pack,,id]=u.split(".");
        const v=(await session.doc("get","Item",{pack:scope+"."+pack,query:{_id:id}}))?.find(x=>x._id===id);
        if(!v)throw Error("Canonical source unavailable");
        verified.set(u,v);
      }
      const v=verified.get(u);
      if(v.type!==i.type||v.system?.source?.rules!=="2024")throw Object.assign(Error("Canonical source mismatch"),{failure:true});
    }
    return documents(d,catalogue);
  }
  async function sheet(d){
    const s=await nativeSheetData(session,d);
    if(s.id!==d._id||!s.native_completion||s.native_completion.database_calls!==0||s.native_completion.requires_reconciliation!==false)throw Error("Native read observer absent or nonzero writes");
    return prepared(s,d);
  }
  for(const row of rows){
    const start=Date.now();
    let result;
    try{
      if(!row.target_id||!row.reference_id||!row.oracle||!row.scenario||row.oracle.core!==m.core||row.oracle.system!==m.system||row.oracle.world_id!==m.world_id){
        result=checkRow({...row,oracle:null});
      }else{
        const a=await raw(row.target_id), b=await raw(row.reference_id);
        if(!a.name?.startsWith("[MCP TEST]")||!b.name?.startsWith("[MCP TEST]"))throw Error("Target/reference fixture not labelled");
        const h=row.historical_id?await raw(row.historical_id):null;
        const actual=await sheet(a), reference=await sheet(b);
        const publicSheet=await call("actor_sheet",{actor:row.target_id});
        if(publicSheet.engine!=="native"||publicSheet._id!==row.target_id||publicSheet.pv_max_source!=="dnd5e"||publicSheet.niveau!==actual.level||publicSheet.pv?.max!==actual.hp_max||publicSheet.ca!==actual.ac||publicSheet.bonus_maitrise!==actual.prof)throw Object.assign(Error("Public native sheet mismatch"),{failure:true});
        const actualDocs=await evidence(a),referenceDocs=await evidence(b);
        // Historical provenance may be incomplete; never certify it from an inference.
        let historyDocs;
        if(h)try{historyDocs=await evidence(h);}catch{}
        const audit=await call("validate_actor",{actor:row.target_id});
        const comparison=await call("compare_actors",{source:row.reference_id,target:row.target_id});
        const unchanged=equal(a,await raw(row.target_id))&&equal(b,await raw(row.reference_id))&&(!h||equal(h,await raw(row.historical_id)));
        result=checkRow(row,{actual,reference,actualDocs,referenceDocs,audit,comparison,unchanged,historyDocs});
        if(!unchanged)throw Object.assign(Error("Actor changed during read"),{stop:true});
      }
    }catch(error){
      result={key:row.key,status:error.failure?"FAIL":"BLOCKED",reasons:[error.stop?"concurrent_change_stop":"live_evidence_unavailable_or_mismatch"]};
      results.push({...result,ms:Date.now()-start});
      // Conservative stop: worker/transport exceptions can hide an uncertain result.
      // No automatic retries. Preserve current evidence and mark unexecuted rows.
      break;
    }
    results.push({...result,ms:Date.now()-start});
  }
}catch{console.error("Qualification preflight failed; no character qualification claimed.");}
finally{session?.close();}
for(const row of rows)if(!results.some(x=>x.key===row.key))results.push({key:row.key,status:"NOT_RUN",reasons:["preflight_or_previous_exception"]});
const totals=Object.fromEntries(["PASS","FAIL","BLOCKED","NOT_RUN"].map(s=>[s,results.filter(x=>x.status===s).length]));
const report={version:1,candidate_sha:sha,totals,results};
await writeFile(join(temp,"report.json"),JSON.stringify(report,null,2),{mode:0o600,flag:"wx"});
console.log(JSON.stringify({totals,report:join(temp,"report.json")}));
process.exitCode=totals.PASS===268?0:1;
