/* Paste into the browser console of the isolated Foundry v14.371/dnd5e
 * 6.1.0 staging world after manually creating/advancing a separate actor.
 * No MCP imports, no socket calls, no writes. Return JSON to the operator.
 * Never paste the output in issues or commit the local manifest.
 */
globalThis.captureMcpCharacterOracle = function(actorId){
  if(game.world.title.slice(0,10)!=="[MCP TEST]"||game.version!=="14.371"||game.system.id!=="dnd5e"||game.system.version!=="6.1.0"||!game.user.isGM)
    throw Error("Wrong isolated native UI runtime");
  const actor=game.actors.get(actorId);
  if(!actor||actor.type!=="character"||!actor.name.startsWith("[MCP TEST]"))throw Error("Select the independently prepared fixture");
  const raw=actor.toObject(), s=actor.system, at=s.attributes;
  const sort=x=>[...x].sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
  const list=x=>Array.from(x??[]);
  const idPattern=/^[A-Za-z0-9]{16}$/;
  const sourcePattern=/^Compendium\.[^.]+\.[^.]+\.Item\.[A-Za-z0-9]{16}$/;
  const idSource=new Map();
  for(const item of raw.items){
    const id=item._id, source=item._stats?.compendiumSource, alternate=item.flags?.dnd5e?.sourceId;
    if(!idPattern.test(id??"")||idSource.has(id)||!sourcePattern.test(source??"")||alternate&&alternate!==source)
      throw Error("Reference has missing or ambiguous exact source");
    idSource.set(id,source);
  }
  function ref(x){
    if(typeof x!=="string")return x;
    const absolute=x.match(/^Actor\.([A-Za-z0-9]{16})\.Item\.([A-Za-z0-9]{16})$/);
    if(absolute&&absolute[1]!==actorId)return x;
    const relative=x.match(/^\.Item\.([A-Za-z0-9]{16})$/);
    const id=absolute?.[2]??relative?.[1]??x;
    if(!idSource.has(id)){
      if(absolute||relative)throw Error("Unresolved native reference");
      return x;
    }
    const u=idSource.get(id);
    if([...idSource.values()].filter(v=>v===u).length!==1)throw Error("Ambiguous native reference");
    return u;
  }
  function normalize(x){
    if(Array.isArray(x))return x.map(normalize);
    if(!x||typeof x!=="object")return ref(x);
    const pairs=Object.entries(x).map(([k,v])=>[ref(k),normalize(v)]);
    if(new Set(pairs.map(([k])=>k)).size!==pairs.length)throw Error("Ambiguous normalized native reference");
    return Object.fromEntries(pairs);
  }
  const nonInventory=new Set(["spell","class","subclass","feat","race","background","facility"]);
  const items=raw.items;
  // Independent browser-side observation: do not import the MCP parser.
  // Native 6.1 stores TypeDataField entries by ID; older raw arrays and
  // contiguous numeric exports are readable, but mixed/mismatched keys are not.
  function advancements(item){
    const value=item.system?.advancement;
    let rows;
    if(value==null){
      if(["race","background","class","subclass"].includes(item.type))throw Error("Native origin advancement evidence missing");
      return [];
    }
    if(Array.isArray(value))rows=value;
    else if(typeof value==="object"){
      const pairs=Object.entries(value);
      if(!pairs.length)rows=[];
      else if(pairs.every(([key],i)=>key===String(i)))rows=pairs.map(([,v])=>v);
      else if(pairs.every(([key,v])=>idPattern.test(key)&&v?._id===key))rows=pairs.map(([,v])=>v);
      else throw Error("Malformed native advancement index");
    }else throw Error("Malformed native advancement model");
    if(rows.some(v=>!v||typeof v!=="object"||Array.isArray(v)||!idPattern.test(v._id??"")||typeof v.type!=="string"||!v.type||!Object.hasOwn(v,"value"))||new Set(rows.map(v=>v._id)).size!==rows.length)
      throw Error("Native advancement evidence incomplete or ambiguous");
    return rows;
  }
  const decisions={advancements:sort(items.map(i=>({uuid:idSource.get(i._id),
    advancements:sort(advancements(i).map(v=>({id:v._id,type:v.type,level:v.level??null,value:normalize(v.value)})))})).filter(i=>i.advancements.length))};
  // Independent browser implementation of the observed raw spell links.
  // Never import the server-side projection or infer missing relationships.
  const spellItems=items.filter(i=>i.type==="spell");
  // Use the installed 6.1.0 registry itself. Its first() selection may
  // conceal ambiguity, so require exactly one still-owned native match.
  function nativeSourceTarget(key,spellId){
    if(!key)return null;
    const parts=key.split(":");
    if(parts.length>2||parts.some(p=>!p)||typeof actor.identifiedItems?.get!=="function")
      throw Error("Unverified native spell affiliation registry");
    const matches=actor.identifiedItems.get(key);
    if(matches?.size!==1||typeof matches[Symbol.iterator]!=="function")
      throw Error("Unresolved or ambiguous native spell affiliation");
    const [target]=matches;
    if(!target||target.id===spellId||!idSource.has(target.id)||
       actor.items.filter(p=>p.id===target.id&&p===target).length!==1||
       [...idSource.values()].filter(u=>u===idSource.get(target.id)).length!==1)
      throw Error("Unverified native spell affiliation target");
    return idSource.get(target.id);
  }
  function spellRow(i){
    const s=i.system,f=i.flags?.dnd5e??{};
    if(!Number.isInteger(s.level)||s.level<0||s.level>9||!Number.isInteger(s.prepared)||
       typeof s.method!=="string"||
       !Object.hasOwn(s,"sourceItem")||!Object.hasOwn(s,"ability")||
       !(s.sourceItem===null||typeof s.sourceItem==="string")||
       !(s.ability===null||typeof s.ability==="string"))throw Error("Incomplete native spell affiliation");
    const sourceTarget=nativeSourceTarget(s.sourceItem,i._id);
    function owner(id,grant=false){
      const p=items.find(p=>p._id===id);
      if(!p||p===i||(grant&&p.type==="spell")||[...idSource.values()].filter(u=>u===idSource.get(id)).length!==1)
        throw Error("Unresolved native spell lineage parent");
      return p;
    }
    function grant(value){
      if(value===undefined)return null;
      const m=typeof value==="string"&&/^([A-Za-z0-9]{16})\.([A-Za-z0-9]{16})$/.exec(value);
      if(!m)throw Error("Malformed native spell grant");
      const p=owner(m[1],true);
      if(advancements(p).filter(v=>v._id===m[2]).length!==1)throw Error("Unresolved native spell grant");
      return idSource.get(p._id)+"."+m[2];
    }
    let cache=null;
    if(f.cachedFor!==undefined){
      const m=typeof f.cachedFor==="string"&&/^\.Item\.([A-Za-z0-9]{16})\.Activity\.([A-Za-z0-9]{16})$/.exec(f.cachedFor);
      if(!m||f.advancementOrigin!==undefined||f.advancementRoot!==undefined)throw Error("Malformed native spell Cast");
      const p=owner(m[1]),a=p.system?.activities?.[m[2]];
      if(a?._id!==m[2]||a.type!=="cast"||a.spell?.uuid!==idSource.get(i._id))throw Error("Unresolved native spell Cast");
      cache=idSource.get(p._id)+".Activity."+m[2];
    }
    const origin=grant(f.advancementOrigin),root=grant(f.advancementRoot);
    if((origin===null)!==(root===null))throw Error("Incomplete native spell grant");
    return {uuid:idSource.get(i._id),level:s.level,prepared:s.prepared,method:s.method,source_item:s.sourceItem,
      source_target:sourceTarget,ability:s.ability,grant_origin:origin,grant_root:root,cached_for:cache};
  }
  const spells=sort(spellItems.map(spellRow));
  // Observe the actual native model as well as raw storage. A cached or
  // granted spell can have legitimate native overrides; compare each side
  // to the independently observed counterpart, not raw == prepared.
  const prepared_spells=sort(spellItems.map(rawSpell=>{
    const candidates=actor.items.filter(i=>i.id===rawSpell._id&&i.type==="spell");
    if(candidates.length!==1)throw Error("Missing native prepared spell document");
    const s=candidates[0].system;
    if(typeof s.classIdentifier!=="string"||typeof s.countsPrepared!=="boolean"||
       !Number.isInteger(s.level)||!Number.isInteger(s.prepared)||typeof s.method!=="string"||
       !(s.sourceItem===null||typeof s.sourceItem==="string")||
       !(s.ability===null||typeof s.ability==="string"))throw Error("Incomplete native prepared spell affiliation");
    return {raw:spellRow(rawSpell),class_identifier:s.classIdentifier,counts_prepared:s.countsPrepared,
      source_item:s.sourceItem,source_target:nativeSourceTarget(s.sourceItem,rawSpell._id),
      ability:s.ability,level:s.level,prepared:s.prepared,method:s.method};
  }));
  const equipment=sort(items.filter(i=>!["class","subclass","race","background","feat","spell"].includes(i.type)).map(i=>({uuid:idSource.get(i._id),quantity:i.system.quantity,equipped:i.system.equipped??false,attuned:i.system.attuned??false})));
  const prepared={level:s.details.level,prof:at.prof,hp_max:at.hp.max,ac:at.ac.value,initiative:at.init.total,
    item_uses:sort(actor.items.filter(i=>!["class","facility"].includes(i.type)).map(i=>({uuid:idSource.get(i.id),
      uses:i.system.uses?.max?i.system.uses.max:null,activities:sort(list(i.system.activities).filter(a=>a.uses?.max).map(a=>a.uses.max))}))),
    classes:sort((actor.itemTypes.class??[]).map(c=>({identifier:c.identifier,levels:c.system.levels}))),
    abilities:Object.fromEntries(Object.entries(s.abilities).map(([k,a])=>[k,{value:a.value,mod:a.mod,save:a.save?.value??null,save_proficient:(a.save?.prof?.multiplier??a.proficient??0)>0}])),
    skills:Object.fromEntries(Object.entries(s.skills).map(([k,v])=>[k,{total:v.total,passive:v.passive,proficient:v.proficient??v.value??0}])),
    slots:sort(Object.entries(s.spells??{}).filter(([,v])=>v?.max>0).map(([key,v])=>({key,level:v.level,max:v.max}))),
    spellcasting:at.spell&&Object.keys(actor.spellcastingClasses??{}).length+(at.spellcasting?1:0)?sort(Object.entries(actor.spellcastingClasses??{}).map(([identifier,c])=>({identifier,ability:c.system.spellcasting.ability,dc:c.system.spellcasting.save,attack:c.system.spellcasting.attack,prepared:c.system.spellcasting.preparation?{value:c.system.spellcasting.preparation.value,max:c.system.spellcasting.preparation.max}:null}))):null,
    resources:sort(Object.entries(s.resources??{}).filter(([,v])=>v?.max>0).map(([key,v])=>({key,max:v.max,sr:!!v.sr,lr:!!v.lr}))),
    weapon_proficiencies:{value:sort(list(s.traits.weaponProf.value)),mastery:sort(list(s.traits.weaponProf.mastery?.value)),custom:s.traits.weaponProf.custom||""},
    movement:{...Object.fromEntries(Object.keys(CONFIG.DND5E.movementTypes??{}).map(k=>[k,at.movement[k]??0])),hover:!!at.movement.hover,units:at.movement.units??null},
    defenses:Object.fromEntries(["dr","di","dv","ci"].filter(k=>s.traits[k]).map(k=>[k,sort([...list(s.traits[k].value),...String(s.traits[k].custom||"").split(";").map(x=>x.trim()).filter(Boolean)])])),
    currency:s.currency};
  return JSON.parse(JSON.stringify({method:"manual-native-ui",actor_id:actorId,world_id:game.world.id,core:game.version,system:game.system.version,prepared,decisions,spells,prepared_spells,equipment}));
};
