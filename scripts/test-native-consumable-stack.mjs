import {attachSyntheticPolicy} from "./native-provenance-fixture.mjs";
import assert from "node:assert/strict";
import {test} from "node:test";
import {executeNativeImport} from "../native-client/document-imports.mjs";
const id=c=>c.repeat(16), uuid="Compendium.world.items.Item."+id("s"), yes=()=>true;
function fixture(){
  const data={type:"consumable",name:"Synthetic",system:{quantity:1,container:null,source:{rules:"2024"}},_stats:{compendiumSource:uuid}};
  const source={...structuredClone(data),uuid,documentName:"Item",testUserPermission:yes};
  const calls=[];
  const actor={id:id("a"),type:"npc",isOwner:true,canUserModify:yes,
    items:new Map(),async createEmbeddedDocuments(){calls.push("create");return [{id:id("n"),system:{}}];}};
  const target={...structuredClone(data),id:id("t"),parent:actor,isOwner:true,canUserModify:yes,
    toObject(){return {type:this.type,name:this.name,system:structuredClone(this.system),_stats:this._stats};}};
  target.system.quantity=3;
  actor.items.set(target.id,target);
  actor.sourcedItems={get(ref,opts){assert.equal(ref,uuid);assert.deepEqual(opts,{legacy:false});return [target];}};
  actor.sheet={inventorySource:actor,async _onDropStackConsumables(event,drop,options){
    calls.push("native stack");assert.equal(event,undefined);assert.equal(drop,data);
    assert.deepEqual(options,{container:null});target.system.quantity+=drop.system.quantity;return target;
  }};
  const runtime={user:{role:4},actors:new Map([[actor.id,actor]]),packs:new Map([["world.items",{documentName:"Item",testUserPermission:yes}]]),items:{fromCompendium:()=>data}};
  attachSyntheticPolicy(runtime,[source]);
  const run=()=>executeNativeImport({operation:"import",actorId:actor.id,sourceUuid:uuid},{runtime,resolve:async()=>source});
  return {actor,target,source,data,runtime,run,calls};
}
test("existing NPC consumable delegates stacking to native sheet and awaits exact acknowledgement",async()=>{
  const f=fixture();const result=await f.run();
  assert.equal(result.stacked,true);assert.equal(result.id,f.target.id);assert.equal(f.target.system.quantity,4);
  assert.deepEqual(f.calls,["native stack"]);
});
test("no matching native stack keeps existing native create path",async()=>{
  const f=fixture();f.actor.sourcedItems.get=()=>[];
  assert.equal((await f.run()).id,id("n"));assert.deepEqual(f.calls,["create"]);
});
test("permission, forged source, mechanical mismatch, duplicate and absent sheet fail before write",async()=>{
  for(const [mutate,match] of [
    [f=>f.target.canUserModify=()=>false,/target differs/],
    [f=>f.target._stats.compendiumSource="wrong",/target differs/],
    [f=>f.target.system.extraMechanic=true,/target differs/],
    [f=>f.actor.sourcedItems.get=()=>[f.target,f.target],/Ambiguous/],
    [f=>f.actor.sheet=undefined,/helper unavailable/],
    [f=>f.data._stats.compendiumSource="wrong",/source data unavailable/]
  ]){
    const f=fixture();mutate(f);await assert.rejects(f.run(),match);assert.deepEqual(f.calls,[]);
  }
});
test("lost, partial or missing native acknowledgement never falls back to item creation",async()=>{
  for(const mode of ["lost","partial","missing"]){
    const f=fixture();f.actor.sheet._onDropStackConsumables=async()=>{
      f.calls.push("native stack");
      if(mode==="lost")throw Error("lost response");
      if(mode==="missing")return null;
      return f.target;
    };
    await assert.rejects(f.run(),/lost response|acknowledgement incomplete/);assert.deepEqual(f.calls,["native stack"]);
  }
});
