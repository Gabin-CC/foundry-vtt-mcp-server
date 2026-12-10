// Runs under the caller's native Foundry session, before constructing the advancement manager.
// No writes; no alternate engine; no lookups using a different identity.
import { checkClassProgress, STATUS } from "./rules-compliance.mjs";

function classFacts(doc) {
  const primary = doc.system?.primaryAbility;
  return { uuid: doc.uuid, edition: doc._source?.system?.source?.rules,
    primary: { keys: primary?.value ? [...primary.value] : null, all: primary?.all } };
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
      const uuid = owned._stats?.compendiumSource;
      let canonical;
      try { if (uuid) canonical = await fromUuid(uuid); } catch { /* explicit unknown below */ }
      if (!canonical?.pack || canonical.uuid !== uuid || canonical.type !== "class" ||
          !canonical.testUserPermission(game.user, "OBSERVER") || canonical.identifier !== owned.identifier) {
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
