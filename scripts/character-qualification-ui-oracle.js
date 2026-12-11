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
  const idSource=new Map(raw.items.map(i=>[i._id,i._stats?.compendiumSource]));
  const sourcePattern=/^Compendium\.[^.]+\.[^.]+\.Item\.[A-Za-z0-9]{16}$/;
  if([...idSource.values()].some(u=>!sourcePattern.test(u??"")))throw Error("Reference has missing exact source");
  function ref(x){
    if(typeof x!=="string")return x;
    const id=x.match(/^Actor\.[A-Za-z0-9]{16}\.Item\.([A-Za-z0-9]{16})$/)?.[1]??x;
    if(!idSource.has(id))return x;
    const u=idSource.get(id);
    if([...idSource.values()].filter(v=>v===u).length!==1)throw Error("Ambiguous native reference");
    return u;
  }
  const normalize=x=>Array.isArray(x)?x.map(normalize):x&&typeof x==="object"?Object.fromEntries(Object.entries(x).map(([k,v])=>[ref(k),normalize(v)])):ref(x);
  const nonInventory=new Set(["spell","class","subclass","feat","race","background","facility"]);
  const items=raw.items;
  const decisions={advancements:sort(items.filter(i=>i.system.advancement?.length).map(i=>({uuid:idSource.get(i._id),
    advancements:sort(i.system.advancement.map(v=>({id:v._id,type:v.type,level:v.level??null,value:normalize(v.value)})))})))};
  const spells=sort(items.filter(i=>i.type==="spell").map(i=>({uuid:idSource.get(i._id),level:i.system.level,prepared:i.system.prepared,method:i.system.method})));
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
  return JSON.parse(JSON.stringify({method:"manual-native-ui",actor_id:actorId,world_id:game.world.id,core:game.version,system:game.system.version,prepared,decisions,spells,equipment}));
};
