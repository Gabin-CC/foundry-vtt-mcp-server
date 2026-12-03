import { withEffects, rollFormula } from "./dnd5e.mjs";
import { recordedHpMaximum } from "./character-hp.mjs";

const dieOf=cls=>String(cls.system?.hd?.denomination||cls.system?.hitDice||"");

export function restHpMaximum(actor) { return recordedHpMaximum(withEffects(actor)); }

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
