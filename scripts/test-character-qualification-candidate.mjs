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
