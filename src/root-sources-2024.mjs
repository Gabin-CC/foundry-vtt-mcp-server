// Shared character-origin catalogue. A book label is evidence of declared
// provenance, not proof that imported mechanics are a perfect transcription.
import { book2024 } from "./book-sources.mjs";
const UUID=/^Compendium\.([^.]+\.[^.]+)\.Item\.([A-Za-z0-9]{16})$/;
const ROOTS=new Set(["class","subclass","race","background"]);
export const rootIdentifier=doc=>String(doc?.system?.identifier||"").trim().toLowerCase();
export const parentIdentifier=doc=>String(doc?.system?.classIdentifier||"").trim().toLowerCase();
export function publisherRootPack(pack){
  return pack?.type==="Item"&&(
    (["dnd5e.classes24","dnd5e.origins24"].includes(pack.id)&&(!pack.packageName||pack.packageName==="dnd5e"))||
    (String(pack.id||"").startsWith("dnd-players-handbook.")&&(!pack.packageName||pack.packageName==="dnd-players-handbook")));
}
export function rootEvidence2024(pack,doc){
  if(!pack||pack.type!=="Item"||!ROOTS.has(doc?.type)||doc.system?.source?.rules!=="2024")
    return {ok:false,reason:"Expected a character origin declaring D&D 2024 rules."};
  if(doc.type==="subclass"&&(!rootIdentifier(doc)||!parentIdentifier(doc)))
    return {ok:false,reason:"Subclass identifier or parent class is missing."};
  if(publisherRootPack(pack))return {ok:true,kind:"publisher",book:"dnd5e 2024"};
  if(String(pack.id).startsWith("dnd5e.")||String(pack.id).startsWith("dnd-players-handbook."))
    return {ok:false,reason:"Untrusted publisher pack identity or edition."};
  const book=book2024(doc);
  if(!book.ok)return book;
  if(String(pack.id).startsWith("correctifs-dnd5e-2024.")){
    const c=doc.flags?.vecna?.custom;
    if((pack.packageName&&pack.packageName!=="correctifs-dnd5e-2024")||!UUID.test(c?.remplace||"")||
      c.remplace.startsWith("Compendium.correctifs-dnd5e-2024.")||!c.maintenu||!Number.isInteger(c.version)||c.version<1)
      return {ok:false,reason:"Maintained correction has no valid replacement provenance."};
    return {ok:true,kind:"maintained",book:book.book,replaces:c.remplace};
  }
  return {ok:true,kind:"book_import",book:book.book};
}
export async function discoverRootSources2024(fs,{type,parent}={}){
  const packs=((await fs.worldData()).packs||[]).filter(p=>p.type==="Item");
  const rows=[],rejected=[],failures=[];
  // Index only: never download full unrelated Item packs. Verify exact
  // document identity and provenance again when a choice is selected.
  for(const pack of packs){
    if(String(pack.id).startsWith("dnd5e.")&&!publisherRootPack(pack))continue;
    let index;
    try{
      index=await fs.doc("get","Item",{pack:pack.id,query:{},index:true,indexFields:[
        "_id","name","type","system.identifier","system.classIdentifier","system.source.rules",
        "system.source.book","flags.plutonium.source","flags.vecna.custom"]});
      if(!Array.isArray(index))throw Error("Invalid index");
    }catch{failures.push({code:"compendium_inaccessible",pack:pack.id});continue;}
    for(const doc of index){
      if(!ROOTS.has(doc?.type)||(type&&doc.type!==type)||
        (parent&&parentIdentifier(doc)!==parent)||!/^[A-Za-z0-9]{16}$/.test(doc._id||""))continue;
      const evidence=rootEvidence2024(pack,doc);
      const entry={...doc,__pack:pack.id,__evidence:evidence};
      (evidence.ok?rows:rejected).push(entry);
    }
  }
  const byUuid=(a,b)=>(a.__pack+"."+a._id).localeCompare(b.__pack+"."+b._id);
  return {rows:rows.sort(byUuid),rejected:rejected.sort(byUuid),failures,packs};
}
export async function loadRoot2024(fs,uuid,{type,parent,load}={}){
  const m=UUID.exec(uuid||"");
  if(!m)throw Error("Expected an exact 2024 character-origin compendium UUID.");
  const pack=((await fs.worldData()).packs||[]).find(p=>p.id===m[1]&&p.type==="Item");
  if(!pack)throw Error("The exact source compendium "+m[1]+" is unavailable.");
  if(typeof load!=="function")throw Error("Source loader required.");
  const doc=await load(fs,uuid);
  if(!doc||doc.__pack!==m[1]||doc._id!==m[2])throw Error("The exact source compendium "+m[1]+" is unavailable; refusing cross-pack fallback.");
  if(type&&doc.type!==type)throw Error(uuid+" is "+doc.type+", expected "+type+".");
  if(type==="subclass"&&parent!==undefined&&(!parent||parentIdentifier(doc)!==parent))throw Error("Subclass does not belong to the selected class: "+uuid);
  const evidence=rootEvidence2024(pack,doc);
  if(!evidence.ok)throw Error(uuid+": "+evidence.reason);
  if(evidence.kind==="maintained"){
    const original=await loadRoot2024(fs,evidence.replaces,{type:doc.type,parent:doc.type==="subclass"?parentIdentifier(doc):undefined,load});
    if(original.evidence.kind==="maintained"||original.evidence.book!==evidence.book)
      throw Error("Maintained correction does not match the original book source.");
  }
  return {doc,uuid,evidence};
}
