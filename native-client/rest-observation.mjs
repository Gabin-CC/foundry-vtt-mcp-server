// dnd5e 6.1.0 Actor5e.initiateRest can spend automatic hit dice before
// preRestCompleted, and a veto at preRestCompleted returns the calculated result.
// A returned object alone is therefore neither a safe preview nor completion proof.
// A preview therefore disables automatic hit dice, chat, time and bastion advance, and vetoes completion.
export async function observeNativeRest(actor, type, apply, config, hooks = globalThis.Hooks) {
  const options = { ...config };
  if (!apply) Object.assign(options, {
    autoHD: false, chat: false, advanceTime: false, advanceBastionTurn: false
  });
  const pre = [], completed = [], registrations = [];
  const matches = (subject, result, context) =>
    subject === actor && result && context?.type === type && result.type === type;
  try {
    registrations.push(["dnd5e.restCompleted", hooks.on("dnd5e.restCompleted", (subject, result, context) => {
      if (matches(subject, result, context)) completed.push(result);
    })]);
    if (!apply) registrations.push(["dnd5e.preRestCompleted", hooks.on("dnd5e.preRestCompleted", (subject, result, context) => {
      if (subject !== actor) return;
      if (matches(subject, result, context)) pre.push(result);
      return false;
    })]);
    const result = await actor[type === "long" ? "longRest" : "shortRest"](options);
    if (!result) throw new Error("dnd5e did not start the rest");
    if (apply ? completed.length !== 1 || completed[0] !== result
      : pre.length !== 1 || pre[0] !== result || completed.length !== 0) {
      throw new Error("Native rest completion unverified; inspect Foundry state before retrying");
    }
    return result;
  } finally {
    for (const [event, id] of registrations) hooks.off(event, id);
  }
}
