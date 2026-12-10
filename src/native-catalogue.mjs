// Server-owned configuration, never a tool argument. No private catalogue is committed.
import fs from "node:fs/promises";
export async function loadNativeCatalogue(world,filename=process.env.FOUNDRY_NATIVE_CATALOGUE_PATH) {
  if(!filename)return null;
  const stat=await fs.stat(filename);
  if(!stat.isFile()||stat.size>2_000_000)throw new Error("Native catalogue size/type invalid.");
  const text=await fs.readFile(filename,"utf8");
  if(Buffer.byteLength(text)>2_000_000)throw new Error("Native catalogue size invalid.");
  const data=JSON.parse(text);
  if(data.version!==1||typeof data.revision!=="string"||!data.revision||data.world_id!==world||!Array.isArray(data.entries)||data.entries.length>10000)
    throw new Error("Native catalogue version/world/entries invalid.");
  const seen=new Set(),entries=[];
  for(const e of data.entries){
    if(!e||!/^Compendium\.[^.]+\.[^.]+\.Item\.[A-Za-z0-9]{16}$/.test(e.uuid??"")||seen.has(e.uuid)||
      !["class","subclass","race","background","feat","spell","weapon","equipment","consumable","tool","loot"].includes(e.kind)||
      e.edition!=="2024"||!["official","verified_import","verified_correction"].includes(e.origin))
      throw new Error("Native catalogue entry invalid or duplicate.");
    seen.add(e.uuid);entries.push({uuid:e.uuid,kind:e.kind,edition:e.edition,origin:e.origin,book:e.book,replaces:e.replaces,reviewRef:e.reviewRef});
  }
  return {version:1,world_id:world,revision:data.revision,entries};
}
