import { withEffects, rollFormula } from "./dnd5e.mjs";

const dieOf=cls=>String(cls.system?.hd?.denomination||cls.system?.hitDice||"");
const list=v=>Array.isArray(v)?v:Object.values(v||{});

// An explicit derived maximum is preferred. Otherwise, reconstruct only a
// fully recorded class HP progression without unsupported bonus formulas.
// Never invent a die or use an approximate average for a missing level.
export function restHpMaximum(actor) {
  const view=withEffects(actor), hp=view.system?.attributes?.hp||{};
  if(Number.isSafeInteger(hp.max)&&hp.max>0)return hp.max;
  if(actor.type!=="character")throw new Error("No verified maximum HP.");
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

export function planHitDice(actor,requested) {
  if(actor.type!=="character"||!Array.isArray(requested)||requested.length>20)
    throw new Error("Hit Point Dice require a character and an ordered array of at most 20 class IDs.");
  const classes=(actor.items||[]).filter(i=>i.type==="class");
  if(!classes.length||classes.some(c=>c.system?.source?.rules!=="2024"))
    throw new Error("Hit Point Dice spending requires D&D 2024 classes.");
  const byId=new Map(classes.map(c=>[c._id,c]));
  const allocated=new Map();
  const dice=requested.map(id=>{
    const cls=byId.get(id);
    const spent=cls?.system?.hd?.spent, level=cls?.system?.levels, die=cls&&dieOf(cls);
    if(!cls||!Number.isSafeInteger(spent)||spent<0||!Number.isSafeInteger(level)||level<1||
      spent>level||!/^d(6|8|10|12)$/.test(die))
      throw new Error("Unverified class Hit Point Dice: "+String(id));
    const next=(allocated.get(id)||0)+1;allocated.set(id,next);
    if(next>level-spent)throw new Error("Insufficient unspent class Hit Point Dice: "+cls.name);
    return {id,name:cls.name,die,spent};
  });
  const hp=actor.system?.attributes?.hp?.value;
  const max=restHpMaximum(actor);
  const con=withEffects(actor).system?.abilities?.con?.value;
  if(!Number.isFinite(hp)||hp<1||hp>max||!Number.isFinite(con))
    throw new Error("Cannot verify HP or Constitution for a Short Rest.");
  return {dice,hp,max,modifier:Math.floor((con-10)/2)};
}

export function rollHitDice(plan,{roll=rollFormula}={}) {
  const spent=new Map(), rolls=[], details=[];
  let hp=plan.hp;
  for(const d of plan.dice){
    if(hp>=plan.max)break;
    const r=roll("1"+d.die+(plan.modifier>=0?"+":"")+plan.modifier,{flavor:d.name+" Hit Point Die"});
    const healed=Math.min(plan.max-hp,Math.max(0,r.total));
    hp+=healed;rolls.push(r);details.push({class_id:d.id,die:d.die,total:r.total,healed});
    spent.set(d.id,(spent.get(d.id)??d.spent)+1);
  }
  return {hp,rolls,details,spent};
}
