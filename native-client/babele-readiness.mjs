// Babele translates compendiums at runtime: wait for it before serving requests (names and options in French),
// and never let the headless client publish Babele's shared sources (a world-setting write when the user is a GM).
export function waitForBabele(Hooks) {
  let resolve, reject;
  const ready = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  ready.catch(() => {});
  let facade = null;
  const init = Hooks.once("babele.init", babele => {
    facade = babele;
    const initialize = babele?.init;
    if (typeof initialize === "function") Object.defineProperty(babele, "init", { configurable: true, writable: true,
      value: async function(...args) {
        const result = await initialize.apply(this, args);
        if (typeof args[0] === "function" && result === false) reject(new Error("Babele initialization failed"));
        return result;
      } });
    const original = babele?.applyRuntimeTranslations;
    if (typeof original !== "function") { reject(new Error("Babele runtime API unavailable")); return; }
    Object.defineProperty(babele, "applyRuntimeTranslations", { configurable: true, writable: true,
      value: async function(options = {}) {
        try { return await original.call(this, { ...(options ?? {}), shareSources: false }); }
        catch (error) { reject(error); throw error; }
      } });
  });
  const done = Hooks.once("babele.ready", () => resolve());
  return { ready, close() {
    Hooks.off("babele.init", init); Hooks.off("babele.ready", done);
    if (facade && Object.hasOwn(facade, "init")) delete facade.init;   // shareSources:false stays
  } };
}
