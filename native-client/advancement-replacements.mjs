// dnd5e 6.1.0 ItemChoiceFlow radio -> selection adapter. No persisted document operations.
export function replacementOptions(adv, level, sections) {
  const prior = sections.filter(s => !s.isCurrentLevel).flatMap(s => s.items ?? []);
  return prior.filter(i => !i.previouslyReplaced && !i.replaced && adv.actor.items.get(i.id))
    .flatMap(i => Object.entries(adv.value.added ?? {}).filter(([l, entries]) =>
      Number(l) < level && entries[i.id] === i.uuid).map(([l]) => ({ level: Number(l), uuid: i.uuid, name: i.name })))
    .filter((o, _, all) => all.filter(p => p.level === o.level && p.uuid === o.uuid).length === 1);
}
export function resolveOriginal(flow, replace) {
  if (!replace || typeof replace !== "object" || Array.isArray(replace) ||
      Object.keys(replace).some(k => !["level","uuid"].includes(k)) ||
      !Number.isInteger(replace.level) || replace.level < 0 || replace.level >= flow.level ||
      typeof replace.uuid !== "string") throw new Error("replace must identify a prior level and source UUID");
  const adv = flow.advancement;
  const ids = Object.entries(adv.value.added?.[replace.level] ?? {}).filter(([id, uuid]) =>
    uuid === replace.uuid && adv.actor.items.get(id)).map(([id]) => id);
  if (ids.length !== 1) throw new Error("Original choice is missing or ambiguous");
  return ids[0];
}
export async function beginReplacement(flow, replace, apply = flow.advancement.apply.bind(flow.advancement)) {
  const id = resolveOriginal(flow, replace);
  await apply(flow.level, { replace: id, previousItems: flow.retained });
  const record = flow.advancement.value.replaced?.[flow.level];
  if (record?.original !== id || Number(record.level) !== replace.level ||
      flow.advancement.actor.items.get(id) || !flow.advancement.getCounts(flow.level).replacement)
    throw new Error("Native replacement did not retain the expected original");
  return id;
}
export async function finishReplacement(flow, replace, value, options, apply = flow.advancement.apply.bind(flow.advancement)) {
  const old = await beginReplacement(flow, replace, apply);
  return completeReplacement(flow, old, value, options, apply);
}
export async function completeReplacement(flow, old, value, options = {}, apply = flow.advancement.apply.bind(flow.advancement)) {
  const adv = flow.advancement;
  // The native apply implementation records firstCreatedItem as the replacement.
  await apply(flow.level, value, options);
  const record = adv.value.replaced?.[flow.level];
  const added = adv.value.added?.[flow.level] ?? {};
  if (record?.original !== old || !record.replacement ||
      !adv.actor.items.get(record.replacement) || adv.actor.items.get(old) ||
      !adv.getCounts(flow.level).full ||
      (value.selected ?? []).some(uuid => Object.entries(added).filter(([id, source]) => source === uuid && adv.actor.items.get(id)).length < value.selected.filter(s=>s===uuid).length))
    throw new Error("Native replacement failed or rejected a selected option");
}
