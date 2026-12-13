// Operator-only offline logical snapshot. Opens ONLY a private copied world data tree.
// No Foundry session, no raw document IDs/values in output, no original DB opens.
import {createHash} from "node:crypto";
import {lstat,readdir,readFile,open} from "node:fs/promises";
import {constants} from "node:fs";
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
async function mountEvidence(copy){
 const text=await readFile("/proc/self/mountinfo","utf8");
 const decode=value=>value.replace(/\\([0-7]{3})/g,(_match,octal)=>String.fromCharCode(parseInt(octal,8)));
 const points=text.split("\n").filter(Boolean).map(line=>decode(line.split(" ")[4]??""));
 if(points.some(point=>point===copy||point.startsWith(copy+sep)))throw Error("Mount or bind mount inside private copy");
 return text;
}
const sameInode=(a,b)=>a.dev===b.dev&&a.ino===b.ino;
async function readManifest(path,scope){
 if(typeof path!=="string"||!path.startsWith(qualificationRoot+sep)||resolve(path)!==path)
   throw Error("Root-controlled private manifest required");
 const parts=path.split("/").filter(Boolean);
 for(let i=0;i<parts.length;i++){
   const st=await lstat("/"+parts.slice(0,i).join("/"));
   if(!st.isDirectory()||st.uid!==0||(st.mode&0o022)!==0)throw Error("Untrusted manifest directory");
 }
 const before=await lstat(path);
 const safe=st=>st.isFile()&&st.uid===0&&(st.mode&0o022)===0&&st.nlink===1&&st.size>0&&st.size<=65536;
 if(!safe(before))throw Error("Untrusted manifest file");
 const handle=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 let bytes;
 try{
   const opened=await handle.stat();if(!safe(opened)||!sameInode(before,opened))throw Error("Manifest substituted");
   bytes=await handle.readFile();const after=await handle.stat(),current=await lstat(path);
   if(!safe(after)||!safe(current)||!sameInode(opened,after)||!sameInode(after,current)||bytes.length!==after.size||
      after.size!==opened.size||after.mtimeMs!==opened.mtimeMs||after.ctimeMs!==opened.ctimeMs)throw Error("Manifest changed");
 }finally{await handle.close();}
 const manifest=JSON.parse(bytes.toString("utf8"));
 if(manifest?.schema!=="native-first-staging-db-manifest-v1"||manifest.worldId!=="mcp-test-native-first"||manifest.scope!==scope||
    !Array.isArray(manifest.databases)||manifest.databases.some(name=>typeof name!=="string"||! /^[a-z][a-z0-9_-]*$/.test(name))||
    new Set(manifest.databases).size!==manifest.databases.length)throw Error("Invalid exact database manifest");
 return {names:[...manifest.databases].sort(),digest:createHash("sha256").update(bytes).digest("hex")};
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
 return root;
}
export async function snapshotCopiedWorld(copy,scope,manifestPath){
 if(!["collections","world-packs"].includes(scope))throw Error("Explicit logical snapshot scope required");
 const root=await assertPrivateCopy(copy),mounts=await mountEvidence(copy);
 const manifest=await readManifest(manifestPath,scope);
 const require=createRequire(app+"/package.json");
 if(require("./node_modules/classic-level/package.json").version!=="3.0.0")throw Error("Unknown native LevelDB version");
 const {ClassicLevel}=require("./node_modules/classic-level");
 const names=(await readdir(copy)).sort(),collections=[];
 if(JSON.stringify(names)!==JSON.stringify(manifest.names))throw Error("Copied database set differs from operator manifest");
 if(!names.length&&scope==="collections")throw Error("Empty copied world data");
 for(const name of names){
   if(!/^[a-z][a-z0-9_-]*$/.test(name))throw Error("Unexpected database name");
   const dir=join(copy,name),stat=await lstat(dir);
   if(!stat.isDirectory()||stat.uid!==process.getuid()||stat.dev!==root.dev)throw Error("Unexpected copied database directory");
   const files=await readdir(dir);
   if(!files.includes("CURRENT")||!files.some(f=>/^MANIFEST-[0-9]+$/.test(f)))throw Error("Missing existing LevelDB manifest");
   for(const file of files){
     const f=await lstat(join(dir,file));
     if(!f.isFile()||f.nlink!==1||f.uid!==process.getuid()||f.dev!==root.dev)throw Error("Non-private or shared copied LevelDB file");
   }
   if(!sameInode(stat,await lstat(dir))||!sameInode(root,await lstat(copy))||mounts!==await mountEvidence(copy))throw Error("Copy identity or mounts changed before database open");
   const db=new ClassicLevel(dir,{createIfMissing:false,keyEncoding:"buffer",valueEncoding:"buffer"});
   try{await db.open();collections.push({name,...await logicalDatabaseSnapshot(db)});}
   finally{await db.close();}
   if(!sameInode(stat,await lstat(dir)))throw Error("Copied database directory changed");
 }
 const finalManifest=await readManifest(manifestPath,scope);
 if(!sameInode(root,await lstat(copy))||mounts!==await mountEvidence(copy)||finalManifest.digest!==manifest.digest||
    JSON.stringify((await readdir(copy)).sort())!==JSON.stringify(names))throw Error("Copy or manifest changed during snapshot");
 return {schema:"native-first-staging-logical-world-v3",worldId:"mcp-test-native-first",scope,manifest_sha256:manifest.digest,collections,
   totalEntries:collections.reduce((sum,c)=>sum+c.entries,0)};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 if(process.argv.length!==5||process.versions.node!=="24.22.3")throw Error("Use exact staging server interpreter, private copy path, explicit scope and trusted manifest");
 const report=await snapshotCopiedWorld(resolve(process.argv[2]),process.argv[3],process.argv[4]);
 console.log(JSON.stringify(report));
}
