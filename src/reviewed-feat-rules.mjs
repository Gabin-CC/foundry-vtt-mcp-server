// Reviewed PHB 2024 ability increments and prerequisite data.
const ABIL=["str","dex","con","int","wis","cha"];
const MENTAL=["int","wis","cha"],PHYSICAL=["str","dex"];
// PHB 2024 pp. 204–209. These are reviewed constraints, not a generic
// inference from empty system.prerequisites.items or translated prose.
export const REVIEWED_FEATS=Object.freeze({
  "war-caster":{page:209,allowed:MENTAL,spellcasting:true},
  "spell-sniper":{page:208,allowed:MENTAL,spellcasting:true},
  "resilient":{page:206,allowed:ABIL,resilient:true},
  "telepathic":{page:208,allowed:MENTAL},
  "great-weapon-master":{page:204,allowed:["str"],groups:[["str"]]},
  "sentinel":{page:207,allowed:PHYSICAL,groups:[PHYSICAL]},
  "shield-master":{page:207,allowed:["str"],shield:true},
  "mounted-combatant":{page:205,allowed:["str","dex","wis"]}
});
