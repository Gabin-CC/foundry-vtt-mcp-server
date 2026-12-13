// The installed Babele 2.9.1 ready hook explicitly asks to publish source
// lists to world settings. A headless game client is not a publishing client.
// Use the native facade option, not a settings mock or a role override.
export const BABELE_ADAPTER = "babele-2.9.1-native-no-share-v1";
export function waitForBabele(Hooks, runtime = () => globalThis.game) {
  let facade, wrapper, applied = false, calls = 0, pending = 0, finished = false, failed = false;
  let resolve, reject;
  const ready = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  // An init failure can precede the core ready event.
  ready.catch(() => {});
  const fail = error => {
    failed = true;
    if (!finished) { finished = true; reject(error); }
  };
  const init = Hooks.once("babele.init", value => {
    try {
      const game = runtime();
      if (game?.modules?.get("babele")?.version !== "2.9.1" || game.babele !== value ||
          typeof value?.applyRuntimeTranslations !== "function" ||
          Object.hasOwn(value, "applyRuntimeTranslations"))
        throw Error("Unsupported Babele native facade");
      facade = value;
      const original = facade.applyRuntimeTranslations;
      wrapper = async function(options = {}) {
        if (this !== facade || runtime()?.babele !== facade ||
            options === null || typeof options !== "object" || Array.isArray(options))
          throw Error("Babele runtime identity or options changed");
        calls++;
        pending++;
        try {
          const result = await original.call(this, {...options, shareSources:false});
          applied = true;
          return result;
        } catch (error) {
          fail(error);
          throw error;
        } finally { pending--; }
      };
      Object.defineProperty(facade, "applyRuntimeTranslations", {
        configurable: true, writable: true, value: wrapper
      });
    } catch (error) { fail(error); }
  });
  const done = Hooks.once("babele.ready", () => {
    if (finished) return;
    if (!facade || runtime()?.babele !== facade || facade.applyRuntimeTranslations !== wrapper ||
        !applied || calls !== 1 || pending !== 0) {
      fail(Error("Babele native application not independently observed"));
      return;
    }
    finished = true;
    resolve(BABELE_ADAPTER);
  });
  return {
    ready,
    check() {
      if (!finished || failed || pending !== 0 || !applied || !facade || runtime()?.babele !== facade ||
          facade.applyRuntimeTranslations !== wrapper ||
          runtime()?.modules?.get("babele")?.version !== "2.9.1")
        throw Error("Babele native adapter unavailable or changed");
    },
    close() {
      Hooks.off("babele.init", init);
      Hooks.off("babele.ready", done);
    }
  };
}
