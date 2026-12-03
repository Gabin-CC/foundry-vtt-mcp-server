const dieOf=cls=>String(cls.system?.hd?.denomination||cls.system?.hitDice||"");
const list=v=>Array.isArray(v)?v:Object.values(v||{});

// An explicit derived maximum is preferred. Otherwise, reconstruct only a
// fully recorded class HP progression without unsupported bonus formulas.
// Never invent a die or use an approximate average for a missing level.
export function recordedHpMaximum(view) {
  const hp=view.system?.attributes?.hp||{};
  if(Number.isSafeInteger(hp.max)&&hp.max>0)return hp.max;
  if(view.type!=="character")throw new Error("No verified maximum HP.");
  const con=view.system?.abilities?.con?.value;
  if(!Number.isFinite(con))throw new Error("Cannot verify Constitution for HP maximum.");
  const mod=Math.floor((con-10)/2);
  const classes=(view.items||[]).filter(i=>i.type==="class");
  if(!classes.length)throw new Error("No verified class HP progression.");
  let total=0,levels=0;
  for(const cls of classes){
    const die=Number(dieOf(cls).slice(1)), level=cls.system?.levels;
    const records=list(cls.system?.advancement).filter(a=>a.type==="HitPoints");
    if(!/^d(6|8|10|12)$/.test(dieOf(cls))||!Number.isSafeInteger(level)||level<1||records.length!==1)
      throw new Error("No verified class HP progression.");
    for(let n=1;n<=level;n++){
      const v=records[0].value?.[n];
      const roll=v==="max"?die:v==="avg"?die/2+1:Number(v);
      if(v==null||v===""||!Number.isSafeInteger(roll)||roll<1||roll>die)
        throw new Error("Missing or invalid recorded Hit Point advancement.");
      total+=Math.max(1,roll+mod);levels++;
    }
  }
  if(levels>20)throw new Error("Unsupported character level for HP maximum.");
  const bonus=v=>{if(v===undefined||v===null||v==="")return 0;
    if(!/^-?\d+$/.test(String(v))||!Number.isSafeInteger(Number(v)))throw new Error("Unsupported HP maximum bonus formula.");
    return Number(v);};
  total+=bonus(hp.bonuses?.level)*levels+bonus(hp.bonuses?.overall)+bonus(hp.tempmax);
  if(!Number.isSafeInteger(total)||total<1)throw new Error("Invalid verified maximum HP.");
  return total;
}

