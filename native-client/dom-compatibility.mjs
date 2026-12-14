import {addAbortListener} from "node:events";

// Keep Node's AbortSignal for Node fetch, Request and other native APIs.
const NodeAbortSignal = globalThis.AbortSignal;
const HTML_NS = "http://www.w3.org/1999/xhtml";

// jsdom 26 / NWSAPI 2.2.28 consults element.disabled when evaluating
// :disabled. A form-associated custom control is allowed to implement its
// disabled getter via matches(":disabled"), which then recurses indefinitely.
// For the two simple selectors on these controls, use the HTML disabled
// state directly. Leave all other selectors and elements to the DOM engine.
function customFormDisabled(element){
  if(element.hasAttribute("disabled"))return true;
  for(let parent=element.parentElement;parent;parent=parent.parentElement){
    if(parent.namespaceURI!==HTML_NS||parent.localName!=="fieldset"||
       !parent.hasAttribute("disabled"))continue;
    let legend=parent.firstElementChild;
    while(legend&&(legend.namespaceURI!==HTML_NS||legend.localName!=="legend"))
      legend=legend.nextElementSibling;
    if(!legend||!legend.contains(element))return true;
  }
  return false;
}

export function installDomCompatibility(window){
  const elementPrototype=window.Element.prototype;
  const matches=elementPrototype.matches;
  elementPrototype.matches=function(...args){
    const selector=args[0];
    if(typeof selector==="string"&&this instanceof window.HTMLElement&&
       this.namespaceURI===HTML_NS&&this.localName.includes("-")){
      const simple=selector.trim().toLowerCase();
      if(simple===":disabled"||simple===":enabled"){
        const registry=this.ownerDocument?.defaultView?.customElements??window.customElements;
        const constructor=registry.get(this.localName);
        if(constructor?.formAssociated===true&&this instanceof constructor){
          const disabled=customFormDisabled(this);
          return simple===":disabled"?disabled:!disabled;
        }
      }
    }
    return Reflect.apply(matches,this,args);
  };

  // jsdom requires its own branded AbortSignal in DOM event options. Node
  // fetch/Request require Node's signal. Adapt only that dictionary member;
  // keep both original classes and propagate cancellation, including an
  // already-aborted signal and its reason. One bridge per source signal.
  const bridges=new WeakMap();
  function domSignal(signal){
    if(!(signal instanceof NodeAbortSignal))return signal;
    let controller=bridges.get(signal);
    if(!controller){
      controller=new window.AbortController();
      bridges.set(signal,controller);
      const abort=()=>controller.abort(signal.reason);
      if(signal.aborted)abort();
      else addAbortListener(signal,abort);
    }
    return controller.signal;
  }
  const eventPrototype=window.EventTarget.prototype;
  const add=eventPrototype.addEventListener;
  eventPrototype.addEventListener=function(...args){
    const options=args[2];
    if(options!==null&&(typeof options==="object"||typeof options==="function")){
      // Preserve WebIDL's normal member access, order, and defaulting.
      // No eager getters or mutation of caller-supplied (possibly frozen) options.
      const adapted=Object.create(null);
      for(const key of ["capture","once","passive","signal"])
        Object.defineProperty(adapted,key,{get:()=>key==="signal"?domSignal(options[key]):options[key]});
      args[2]=adapted;
    }
    return Reflect.apply(add,this,args);
  };
}
