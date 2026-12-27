// Shared by the build and GM workflows. dnd5e handles deductions, caps and rounding.
// awardCurrency mutates its input and records actual deltas in the results map.
export async function awardCurrency(actor, amounts, Award = globalThis.dnd5e?.applications?.Award) {
  const keys = Object.keys(amounts);
  const balances = {}, applied = {};
  if (!keys.length) return { balances, applied };
  if (!Award?.awardCurrency) throw Error("dnd5e Award.awardCurrency unavailable");
  const previous = { ...actor.system.currency };
  if (keys.some(key => !Number.isFinite(previous[key]))) throw Error("Actor currency unavailable");
  const results = new Map();
  await Award.awardCurrency({ ...amounts }, [actor], { results });
  for (const key of keys) {
    const value = results.get(actor)?.currency?.[key];
    const now = actor.system.currency[key];
    if (!Number.isFinite(value) || now - previous[key] !== value)
      throw Error("Could not verify dnd5e's currency award");
    applied[key] = value;
    balances[key] = now;
  }
  return { balances, applied };
}
