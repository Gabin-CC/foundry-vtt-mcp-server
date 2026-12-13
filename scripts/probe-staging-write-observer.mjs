// Real native LevelDB library positive control, strictly synthetic data, no Foundry session.
import {createRequire} from "node:module";
import {lstat,mkdtemp,rm} from "node:fs/promises";
import {join,resolve} from "node:path";
import assert from "node:assert/strict";
import {createStagingWriteObserver} from "./staging-native-write-observer.mjs";
const app="/opt/foundry-staging/app";
if(process.argv.length!==3||process.getuid()===0||process.versions.node!=="24.22.3")
 throw Error("Use the existing unprivileged staging account and exact server interpreter");
const parent=resolve(process.argv[2]),stat=await lstat(parent);
if(!stat.isDirectory()||stat.uid!==process.getuid()||(stat.mode&0o077)!==0)
 throw Error("Private synthetic fixture directory required");
const root=await mkdtemp(join(parent,"observer-fixture-"));
let db;
try{
 const require=createRequire(app+"/package.json"),rows=[];
 assert.equal(require("./node_modules/classic-level/package.json").version,"3.0.0");
 assert.equal(require("./node_modules/abstract-level/package.json").version,"3.1.1");
 const binding=require("./node_modules/classic-level/binding.js"),worldRoot=join(root,"world");
 createStagingWriteObserver({worldRoot,emit:row=>rows.push(row)}).installBinding(binding);
 const {ClassicLevel}=require("./node_modules/classic-level");
 db=new ClassicLevel(join(worldRoot,"actors"),{valueEncoding:"json"});
 await db.open();
 await db.put("synthetic",{fixture:true});
 const beforeRead=rows.length;
 assert.deepEqual(await db.get("synthetic"),{fixture:true});
 assert.equal(rows.length,beforeRead,"read must not be reported as a write");
 await db.batch([{type:"put",key:"array",value:{fixture:true}},{type:"del",key:"synthetic"}]);
 const batch=db.batch();batch.put("chained",{fixture:true});await batch.write();
 const settings=db.sublevel("settings",{valueEncoding:"json"});
 await settings.put("synthetic-setting",{fixture:true});
 await settings.del("synthetic-setting");
 await db.del("array");
 await db.clear();
 await db.close();db=null;
 const attempts=rows.filter(row=>row.event==="db-write-attempt"),commits=rows.filter(row=>row.event==="db-write-committed");
 assert.equal(attempts.length,7);assert.equal(commits.length,7);
 assert.deepEqual(attempts.map(row=>row.operation),commits.map(row=>row.operation));
 assert.ok(attempts.every(row=>row.scope==="world"));
 assert.equal(rows.filter(row=>["db-write-rejected","db-write-unverified"].includes(row.event)).length,0);
 console.log(JSON.stringify({status:"PASS",scope:"synthetic database using installed native LevelDB binding",node:process.versions.node,
   attempts:attempts.length,commits:commits.length,bindings:[...new Set(attempts.map(row=>row.binding))],readWrites:0}));
}finally{if(db)await db.close();await rm(root,{recursive:true,force:true});}
