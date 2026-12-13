// Runs under the caller's native Foundry session, before constructing the advancement manager.
// No writes; no alternate engine; no lookups using a different identity.
import {exactOwnedRef as embeddedSource,runtimeAdmissionReport as admitDocument} from "./source-policy.mjs";
import { checkClassProgress, STATUS } from "./rules-compliance.mjs";

// Minimal reviewed regulatory constraints, not a progression table. Basic Rules 2024,
// Creating a Character / Character Classes; EFA Artificer primary ability: official class catalogue.
export const CLASS_PRIMARY = Object.freeze({
  barbarian: "str", bard: "cha", cleric: "wis", druid: "wis", fighter: "str|dex",
  monk: "dex&wis", paladin: "str&cha", ranger: "dex&wis", rogue: "dex",
  sorcerer: "cha", warlock: "cha", wizard: "int", artificer: "int"
});
export function classFacts(doc) {
  const primary = doc.system?.primaryAbility;
  const edition = doc._source?.system?.source?.rules;
  const id = doc.system?.identifier ?? doc.identifier;
  const rule = Object.hasOwn(CLASS_PRIMARY, id) ? CLASS_PRIMARY[id] : null;
  if (!rule || edition !== "2024") return { uuid: doc.uuid, edition };
  const keys = rule.split(/[|&]/), all = !rule.includes("|");
  const declared = primary?.value ? [...primary.value] : [];
  // A contradictory native declaration is evidence of a source defect; fail closed.
  // Empty metadata is not a waiver: the reviewed rule still applies.
  const contradiction = declared.length && (declared.length !== keys.length ||
    keys.some(k => !declared.includes(k)) || (keys.length > 1 && primary.all !== all));
  return { uuid: doc.uuid, edition, primary: contradiction ? null : { keys, all } };
}

export async function classProgressPreflight(actor, incoming = null) {
  const classes = Array.from(actor.itemTypes.class ?? []);
  const abilities = Object.fromEntries(Object.entries(actor.system.abilities ?? {}).map(([key, data]) => {
    const base = actor._source?.system?.abilities?.[key]?.value;
    // Do not assume a temporary effect is legally eligible. A difference across the threshold
    // needs official clarification and historical/current evidence, not an arbitrary score.
    const score = data.value;
    return [key, Number.isInteger(base) && Number.isInteger(score) &&
      (base >= 13) === (score >= 13) ? score : null];
  }));
  const facts = [];
  if (incoming && classes.length) {
    for (const owned of classes) {
      const uuid = embeddedSource(owned);
      let canonical;
      try { if (uuid) canonical = await fromUuid(uuid); } catch { /* explicit unknown below */ }
      if ((await admitDocument(canonical,uuid,game.user,"class")).blocking || canonical.identifier !== owned.identifier) {
        facts.push({ uuid: owned.uuid });
        continue;
      }
      facts.push(classFacts(canonical));
    }
  }
  const result = checkClassProgress({ level: actor.system.details?.level, classes: incoming ? facts.length ?
    facts : classes.map(classFacts) : [], incoming: incoming ? classFacts(incoming) : null,
    abilities, adding: !!incoming });
  return result.blocking ? { status: "invalid_decision",
    errors: result.diagnostics.filter(d => d.status !== STATUS.OK).map(d => d.code),
    compliance: result } : null;
}
