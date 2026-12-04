// Read-only chronological recipe skeleton. Never infer the historical
// interleaving of class levels or pre-origin ability scores from final totals.
const ident=i=>String(i?.system?.identifier||"").trim().toLowerCase();
const byLevel=i=>Object.values(i?.system?.advancement||{}).find(a=>a.type==="HitPoints")?.value||{};
const UUID=/^Compendium\.[^.]+\.[^.]+\.Item\.[A-Za-z0-9]{16}$/;
const ABIL=["str","dex","con","int","wis","cha"];
const own=(o,k)=>Object.hasOwn(o,k);
export function chronologicalMigrationPlan(actor,{classes,species,backgrounds,available},input={}){
  const owned=(actor.items||[]).filter(i=>i.type==="class");
  const totals=new Map(owned.map(i=>[ident(i),Number(i.system.levels)]));
  const total=[...totals.values()].reduce((a,b)=>a+b,0);
  const primary=owned.find(i=>i._id===actor.system?.details?.originalClass);
  const flags=owned.filter(i=>i.flags?.plutonium?.isPrimaryClass===true).map(ident);
  const recorded=owned.length===1?ident(owned[0]):primary?ident(primary):null;
  const conflict=owned.length>1&&(flags.length>1||(recorded&&flags.length===1&&flags[0]!==recorded));
  const repeat=(id,n)=>Array.from({length:n},()=>id);
  const proposed=recorded?[...repeat(recorded,totals.get(recorded)),...owned.filter(i=>ident(i)!==recorded).flatMap(i=>repeat(ident(i),totals.get(ident(i))))]:null;
  const order=input.class_order??(owned.length===1?proposed:null);
  const sourceOverrides=input.source_choices??{};
  if(!sourceOverrides||typeof sourceOverrides!=="object"||Array.isArray(sourceOverrides))
    throw Error("source_choices must map original root item IDs to exact 2024 UUIDs.");
  const rootRows=[...classes,...species,...backgrounds];
  for(const key of Object.keys(sourceOverrides)){
    const row=rootRows.find(r=>r.id===key);
    if(!row||!UUID.test(sourceOverrides[key]||""))throw Error("Unknown root or malformed source choice: "+key);
    const type=classes.includes(row)?"class":species.includes(row)?"race":"background";
    const choices=available[type]||[];
    const chosen=choices.find(x=>x.uuid===sourceOverrides[key]);
    if(!chosen||(type==="class"&&chosen.identifiant!==row.identifiant))
      throw Error("Source choice does not match the accessible 2024 root type/identity: "+key);
  }
  const sources=row=>row?(sourceOverrides[row.id]||row.source_2024_proposee?.uuid||null):null;
  const pending=[];
  if(conflict)pending.push({code:"conflicting_primary_flags",detail:"Foundry originalClass and Plutonium primary markers must be reviewed; the proposed first class is not proof of historical order."});
  if(!order){
    pending.push({code:"class_order_required",detail:"Provide one class identifier for each character level. The proposed order is an unverified reconstruction option only."});
    return {lecture_seule:true,ordre_historique_connu:false,classe_initiale_enregistree:recorded,indicateurs_plutonium:flags,
      ordre_propose:proposed,ordre_selectionne:null,etapes:[],decisions_requises:pending,pret_pour_creation:false};
  }
  if(!Array.isArray(order)||order.length!==total||order.some(id=>!totals.has(id)))
    throw Error("class_order must contain exactly one known class identifier per character level.");
  for(const [id,n] of totals)if(order.filter(x=>x===id).length!==n)
    throw Error("class_order does not preserve the recorded level total for "+id);
  if(recorded&&order[0]!==recorded)pending.push({code:"primary_class_changed",recorded,selected:order[0],detail:"Explicit reconstruction changes the recorded first class; this is not historical replay."});
  const base=input.abilities;
  if(base!==undefined&&(!base||typeof base!=="object"||Array.isArray(base)||ABIL.some(k=>!Number.isInteger(base[k])||base[k]<3||base[k]>18)))
    throw Error("abilities must contain six explicit pre-origin scores in 3–18.");
  const levels=new Map(),steps=[];
  for(const [index,id] of order.entries()){
    const n=(levels.get(id)||0)+1;levels.set(id,n);
    const row=classes.find(c=>c.identifiant===id);
    const cls=owned.find(c=>ident(c)===id);
    const classSource=sources(row);
    const args={level:n,choices_from:actor._id,apply:false};
    const needed=[];
    if(!classSource)needed.push("class_source");
    if(index===0){
      if(classSource)args.class_source=classSource;
      if(species.length===1&&sources(species[0]))args.species_source=sources(species[0]);else needed.push("species_source");
      if(backgrounds.length===1&&sources(backgrounds[0]))args.background_source=sources(backgrounds[0]);else needed.push("background_source");
      if(base)args.abilities=Object.fromEntries(ABIL.map(k=>[k,base[k]]));else needed.push("abilities");
      if(typeof input.target_name==="string"&&input.target_name.trim())args.name=input.target_name.trim();else needed.push("name");
      if(input.folder)args.folder=input.folder;
      args.hp="avg"; // First character level receives maximum HP regardless of mode.
    }else{
      needed.push("actor");
      if(n===1){if(classSource)args.class_source=classSource;}
      else needed.push("item"); // Resolve the exact newly owned class ID, never use original embedded ID.
      const mode=byLevel(cls)[String(n)];
      if(["avg","max"].includes(mode))args.hp=mode;
      else needed.push("hp");
    }
    const casting=cls.system?.spellcasting?.progression;
    if(casting&&casting!=="none")args.spells="selected";
    else if(casting==="none")args.spells="none";
    else needed.push("spells");
    steps.push({niveau_personnage:index+1,classe:id,niveau_classe:n,outil:index===0?"build_actor":"progress_actor",
      arguments:args,parametres_a_resoudre:[...new Set(needed)],...(index>0&&n>1?{resoudre_item_sur_nouvel_acteur:{type:"class",identifier:id,source:classSource}}:{})});
  }
  return {lecture_seule:true,ordre_historique_connu:owned.length===1,classe_initiale_enregistree:recorded,indicateurs_plutonium:flags,
    ordre_propose:proposed,ordre_selectionne:[...order],etapes:steps,decisions_requises:pending,
    pret_pour_creation:false,note:"Chaque étape reste une simulation. Résoudre les choix, prérequis, sorts et paramètres par niveau avant apply=true. Ne jamais utiliser un ID de classe de l'original comme cible. Les choix ou l'ordre non enregistrés ne constituent pas une preuve historique."};
}
