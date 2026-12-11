// Diagnostic only. Do not normalize boxed numbers or admit native Colors.
// The constructor must come from the already booted native Foundry runtime.
const numberValueOf=Number.prototype.valueOf;
const tint=/^\/effects\/(0|[1-9]\d*)\/tint$/;
function readOwnPath(root,path){
 let value=root;
 for(const key of path.slice(1).split("/")){
  if(value===null||typeof value!=="object")return undefined;
  const descriptor=Object.getOwnPropertyDescriptor(value,key);
  if(!descriptor||!Object.hasOwn(descriptor,"value"))return undefined;
  value=descriptor.value;
 }
 return value;
}
export function observeNativeTint(root,path,{Color,foundryVersion,systemVersion}={}){
 if(foundryVersion!=="14.371"||systemVersion!=="6.1.0"||!tint.test(path)||
    typeof Color!=="function"||Object.getPrototypeOf(Color)!==Number||
    Object.getPrototypeOf(Color.prototype)!==Number.prototype)return null;
 const value=readOwnPath(root,path);
 if(value===null||typeof value!=="object"||Object.getPrototypeOf(value)!==Color.prototype||
    Reflect.ownKeys(value).length!==0)return null;
 let n;
 try{n=numberValueOf.call(value);}catch{return null;}
 if(!Number.isInteger(n)||n<0||n>0xFFFFFF||Object.is(n,-0))return null;
 return {schema:"foundry-color-observation-v1",path,kind:"native_color_rgb24",
  foundryVersion,systemVersion,rgb24:n,ownPropertyCount:0,runtimeAdmission:false};
}
