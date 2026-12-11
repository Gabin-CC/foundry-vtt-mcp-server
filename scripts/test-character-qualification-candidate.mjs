import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {selectedKeys,template,keys,assertReceipt} from "./character-qualification-stream.mjs";
test("selection is explicit ordered subset, full matrix is unchanged",()=>{
 assert.equal(keys.length,21); assert.equal(template().paths.reduce((n,p)=>n+p.levels.length,0),268);
 assert.deepEqual(selectedKeys({selected_paths:["fighter"]}),["fighter"]);
 for(const paths of [[],["fighter","fighter"],["unknown"],["R01","fighter"]])assert.throws(()=>selectedKeys({selected_paths:paths}));
});
test("version-targeted locator macro templates never choose option automatically",()=>{
 const m=JSON.parse(readFileSync(new URL("./character-qualification-macros.json",import.meta.url)));
 assert.equal(m["choose-option"][0].selector,"${exact_option}");
 assert.equal(m["choose-select"][0].value,"${exact_value}");
 assert.equal(m["finish-advancement"][1].action,"wait_hidden");
});
test("uncertain native inventory and build receipt cannot continue",()=>{
 const id="operation-123";const r={_meta:{"foundry/operation":{id,status:"acknowledged"}}};
 for(const value of [{status:"committed",native_completion:{requires_reconciliation:true}},{status:"committed"},{status:"committed",actor:{partial:true},native_completion:{requires_reconciliation:false}}])assert.throws(()=>assertReceipt(r,value,id));
});

import {qualificationRequestScope} from "../native-client/qualification-boundary.mjs";
import {verifyNamespaceEvidence} from "./character-qualification-network.mjs";
test("worker scope accepts exact #180 inventory route only and never permits a different fixture",()=>{
 const actor={name:"[MCP TEST] fixture"}, actors=new Map([["a",actor],["b",{name:"other"}]]);
 const connection={approvedItems:["source"],qualification:{names:[actor.name]}};
 const req={kind:"world",domain:"import",request:{operation:"inventory",sourceUuid:"source",actorId:"a"}};
 assert.equal(qualificationRequestScope(req,connection,actors),actor.name);
 for(const invalid of [{...req,domain:"import_item"},{...req,apply:false,domain:"combat"},{...req,request:{...req.request,actorId:"b"}},{...req,request:{...req.request,sourceUuid:"wrong"}},{...req,request:{...req.request,operation:"scroll"}}])assert.throws(()=>qualificationRequestScope(invalid,connection,actors));
 assert.equal(qualificationRequestScope({kind:"build",apply:false},connection,actors),null);
 assert.equal(qualificationRequestScope({kind:"build",apply:true,name:actor.name},connection,actors),actor.name);
});
test("namespace preflight rejects shared namespace, unaddressed links, routes, production port and proxies",()=>{
 const x={self:"net:[12]",init:"net:[11]",links:[{ifname:"lo",flags:["LOOPBACK","UP"]}],routes:[{dev:"lo",dst:"127.0.0.0/8"}],listeners:["127.0.0.1:30001"],port:"30001",proxy:false};
 assert.equal(verifyNamespaceEvidence(x).netNamespace,x.self);
 for(const invalid of [{init:x.self},{links:[...x.links,{ifname:"veth0"}]},{routes:[{dev:"lo",dst:"default"}]},{routes:[{dev:"eth0",dst:"10.0.0.0/8"}]},{listeners:[...x.listeners,"127.0.0.1:30000"]},{listeners:[]},{proxy:true},{port:"30000"}])assert.throws(()=>verifyNamespaceEvidence({...x,...invalid}));
});
