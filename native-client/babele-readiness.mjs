// Installed Babele 2.9.1: use the native facade option, not a settings mock or role override.
// Diagnostic snapshots are closed metadata only: no messages, stacks, paths, or data.
export const BABELE_ADAPTER = "babele-2.9.1-native-no-share-v1";
const markers=["initHook","dataLoaded","applicationEntered","applicationResolved","readyHook"];
const outcomes=new Set(["not_observed","pending","true","false","rejected","unexpected"]);
const categories=new Set(["none","unsupported_facade","identity_or_options","application_error",
  "init_false_before_data","init_false_after_data","init_false_after_application","init_rejected",
  "init_unexpected_result","init_multiple_callbacks","ready_without_application","adapter_changed","boot_aborted"]);
const kinds=new Set(["none","permission_denied","type_error","reference_error","syntax_error","error","non_error"]);
function errorKind(error){
  try{
    if(error?.code==="ERR_ACCESS_DENIED")return "permission_denied";
    if(error instanceof TypeError)return "type_error";
    if(error instanceof ReferenceError)return "reference_error";
    if(error instanceof SyntaxError)return "syntax_error";
    return error instanceof Error?"error":"non_error";
  }catch{return "non_error";}
}
// Re-validate before inclusion in an IPC error. Never stringify an arbitrary exception or object.
export function formatBabeleDiagnostic(snapshot, error){
  if(!snapshot||markers.some(key=>typeof snapshot[key]!=="boolean")||
     !outcomes.has(snapshot.initResult)||!categories.has(snapshot.category)||!kinds.has(snapshot.errorKind))return "";
  const category=snapshot.category==="none"?"boot_aborted":snapshot.category;
  const kind=snapshot.errorKind==="none"&&snapshot.category==="none"?errorKind(error):snapshot.errorKind;
  return " [babele "+markers.map(key=>key+"="+Number(snapshot[key])).join(" ")+
    " initResult="+snapshot.initResult+" category="+category+" errorKind="+kind+"]";
}
export function waitForBabele(Hooks, runtime = () => globalThis.game, onDiagnostic = () => {}) {
  let facade, wrapper, originalInit, initWrapper, applied = false, calls = 0, pending = 0, finished = false, failed = false;
  const state={initHook:false,dataLoaded:false,applicationEntered:false,applicationResolved:false,
    readyHook:false,initResult:"not_observed",category:"none",errorKind:"none"};
  const snapshot=()=>({...state});
  const publish=()=>onDiagnostic(snapshot());
  let resolve, reject;
  const ready = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  // An init failure can precede the core ready event.
  ready.catch(() => {});
  const fail = (error,category,kind=errorKind(error)) => {
    failed = true;
    if(state.category==="none"){state.category=category;state.errorKind=kind;}
    publish();
    if (!finished) { finished = true; reject(error); }
  };
  publish();
  const data = Hooks.once("babele.dataLoaded", () => {state.dataLoaded=true;publish();});
  const init = Hooks.once("babele.init", value => {
    state.initHook=true;publish();
    try {
      const game = runtime();
      if (game?.modules?.get("babele")?.version !== "2.9.1" || game.babele !== value ||
          typeof value?.applyRuntimeTranslations !== "function" ||
          typeof value?.init !== "function" || Object.hasOwn(value, "init") ||
          Object.hasOwn(value, "applyRuntimeTranslations"))
        throw Error("Unsupported Babele native facade");
      facade = value;
      const original = facade.applyRuntimeTranslations;
      originalInit=facade.init;
      wrapper = async function(options = {}) {
        if (this !== facade || runtime()?.babele !== facade ||
            options === null || typeof options !== "object" || Array.isArray(options)){
          const error=Error("Babele runtime identity or options changed");
          fail(error,"identity_or_options");throw error;
        }
        calls++;
        pending++;
        state.applicationEntered=true;publish();
        try {
          const result = await original.call(this, {...options, shareSources:false});
          applied = true;
          state.applicationResolved=true;publish();
          return result;
        } catch (error) {
          fail(error,"application_error");
          throw error;
        } finally { pending--; }
      };
      // The installed ready handler calls init(callback); ordinary compendium reads call init().
      // Observe only the callback form as the ready-flow result. Preserve native arguments,
      // receiver, return value and rejection; false is never converted into success.
      initWrapper=async function(...args){
        if(finished||this!==facade||typeof args[0]!=="function")return Reflect.apply(originalInit,this,args);
        if(state.initResult!=="not_observed"){
          fail(Error("Babele native ready callback repeated or concurrent"),"init_multiple_callbacks","none");
          return Reflect.apply(originalInit,this,args);
        }
        state.initResult="pending";publish();
        let result;
        try{result=await Reflect.apply(originalInit,this,args);}
        catch(error){state.initResult="rejected";fail(error,"init_rejected");throw error;}
        state.initResult=result===true?"true":result===false?"false":"unexpected";
        publish();
        if(result!==true){
          const category=result===false?(state.applicationResolved?"init_false_after_application":
            state.dataLoaded?"init_false_after_data":"init_false_before_data"):"init_unexpected_result";
          fail(Error("Babele native initialization did not succeed"),category,"none");
        }
        return result;
      };
      Object.defineProperty(facade, "applyRuntimeTranslations", {
        configurable: true, writable: true, value: wrapper
      });
      Object.defineProperty(facade,"init",{configurable:true,writable:true,value:initWrapper});
    } catch (error) { fail(error,"unsupported_facade"); }
  });
  const done = Hooks.once("babele.ready", () => {
    state.readyHook=true;publish();
    if (finished) return;
    if (!facade || runtime()?.babele !== facade || facade.applyRuntimeTranslations !== wrapper ||
        facade.init!==initWrapper || !applied || calls !== 1 || pending !== 0 ||
        state.initResult!=="true") {
      fail(Error("Babele native application not independently observed"),"ready_without_application");
      return;
    }
    finished = true;
    resolve(BABELE_ADAPTER);
  });
  return {
    ready, diagnostic:snapshot,
    check() {
      if (!finished || failed || pending !== 0 || !applied || !facade || runtime()?.babele !== facade ||
          facade.applyRuntimeTranslations !== wrapper ||
          runtime()?.modules?.get("babele")?.version !== "2.9.1"){
        const error=Error("Babele native adapter unavailable or changed");
        fail(error,"adapter_changed");throw error;
      }
    },
    close() {
      Hooks.off("babele.init", init);
      Hooks.off("babele.dataLoaded", data);
      Hooks.off("babele.ready", done);
      // Diagnostic init wrapper is temporary; the no-share application guard stays.
      if(facade&&facade.init===initWrapper)delete facade.init;
    }
  };
}
