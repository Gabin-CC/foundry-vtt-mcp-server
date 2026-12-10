// Validate eligibility, never execute a rest or spend dice.
import { STATUS as S, report } from "./rules-compliance.mjs";
import { issue } from "./rules-admission.mjs";
const RULE="https://www.dndbeyond.com/sources/dnd/br-2024/rules-glossary";
export function restEligibility(actor,{type,hitDice=[],gm=false}={}) {
  const d=(code,status,extra={})=>issue(code,status,RULE,extra);
  const ds=[];
  if(!["short","long"].includes(type)) return report([d("rest_type",S.FAIL)]);
  const hp=actor?.system?.attributes?.hp?.value;
  ds.push(d("rest_start_hp",!Number.isFinite(hp)?S.UNKNOWN:hp>=1?S.OK:S.FAIL,{observed:hp??null,constraint:1}));
  if(hitDice.length&&type!=="short") ds.push(d("rest_dice_wrong_type",S.FAIL));
  if(hitDice.length) {
    const classes=Array.from(actor?.system?.attributes?.hd?.classes??[]);
    const counts=new Map();
    for(const id of hitDice) counts.set(id,(counts.get(id)??0)+1);
    for(const [id,count] of counts) {
      const cls=classes.find(c=>c.id===id), hd=cls?.system?.hd;
      if(!hd||!Number.isInteger(hd.value)||!hd.denomination) {
        ds.push(d("rest_dice_availability_unverified",S.UNKNOWN,{document:id})); continue;
      }
      ds.push(d("rest_dice_availability",count<=hd.value?S.OK:S.FAIL,{document:id,observed:count,constraint:hd.value}));
      // Native rollHitDie selects by denomination, not class ID. Do not silently spend a different class's dice.
      if(classes.some(c=>c.id!==id&&c.system?.hd?.denomination===hd.denomination&&
          (!Number.isInteger(c.system.hd.value)||c.system.hd.value>0)))
        ds.push(d("rest_dice_class_ambiguous",S.UNKNOWN,{document:id}));
    }
  }
  // No trusted rest-time/interruption journal exists. A GM may adjudicate context, but the
  // result is not proof of legality; a player cannot grant themselves an exception.
  ds.push(d("rest_context_unverified",S.GM,{blocking:!gm,
    corrective_action:"GM must adjudicate rest duration, interruption and long-rest interval."}));
  return report(ds);
}
