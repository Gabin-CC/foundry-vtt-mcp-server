// A restricted, lossless encoding for native plain-data snapshots.
// Raw CLI/server JSON remains on its original digest contract. This format is
// not an encoder for arbitrary Foundry DataModels or executable JS objects.
import {rawItemDigest} from "./workspace-proof-preflight.mjs";
export const NATIVE_VALUE_FORMAT="native-plain-values-v1";
const fail=(reason="invalid_encoding",path="")=>{
 throw Object.assign(Error("Unsupported native projection value"),{projectionReason:reason,projectionPath:path});
};
const pointer=k=>String(k).replaceAll("~","~0").replaceAll("/","~1");
const own=(o,k)=>Object.hasOwn(o,k);
const MAX_DEPTH=100, MAX_NODES=200000;
export function encodeNativeValue(value){
 let nodes=0;
 const visited=new WeakSet();
 function visit(v,depth,path){
  if(++nodes>MAX_NODES||depth>MAX_DEPTH)fail("capture_limit",path);
  if(v===undefined)return ["undefined"];
  if(v===null)return ["null"];
  if(typeof v==="string"||typeof v==="boolean")return [typeof v,v];
  if(typeof v==="number"){
   if(!Number.isFinite(v))fail("nonfinite_number",path);
   return ["number",Object.is(v,-0)?"-0":String(v)];
  }
  if(typeof v!=="object")fail("unsupported_"+typeof v,path);
  if(visited.has(v))fail("cycle_or_shared_reference",path);
  visited.add(v);
  {
   const array=Array.isArray(v),proto=Object.getPrototypeOf(v);
   if(array?proto!==Array.prototype:proto!==Object.prototype&&proto!==null)fail("non_plain_prototype",path);
   const descriptors=Object.getOwnPropertyDescriptors(v);
   if(Reflect.ownKeys(descriptors).some(k=>typeof k!=="string"))fail("symbol_key",path);
   function field(k){
    const d=descriptors[k];
    const next=path+"/"+pointer(k);
    if(!d)fail("missing_array_element",next);
    if(!d.enumerable)fail("nonenumerable_property",next);
    if(!own(d,"value"))fail("accessor",next);
    return visit(d.value,depth+1,next);
   }
   if(array){
    // No holes, extra properties, accessors or hidden properties.
    if(v.length>MAX_NODES||Object.keys(descriptors).length!==v.length+1)fail("array_shape",path);
    return ["array",Array.from({length:v.length},(_,i)=>field(String(i)))];
   }
   return [proto===null?"null-object":"object",Object.keys(descriptors).sort().map(k=>[k,field(k)])];
  }
 }
 return visit(value,0,"");
}
export function decodeNativeValue(encoded){
 let nodes=0;
 function decode(n,depth){
  if(++nodes>MAX_NODES||depth>MAX_DEPTH||!Array.isArray(n)||!n.length)fail();
  const [tag,v]=n;
  if(tag==="undefined"&&n.length===1)return undefined;
  if(tag==="null"&&n.length===1)return null;
  if(n.length!==2)fail();
  if(tag==="string"&&typeof v==="string"||tag==="boolean"&&typeof v==="boolean")return v;
  if(tag==="number"&&typeof v==="string"){
   const x=Number(v);
   if(Number.isFinite(x)&&(v==="-0"||String(x)===v))return x;
   fail();
  }
  if(tag==="array"&&Array.isArray(v)&&v.length<=MAX_NODES)return v.map(x=>decode(x,depth+1));
  if((tag==="object"||tag==="null-object")&&Array.isArray(v)&&v.length<=MAX_NODES){
   const o=tag==="object"?{}:Object.create(null);let prior=null;
   for(const pair of v){
    if(!Array.isArray(pair)||pair.length!==2||typeof pair[0]!=="string"||
       prior!==null&&prior>=pair[0])fail();
    prior=pair[0];
    Object.defineProperty(o,prior,{value:decode(pair[1],depth+1),enumerable:true,writable:true,configurable:true});
   }
   return o;
  }
  fail();
 }
 const decoded=decode(encoded,0);
 // Reject any noncanonical, lossy or ambiguous input representation.
 if(rawItemDigest(encodeNativeValue(decoded))!==rawItemDigest(encoded))fail();
 return decoded;
}
export function nativeValueDigest(value){return rawItemDigest([NATIVE_VALUE_FORMAT,encodeNativeValue(value)]);}
