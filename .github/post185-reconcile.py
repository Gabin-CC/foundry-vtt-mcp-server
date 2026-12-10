#!/usr/bin/env python3
"""Temporary, pinned reconciliation. Fail on any unexpected conflict or blob."""
import subprocess as sp
from pathlib import Path
import re
def git(*args): return sp.check_output(["git",*args],text=True).strip()
def run(*args): sp.run(["git",*args],check=True)
def write(p,s): Path(p).write_text(s)
def edit(p,old,new):
 s=Path(p).read_text()
 assert old in s,(p,old)
 write(p,s.replace(old,new))
def merge(ref):
 r=sp.run(["git","merge","--no-ff","--no-commit",ref])
 assert r.returncode in (0,1)
 assert git("rev-parse","MERGE_HEAD")==git("rev-parse",ref)
def finish(message):
 run("add","-A")
 run("diff","--cached","--check")
 run("commit","-m",message)
def resolve(path, sides, ref):
 p=Path(path);s=p.read_text();i=0
 pattern=re.compile(r'^<<<<<<< HEAD\n(.*?)^=======\n(.*?)^>>>>>>> '+re.escape(ref)+r'\n',re.M|re.S)
 def sub(m):
  nonlocal i
  c=sides[i];i+=1;a,b=m.groups()
  return a if c=='a' else b if c=='b' else a+b if c=='both' else c(a,b)
 s=pattern.sub(sub,s);assert i==len(sides),(path,i,len(sides));p.write_text(s)
base="7c0c5150d21767b5f3000f427772677488de9bb9"
refs={"rules":"565422f3f4dd10063afe7c17df4b9097776c7aff","world":"5061d061fd0bd9c70190467a922551ee99635c14","decisions":"5ddab6b8942e7035af8e335c9f4b5f0cb24fa9be"}
assert git("merge-base",base,"HEAD")==base
assert not git("status","--porcelain")
for k,v in refs.items(): run("update-ref","refs/remotes/origin/audit-"+k,v)
merge("origin/audit-rules")
conflicts=git("diff","--name-only","--diff-filter=U").splitlines()
assert set(conflicts)=={"native-client/actions.mjs","native-client/advancement-driver.mjs","native-client/build.mjs","native-client/rules-choice.mjs","native-client/run.mjs","native-client/spellbook.mjs"},conflicts
run("checkout","--ours","--",*conflicts)
edit("native-client/actions.mjs",'    spell = ownedCachedSpell(activity, actor);','    if (actor.type === "character") {\n      const admission = admitDocument(await fromUuid(activity.spell.uuid), activity.spell.uuid, game.user, "spell");\n      if (admission.blocking) return refusal(admission);\n    }\n    spell = ownedCachedSpell(activity, actor);')
finish("Reconcile #179 with candidate catalogue, guarded decisions and partial-build semantics")
assert git("rev-parse","HEAD:native-client/actions.mjs")=="cf738be"+git("rev-parse","HEAD:native-client/actions.mjs")[7:]
ref="origin/audit-decisions";merge(ref)
def r(p,s):resolve(p,s,ref)
r("native-client/actions.mjs",[lambda a,b:a[:a.index('    spell = ownedCachedSpell')]+b])
r("native-client/advancement-driver.mjs",['a','a','a','a','a'])
r("native-client/build.mjs",[lambda a,b:b+'import {sourceDeclaration,sourceRefusal} from "./source-policy.mjs";\n','b',lambda a,b:a+'  let equipmentPlan;\n','both','both',lambda a,b:b[:b.index('  return withRecovered({ status: "committed"')]+a])
r("native-client/spellbook.mjs",[lambda a,b:a.replace('unverified:[],','incomplete:[],unverified:[],'),lambda a,b:a+'''    const source = await fromUuid(uuid);
    if (!source || source.uuid !== uuid || !source.testUserPermission(game.user,"OBSERVER") || checkReviewedSpell(source,uuid,game.user).blocking) continue;
''',lambda a,b:a[:a.index('  const cantripsOwned')]+b[b.index('  const cantripsOwned'):],'b','b','b',lambda a,b:b+'''  const unverified = plans.flatMap(p => p.unverified);
  if (unverified.length) return {...sourceRefusal({code:"approved_spell_options_incomplete",status:"NON_VERIFIABLE",blocking:true}), errors:unverified, plan:summary, ...extra};
''',lambda a,b:b.replace('      sources.set(s.uuid,source);','      const evidence=checkReviewedSpell(source,s.uuid,game.user);\n      if(evidence.blocking)return sourceRefusal(evidence);\n      sources.set(s.uuid,source);'),'b'])
r('scripts/test-native-actions.mjs',['both']);r('scripts/test-native-resolution.mjs',['both'])
edit('native-client/build.mjs','  if (equipmentPlan) {\n    try { startingEquipment','  if (equipmentPlan) {\n    commitStage="starting_equipment";\n    try { startingEquipment')
finish("Reconcile #181 native equipment, bounded activities, uncached Cast and spell decisions")
ref="origin/audit-world";merge(ref)
r('native-client/actions.mjs',['a']);r('native-client/world-combat.mjs',['a','a']);r('package.json',['a']);r('src/native-world-routing.mjs',['b']);r('scripts/test-native-world-routing.mjs',['b'])
for f in ['src/gm.mjs','src/tools/world-actions.mjs','src/tools/compendium.mjs','src/tools/world-misc.mjs']:
 Path(f).write_bytes(sp.check_output(['git','show','HEAD:'+f]))
p=Path('native-client/actions.mjs');p.write_text(p.read_text().replace('world: runWorldAction, ',''))
p=Path('src/native-world-routing.mjs');s=p.read_text();s=s.replace('import { nativeOperation, withActorSnapshot } from "./native-advancement.mjs";\n','');s=s[:s.index('// Injectable only in tests')];start=s.index('export function nativeWorldSelected()');end=s.index('function only',start)
s=s[:start]+'''export function selectsNativePublicWorld(name,a,env=process.env){
  if(env.FOUNDRY_NATIVE_WORLD_STAGING!=="1")return false;
  return ["gm_combat","gm_music","roll_table","cards","add_from_compendium","give_loot","gm_scene"].includes(name)
    && !(name==="gm_scene"&&a.action==="list")
    && !(name==="give_loot"&&a.compendium_items!==undefined&&(a.apply===false||a.apply===undefined));
}
'''+s[end:]
s=s.replace('const isGM = fs => [3,4].includes(Number(fs.user?.role));','const isGM = fs => Number(fs.user?.role)===4;').replace('requires GM or Assistant GM','requires full GM')
s=s.replace('const scene = a.scene ? refs(scenes,a.scene,"Scene") : scenes.find(s=>s.active);','const scene = a.scene ? refs(scenes,a.scene,"Scene") : refs(scenes.filter(s=>s.active),scenes.filter(s=>s.active).length===1?scenes.find(s=>s.active)._id:null,"Active scene");')
s=s.replace('tokens.map(t=>t._id)','tokens.filter(t=>t.actorId).map(t=>t._id)')
s=s.replace('if(op==="draw"){payload.count=a.count??1;payload.chat=a.chat??false;payload.mode=messageMode(a.mode);','if(op==="draw"){if(a.chat===true&&a.mode===undefined)throw new Error("Explicit private table chat mode required");payload.count=a.count??1;payload.chat=a.chat??false;payload.mode=messageMode(a.mode);')
s=s.replace('const scene=a.scene?refs(scenes,a.scene,"Scene"):scenes.find(s=>s.active);','const scene=a.scene?refs(scenes,a.scene,"Scene"):refs(scenes.filter(s=>s.active),scenes.filter(s=>s.active).length===1?scenes.find(s=>s.active)._id:null,"Active scene");')
s+='''export async function planNativePublicWorld(fs,name,args){
  const plan=await planNativeWorld(fs,name,args);
  return {domain:plan.domain,request:plan.payload};
}
''';p.write_text(s)
p=Path('src/native-world.mjs');s=p.read_text();i=s.index('const ID=');j=s.index('export function stagingWorldEnabled',i);s=s[:i]+'const DOMAINS=new Set(["combat","table","cards","playlist","scene","import"]);\n'+s[j:];s=s.replace('import {hasWorldTransaction}', 'import {hasWorldTransaction,markTransactionUncertain}');i=s.index('export async function dispatchNativeWorld');s=s[:i]+'''// One internal transport; no public generic tool and no fallback. Injection is test-only.
export async function dispatchNativeWorld(fs,session,a,{invoke=nativeWorldOperation,guard={hasWorldTransaction,markTransactionUncertain}}={}) {
  if(!guard.hasWorldTransaction())throw new Error("Native world dispatch requires transaction.");
  if(!stagingWorldEnabled(session))throw new Error("Native world staging unavailable.");
  if(!a||Object.keys(a).some(k=>!["domain","request"].includes(k))||!DOMAINS.has(a.domain)||
     !a.request||typeof a.request!=="object"||Array.isArray(a.request))throw new Error("Invalid typed native world request.");
  const execute=async()=>{
    const result=await invoke(session,a.domain,a.request);
    if(result?.status==="observed_unqualified"){
      guard.markTransactionUncertain();
      throw new Error("Native lifecycle unqualified; receipt retained; reconcile before retrying. Observed: "+JSON.stringify(result.observation));
    }
    if(result?.status!=="read"){guard.markTransactionUncertain();throw new Error("Unrecognized native world outcome; inspect Foundry before retrying");}
    return result;
  };
  if(a.domain==="import"&&a.request.actorId!==undefined){
    if(!/^[A-Za-z0-9]{16}$/.test(a.request.actorId??""))throw new Error("Exact actor ID required.");
    const actor=await findActor(fs,a.request.actorId);
    if(actor._id!==a.request.actorId)throw new Error("Exact actor ID required.");
    if(actor.type==="character"){
      if(a.request.operation!=="inventory")throw new Error("Use exact-source character inventory workflow.");
      await planInventoryAcquisition(fs,actor,[{uuid:a.request.sourceUuid,quantity:1}]);
    }
    return withActorSnapshot(fs,actor,"native_public_world",true,execute);
  }
  return execute();
}
''';p.write_text(s)
p=Path('src/tool-dispatch.mjs');s=p.read_text().replace('STAGING_WORLD_TOOL,stagingWorldEnabled','stagingWorldEnabled').replace('"diagnose_2024_sources"]','"diagnose_2024_sources", "gm_native_world"]');s=s.replace('[...TOOLS.filter(t => toolVisible(t, fs, rulesAudience, profile) && (!replyOnly || t.name !== "send_chat")), ...(!replyOnly && !sharedRulesOnly(fs,rulesAudience) && stagingWorldEnabled(fs)?[STAGING_WORLD_TOOL]:[])]','TOOLS.filter(t => toolVisible(t, fs, rulesAudience, profile) && (!replyOnly || t.name !== "send_chat"))');a=s.index('  const stagedWorld=');b=s.index('    const tool =',a);s=s[:a]+'  if (!sharedRulesOnly(fs, context.rulesAudience)) {\n'+s[b:];s=s.replace('      if(params.name===STAGING_WORLD_TOOL.name)return out(await dispatchNativeWorld(fs,session,a));\n','');p.write_text(s)
p=Path('src/tool-definitions.mjs');p.write_text(p.read_text().replace('process.env.FOUNDRY_NATIVE_WORLD_ACTIONS==="staging"','process.env.FOUNDRY_NATIVE_WORLD_STAGING==="1"'))
p=Path('native-client/world-dispatch.mjs');p.write_text('''// One worker entry for staged native world operations. Never callable as an ordinary action.
import {runWorldAction} from "./world-action-entry.mjs";
export async function runWorld(request,{runtime=globalThis.game,config=globalThis.CONFIG,approvedItems=[]}={}) {
  if(!request||Object.keys(request).some(k=>!["kind","domain","request"].includes(k))||request.kind!=="world")throw new Error("Unexpected native world arguments.");
  if(Number(runtime?.user?.role)!==4)throw new Error("Full GM required for native staging.");
  if(request.domain==="import"&&!approvedItems.includes(request.request?.sourceUuid))throw new Error("Exact item fixture not approved by staging operator.");
  if(!["combat","table","cards","playlist","import","scene"].includes(request.domain))throw new Error("Unknown native world domain.");
  return runWorldAction({kind:"world",domain:request.domain,payload:request.request},{runtime,config});
}
''')
p=Path('native-client/world-action-entry.mjs');s=p.read_text().replace('runWorldAction(request){','runWorldAction(request,{runtime=globalThis.game,config=globalThis.CONFIG}={}){').replace('  const runtime=globalThis.game;\n','').replace('localLifecycleTargets(runtime,globalThis.CONFIG','localLifecycleTargets(runtime,config').replace('executeWorldCombat(a)','executeWorldCombat(a,{runtime,config})').replace('executeWorldTable(a)','executeWorldTable(a,runtime)').replace('executeWorldCards(a)','executeWorldCards(a,runtime)').replace('executeWorldPlaylist(a)','executeWorldPlaylist(a,runtime)').replace('executeNativeImport(a)','executeNativeImport(a,{runtime,config})');s=s.replace('if(result?.status==="read")return result;','if(result?.status==="read" || (request.domain==="combat"&&a.operation==="status"))return {...result,status:"read"};');p.write_text(s)
p=Path('src/world-transaction.mjs');p.write_text(p.read_text().replace('!(request.domain==="table"&&request.request?.operation==="roll") && !["prepare_item","prepare_scroll"].includes(request.domain)','!(request.domain==="table"&&request.request?.operation==="show") && !(request.domain==="cards"&&request.request?.operation==="list") && !(request.domain==="playlist"&&request.request?.operation==="list")'))
p=Path('native-client/worker.mjs');p.write_text(p.read_text().replace('!(request.domain==="table"&&request.request.operation==="roll") && !["prepare_item","prepare_scroll"].includes(request.domain)','!(request.domain==="table"&&request.request.operation==="show") && !(request.domain==="cards"&&request.request.operation==="list") && !(request.domain==="playlist"&&request.request.operation==="list")'))
edit("native-client/document-imports.mjs",'  const item=result[0];','  const item=result[0];\n  if(a.operation==="inventory"&&(item.system?.quantity!==1||item._stats?.compendiumSource!==a.sourceUuid||item.system?.equipped===true||item.system?.attuned===true))throw new Error("Inventory acknowledgement incomplete; inspect Foundry before retrying");')
edit("scripts/test-native-completion.mjs",'domain:"import_item"','domain:"import"')
# Tests are adapted by a separate checked-in temporary script before committing this merge.
exec(Path(".github/post185-routing-tests.py").read_text())
finish("Reconcile #180 behind the sole protected public dispatcher")
