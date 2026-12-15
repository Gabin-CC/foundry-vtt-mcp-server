// A class's spellcasting as dnd5e models it: its spell list in the registry and its highest spell level,
// computed by dnd5e's own spellcasting model for that class alone (no second slot table).
// Reuse D&D5e's own slot model and registry. This is the same single-class
// view used by spellbookFor; no second progression or spell slot table.
export function nativeSpellClassFacts(actor,identifier,cls,{registry,models}={}) {
  const sc=cls?.spellcasting??cls?.system?.spellcasting;
  const sub=cls?.subclass;
  const viaSubclass=Boolean(sub&&(sub.system.spellcasting?.progression??"none")!=="none");
  const listType=viaSubclass?"subclass":"class", listId=viaSubclass?sub.identifier:identifier;
  const model=models?.[sc?.type];
  const result={sc,listType,listId,list:registry?.forType?.(listType,listId),maxLevel:null};
  if(!["spell","pact"].includes(sc?.type)||!model?.slots||
    typeof model.computeProgression!=="function"||typeof model.calculateSlots!=="function") return result;
  const progression={[model.key]:0};
  model.computeProgression(progression,actor,cls,sc,1);
  const slots=model.calculateSlots(progression[model.key]);
  if(!slots||typeof slots!=="object") return result;
  const levels=Object.entries(slots).filter(([,n])=>n>0).map(([l])=>Number(l));
  if(levels.some(l=>!Number.isInteger(l)||l<0||l>9)) return result;
  result.maxLevel=Math.max(0,...levels);
  return result;
}
