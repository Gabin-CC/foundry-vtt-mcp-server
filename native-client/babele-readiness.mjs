// The installed Babele 2.9.1 ready hook explicitly asks to publish source
// lists to world settings. A headless game client is not a publishing client.
// Use the native facade option, not a settings mock or a role override.
export const BABELE_ADAPTER = "babele-2.9.1-native-no-share-v1";
export function waitForBabele(Hooks, runtime = () => globalThis.game, onStage = () => {}) {
  // Only closed, non-sensitive markers leave the worker. Never forward a native error message.
  let dataLoaded = false;
  onStage("waiting_init");
  let facade, wrapper, applied = false, calls = 0, pending = 0, finished = false, failed = false;
  let resolve, reject;
  const ready = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  // An init failure can precede the core ready event.
  ready.catch(() => {});
  const fail = (error, stage) => {
    failed = true;
    if (!finished) { onStage(stage); finished = true; reject(error); }
  };
  const init = Hooks.once("babele.init", value => {
    try {
      const game = runtime();
      if (game?.modules?.get("babele")?.version !== "2.9.1" || game.babele !== value ||
          typeof value?.applyRuntimeTranslations !== "function" ||
          Object.hasOwn(value, "applyRuntimeTranslations"))
        throw Error("Unsupported Babele native facade");
      facade = value;
      onStage("init_seen");
      // Native 2.9.1 init catches internal loading errors and can return false.
      // Observe its real return value; never manufacture readiness or replace the operation.
      if (typeof facade.init === "function") {
        const originalInit = facade.init;
        Object.defineProperty(facade, "init", {configurable:true, writable:true, value:async function(...args) {
          try {
            const result = await originalInit.apply(this,args);
            if (result === false) fail(Error("Babele native init returned false"), dataLoaded ? "init_false_after_data" : "init_false_before_data");
            return result;
          } catch(error) {
            fail(error, dataLoaded ? "init_rejected_after_data" : "init_rejected_before_data");
            throw error;
          }
        }});
      }
      const original = facade.applyRuntimeTranslations;
      wrapper = async function(options = {}) {
        if (this !== facade || runtime()?.babele !== facade ||
            options === null || typeof options !== "object" || Array.isArray(options))
          throw Error("Babele runtime identity or options changed");
        calls++;
        pending++;
        if (!finished) onStage("application_entered");
        try {
          const result = await original.call(this, {...options, shareSources:false});
          applied = true;
          if (!finished) onStage("application_completed");
          return result;
        } catch (error) {
          fail(error, error instanceof TypeError ? "application_type_error" : error instanceof ReferenceError ? "application_reference_error" : error instanceof SyntaxError ? "application_syntax_error" : "application_rejected");
          throw error;
        } finally { pending--; }
      };
      Object.defineProperty(facade, "applyRuntimeTranslations", {
        configurable: true, writable: true, value: wrapper
      });
    } catch (error) { fail(error, "facade_refused"); }
  });
  const data = Hooks.once("babele.dataLoaded", () => {
    dataLoaded = true;
    if (!finished) onStage("data_loaded");
  });
  const done = Hooks.once("babele.ready", () => {
    if (finished) return;
    if (!facade || runtime()?.babele !== facade || facade.applyRuntimeTranslations !== wrapper ||
        !applied || calls !== 1 || pending !== 0) {
      fail(Error("Babele native application not independently observed"), "premature_ready");
      return;
    }
    finished = true;
    onStage("ready_observed");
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
      Hooks.off("babele.dataLoaded", data);
      Hooks.off("babele.ready", done);
    }
  };
}
