// Parent-only opt-in for the separately prepared Node 26 qualification runtime.
// Do not forward arbitrary loader environment to a permission-restricted child.
import {lstatSync,readdirSync} from "node:fs";
import {posix} from "node:path";
const safe=s=>s?.uid===0&&(s.mode&0o022)===0;
export function validateNativeLoaderDirectory(directory,fs={lstatSync,readdirSync}){
  if(typeof directory!=="string"||directory==="/"||!directory.startsWith("/")||
    posix.resolve(directory)!==directory||/[:;\s\x00]/.test(directory))
    throw Error("Invalid native qualification library directory");
  const parts=directory.split("/").filter(Boolean);
  for(let i=0;i<=parts.length;i++){
    const path="/"+parts.slice(0,i).join("/");
    const stat=fs.lstatSync(path);
    if(!safe(stat)||!stat.isDirectory())throw Error("Native qualification library path is not root-controlled");
  }
  const names=fs.readdirSync(directory);
  if(names.length!==1||names[0]!=="libatomic.so.1")
    throw Error("Native qualification library directory must contain only libatomic.so.1");
  const library=fs.lstatSync(posix.join(directory,"libatomic.so.1"));
  if(!safe(library)||!library.isFile()||library.nlink!==1||library.size<=0)
    throw Error("Native qualification library is not a protected regular file");
  return directory;
}
export function nativeQualificationLoaderEnv(qualification=false,env=process.env,platform=process.platform,node=process.versions.node){
  const directory=env.FOUNDRY_NATIVE_QUALIFICATION_LIBATOMIC_DIR;
  if(directory===undefined)return {};
  if(qualification!==true)throw Error("Native qualification loader is forbidden for an ordinary worker");
  if(platform!=="linux"||node!=="26.14.0"||env.LD_LIBRARY_PATH!==directory)
    throw Error("Native qualification loader requires explicit matching Node 26.14.0 environment");
  return {LD_LIBRARY_PATH:validateNativeLoaderDirectory(directory)};
}
