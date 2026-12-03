#!/usr/bin/env node
// Run locally on the isolated host. Never put actual character recipes,
// credentials, book text or generated reports in the public repository.
import { readFile,writeFile,mkdtemp } from "node:fs/promises";
import path from "node:path";
import { parseFoundryAuth,assertTestWorld,assertReadonlyWorld,protectSessionDocuments } from "./integration-guard.mjs";
import { certificationFacts,replayCertificationRecipe } from "../src/character-certification.mjs";
process.env.NO_LISTEN="1";
process.env.MCP_LOCALE="fr";
const mode=process.argv[2], manifestPath=process.argv[3], outputPath=process.argv[4];
if(!["inventory","replay"].includes(mode)||!manifestPath||!outputPath||process.argv.length!==5)
  throw new Error("Usage: node scripts/certify-characters.mjs inventory|replay PRIVATE_MANIFEST.json NEW_PRIVATE_REPORT.json");
if(!process.env.FOUNDRY_URL)throw new Error("Set explicit FOUNDRY_URL");
const manifest=JSON.parse(await readFile(manifestPath,"utf8"));
if(manifest.version!==1||!Array.isArray(manifest.characters)||manifest.characters.length!==8||
  new Set(manifest.characters.map(x=>x.source_id)).size!==8)
  throw new Error("Expected eight distinct original characters in a version-1 private manifest");
const {username,password}=parseFoundryAuth(process.env.FOUNDRY_AUTH);
// Dedicated private recovery files, never the default production snapshot directory.
const snapshotDir=mode==="replay"?await mkdtemp(path.join(path.dirname(path.resolve(outputPath)),"certification-snapshots-")):null;
if(snapshotDir)process.env.SNAPSHOT_DIR=snapshotDir;
const {FoundrySession}=await import("../src/foundry.mjs");
const {handleTool}=await import("../src/server.mjs");
const fs=await FoundrySession.login(username,password);
if(!fs)throw new Error("Foundry login failed");
try{
  if(mode==="replay")assertTestWorld(process.env,fs.world,{writes:true,role:fs.user?.role});
  else {assertReadonlyWorld(process.env,fs.world);protectSessionDocuments(fs,{writes:false});}
  const call=async(session,name,args)=>{
    const response=await handleTool(session,{name,arguments:args},{profile:"focused"});
    if(response.isError)throw new Error("Tool rejected: "+name);
    let value=JSON.parse(response.content[0].text);
    // Never use a partial paged tool response as an apply confirmation.
    if(value?.curseur_suivant)throw new Error("Oversized confirmation: "+name);
    return value;
  };
  const results=[];
  for(const recipe of manifest.characters){
    if(mode==="inventory"){
      const read=async id=>(await fs.doc("get","Actor",{query:{_id:id}})).find(a=>a._id===id);
      const source=await read(recipe.source_id);
      if(!source)throw new Error("Original missing");
      const candidate=recipe.candidate_id?await read(recipe.candidate_id):null;
      results.push({source_id:recipe.source_id,source_facts:certificationFacts(source),
        candidate_id:recipe.candidate_id??null,candidate_facts:candidate?certificationFacts(candidate):null});
    }else{
      const result=await replayCertificationRecipe(fs,recipe,{call});
      results.push({source_id:recipe.source_id,...result});
      console.log("Recipe "+results.length+"/8: "+result.status);
      if(result.status!=="passed_reviewed_recipe")break;
    }
  }
  const pass=mode==="replay"&&results.length===8&&results.every(r=>r.status==="passed_reviewed_recipe");
  await writeFile(outputPath,JSON.stringify({version:1,mode,world:fs.world.id,pass,snapshot_dir:snapshotDir,results},null,2)+"\n",{flag:"wx",mode:0o600});
  if(mode==="replay"&&!pass)process.exitCode=1;
  console.log(mode==="inventory"?"Private inventory generated; not an independent rules expectation.":pass?"8/8 reviewed recipe matches.":"Certification blocked; see private report.");
}finally{fs.close();}
