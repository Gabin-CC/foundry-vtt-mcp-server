// Operator-only offline logical snapshot. Opens ONLY a private copied world data tree.
// No Foundry session, no raw document IDs/values in output, no original DB opens.
import {createHash} from "node:crypto";
import {lstat,readdir} from "node:fs/promises";
import {createRequire} from "node:module";
import {dirname,join,resolve,sep} from "node:path";
import {pathToFileURL} from "node:url";
const qualificationRoot="/var/lib/foundry-native-qualification";
const app="/opt/foundry-staging/app";
function canonical(value){
 if(value===null||typeof value!=="object")return JSON.stringify(value);
 if(Array.isArray(value))return "["+value.map(canonical).join(",")+"]";
 return "{"+Object.keys(value).sort().map(key=>JSON.stringify(key)+":"+canonical(value[key])).join(",")+"}";
}
function recordHash(hash,key,value){
 const lengths=Buffer.alloc(16);lengths.writeBigUInt64BE(BigInt(key.length),0);lengths.writeBigUInt64BE(BigInt(value.length),8);
 hash.update(lengths).update(key).update(value);
}
export async function logicalDatabaseSnapshot(db){
 const raw=createHash("sha256"),logical=createHash("sha256");
 let entries=0,jsonEntries=0,opaqueEntries=0;
 for await(const [key,value] of db.iterator({keyEncoding:"buffer",valueEncoding:"buffer"})){
   if(!Buffer.isBuffer(key)||!Buffer.isBuffer(value))throw Error("Database did not expose raw logical keys/values");
   entries++;recordHash(raw,key,value);
   let normalized;
   try{normalized=Buffer.concat([Buffer.from([1]),Buffer.from(canonical(JSON.parse(value.toString("utf8"))))]);jsonEntries++;}
   catch{normalized=Buffer.concat([Buffer.from([0]),value]);opaqueEntries++;}
   recordHash(logical,key,normalized);
 }
 return {entries,jsonEntries,opaqueEntries,raw_sha256:raw.digest("hex"),canonical_sha256:logical.digest("hex")};
}
async function assertPrivateCopy(copy){
 if(process.getuid()===0||!copy.startsWith(qualificationRoot+sep)||copy===qualificationRoot||resolve(copy)!==copy)
   throw Error("Non-root private qualification copy required");
 const parent=await lstat(dirname(copy)),root=await lstat(copy);
 if(!parent.isDirectory()||parent.uid!==process.getuid()||(parent.mode&0o077)!==0||!root.isDirectory()||root.uid!==process.getuid())
   throw Error("Copy and private parent must be controlled by the staging account");
 // A symlink in any ancestor could redirect an apparently private path to the live world.
 const parts=copy.split("/").filter(Boolean);
 for(let i=0;i<=parts.length;i++){
   const st=await lstat("/"+parts.slice(0,i).join("/"));
   if(!st.isDirectory())throw Error("Symlink or non-directory in copy path");
 }
}
export async function snapshotCopiedWorld(copy,scope="collections"){
 if(!["collections","world-packs"].includes(scope))throw Error("Explicit logical snapshot scope required");
 await assertPrivateCopy(copy);
 const require=createRequire(app+"/package.json");
 if(require("./node_modules/classic-level/package.json").version!=="3.0.0")throw Error("Unknown native LevelDB version");
 const {ClassicLevel}=require("./node_modules/classic-level");
 const names=(await readdir(copy)).sort(),collections=[];
 if(!names.length&&scope==="collections")throw Error("Empty copied world data");
 for(const name of names){
   if(!/^[a-z][a-z0-9_-]*$/.test(name))throw Error("Unexpected database name");
   const dir=join(copy,name),stat=await lstat(dir);
   if(!stat.isDirectory()||stat.uid!==process.getuid())throw Error("Unexpected copied database directory");
   const files=await readdir(dir);
   if(!files.includes("CURRENT")||!files.some(f=>/^MANIFEST-[0-9]+$/.test(f)))throw Error("Missing existing LevelDB manifest");
   for(const file of files)if(!(await lstat(join(dir,file))).isFile())throw Error("Non-regular copied LevelDB file");
   const db=new ClassicLevel(dir,{createIfMissing:false,keyEncoding:"buffer",valueEncoding:"buffer"});
   try{await db.open();collections.push({name,...await logicalDatabaseSnapshot(db)});}
   finally{await db.close();}
 }
 return {schema:"native-first-staging-logical-world-v2",worldId:"mcp-test-native-first",scope,collections,
   totalEntries:collections.reduce((sum,c)=>sum+c.entries,0)};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 if(![3,4].includes(process.argv.length)||process.versions.node!=="24.22.3")throw Error("Use exact staging server interpreter and one private copy path plus scope");
 const report=await snapshotCopiedWorld(resolve(process.argv[2]),process.argv[3]??"collections");
 console.log(JSON.stringify(report));
}
