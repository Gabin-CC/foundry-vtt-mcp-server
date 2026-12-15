import {qualificationOrigin} from "./qualification-boundary.mjs";
// Generic browser environment for running unmodified browser code in Node.js.
// Only standard Web APIs are provided here: no Foundry- or dnd5e-specific logic.
import { JSDOM, VirtualConsole } from "jsdom";
import { createRequire } from "node:module";
import {installDomCompatibility} from "./dom-compatibility.mjs";

const require = createRequire(import.meta.url);

/** Web APIs that Node.js provides natively and that must stay Node's own. */
const KEEP_NODE = new Set([
  "undefined", "globalThis", "global", "process", "console", "Buffer",
  "setTimeout", "clearTimeout", "setInterval", "clearInterval", "setImmediate", "clearImmediate",
  "queueMicrotask", "structuredClone", "crypto", "performance", "TextEncoder", "TextDecoder",
  "URL", "URLSearchParams", "AbortController", "AbortSignal", "Blob", "File", "FormData",
  "atob", "btoa", "WebAssembly", "fetch", "Request", "Response", "Headers",
  "ReadableStream", "WritableStream", "TransformStream", "BroadcastChannel", "MessageChannel",
  "MessagePort", "MessageEvent"
]);

export function createBrowserEnvironment({ url, html = "<!DOCTYPE html><html><head></head><body></body></html>", log = () => {}, onFatal = () => {} } = {}) {
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", e => {
    log("jsdom", e.message);
    // Browser semantics: an exception in a page callback is reported, the page keeps running.
    // Only a sandbox (permission model) violation aborts the client.
    if (e?.code === "ERR_ACCESS_DENIED" || e?.detail?.code === "ERR_ACCESS_DENIED" || e?.cause?.code === "ERR_ACCESS_DENIED") onFatal(e,"jsdom_error");
    else if (["unhandled exception", "unhandled-exception"].includes(e.type)) console.error("page error:", e.detail?.stack ?? e.cause?.stack ?? e.message);
  });
  const dom = new JSDOM(html, { url, pretendToBeVisual: true, virtualConsole });
  const { window } = dom;
  installDomCompatibility(window);

  // Make the Node global behave as the browser `window` (window === globalThis in browsers).
  for (const key of Object.getOwnPropertyNames(window)) {
    if (KEEP_NODE.has(key) && key in globalThis) continue;
    if (key === "window" || key === "self" || key === "top" || key === "parent" || key === "frames") continue;
    const desc = Object.getOwnPropertyDescriptor(window, key);
    try {
      if ("value" in desc) {
        const v = desc.value;
        Object.defineProperty(globalThis, key, {
          configurable: true, enumerable: desc.enumerable, writable: true,
          value: (typeof v === "function" && !/^[A-Z]/.test(key)) ? v.bind(window) : v
        });
      } else {
        Object.defineProperty(globalThis, key, {
          configurable: true, enumerable: desc.enumerable,
          get: desc.get ? () => desc.get.call(window) : undefined,
          set: desc.set ? v => desc.set.call(window, v) : undefined
        });
      }
    } catch (e) { log("global", `${key}: ${e.message}`); }
  }
  // EventTarget methods of window, bound so that globalThis.dispatchEvent reaches window listeners.
  for (const m of ["addEventListener", "removeEventListener", "dispatchEvent"]) globalThis[m] = window[m].bind(window);
  for (const k of ["window", "self", "top", "parent", "frames"]) {
    Object.defineProperty(globalThis, k, { configurable: true, get: () => globalThis });
  }

  installMissingWebApis(window, log);
  return { dom, window };
}

/** Minimal implementations of standard Web APIs that jsdom does not provide. */
function installMissingWebApis(window, log) {
  const define = (name, value) => { if (!(name in globalThis) || globalThis[name] === undefined) globalThis[name] = value; };
  class NoopObserver { constructor() {} observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } }
  define("ResizeObserver", NoopObserver);
  define("IntersectionObserver", NoopObserver);
  define("matchMedia", query => ({ matches: false, media: query, onchange: null,
    addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } }));
  define("DragEvent", class DragEvent extends window.MouseEvent {
    constructor(type, init = {}) { super(type, init); this.dataTransfer = init.dataTransfer ?? null; }
  });
  define("PointerEvent", class PointerEvent extends window.MouseEvent {});
  define("FontFace", class FontFace {
    constructor(family, source, descriptors = {}) { Object.assign(this, { family, source, ...descriptors, status: "loaded" }); }
    load() { return Promise.resolve(this); }
  });
  if (!window.document.fonts) {
    const fonts = new Set();
    Object.defineProperty(window.document, "fonts", { configurable: true, value: {
      add: f => fonts.add(f), delete: f => fonts.delete(f), has: f => fonts.has(f), clear: () => fonts.clear(),
      check: () => true, load: () => Promise.resolve([]), ready: Promise.resolve(), forEach: cb => fonts.forEach(cb),
      [Symbol.iterator]: () => fonts[Symbol.iterator](), get size() { return fonts.size; },
      addEventListener() {}, removeEventListener() {}
    }});
  }
  const proto = window.HTMLElement.prototype;
  if (!proto.showPopover) proto.showPopover = function() { this.setAttribute("data-popover-open", ""); };
  if (!proto.hidePopover) proto.hidePopover = function() { this.removeAttribute("data-popover-open"); };
  if (!proto.togglePopover) proto.togglePopover = function(force) {
    const open = force ?? !this.hasAttribute("data-popover-open");
    open ? this.showPopover() : this.hidePopover(); return open;
  };
  if (!window.Element.prototype.animate) window.Element.prototype.animate = function() {
    const a = { finished: Promise.resolve(), cancel() {}, finish() {}, play() {}, pause() {}, reverse() {},
      addEventListener() {}, removeEventListener() {}, onfinish: null };
    return a;
  };
  if (!window.Element.prototype.scrollIntoView) window.Element.prototype.scrollIntoView = function() {};
  // jsdom 26 bug: ElementInternals ARIA reflection (e.g. internals.role = "slider") writes to a map that jsdom never
  // creates on the element. Create it when internals are attached, as the HTML spec's reflection model requires.
  const { implForWrapper } = require("jsdom/lib/jsdom/living/generated/utils.js");
  const attachInternals = window.HTMLElement.prototype.attachInternals;
  window.HTMLElement.prototype.attachInternals = function(...args) {
    const internals = attachInternals.apply(this, args);
    const impl = implForWrapper(this);
    if (impl && !impl._internalContentAttributeMap) impl._internalContentAttributeMap = new Map();
    return internals;
  };
  // No image decoder headless: a browser that cannot decode an image fires "error" (jsdom fires nothing).
  const srcDesc = Object.getOwnPropertyDescriptor(window.HTMLImageElement.prototype, "src");
  Object.defineProperty(window.HTMLImageElement.prototype, "src", {
    configurable: true, enumerable: srcDesc.enumerable, get: srcDesc.get,
    set(value) { srcDesc.set.call(this, value); setTimeout(() => this.dispatchEvent(new window.Event("error")), 0); }
  });
  window.HTMLImageElement.prototype.decode = function() { return Promise.reject(new window.DOMException("Image decoding unavailable", "EncodingError")); };
  // Constructable stylesheets (used by dnd5e custom elements): jsdom 26 can construct a CSSStyleSheet
  // but has no replace/replaceSync and no adoptedStyleSheets. Headless, styles are parsed and kept, never painted.
  const sheetProto = window.CSSStyleSheet?.prototype;
  if (sheetProto && !sheetProto.replaceSync) {
    sheetProto.replaceSync = function(text) {
      while (this.cssRules.length) this.deleteRule(0);
      let rules = [];
      try { rules = require("rrweb-cssom").parse(String(text)).cssRules; } catch { /* invalid CSS is ignored, as in a browser */ }
      for (const rule of rules) { try { this.insertRule(rule.cssText, this.cssRules.length); } catch { /* skip */ } }
    };
    sheetProto.replace = function(text) { try { this.replaceSync(text); return Promise.resolve(this); } catch (e) { return Promise.reject(e); } };
  }
  for (const target of [window.Document?.prototype, window.ShadowRoot?.prototype]) {
    if (!target || "adoptedStyleSheets" in target) continue;
    const sheets = new WeakMap();
    Object.defineProperty(target, "adoptedStyleSheets", { configurable: true,
      get() { return sheets.get(this) ?? []; }, set(value) { sheets.set(this, Array.from(value)); } });
  }
  define("CSS", { supports: () => false, escape: s => String(s).replace(/[^a-zA-Z0-9_-]/g, c => `\\${c}`), registerProperty() {} });
  // Web Audio interfaces: present so that code defining audio classes can be evaluated; no audio is produced headless.
  class AudioParam { constructor() { this.value = 0; } setValueAtTime() { return this; } linearRampToValueAtTime() { return this; }
    exponentialRampToValueAtTime() { return this; } setTargetAtTime() { return this; } cancelScheduledValues() { return this; } }
  class AudioNode extends window.EventTarget {
    constructor(context) { super(); this.context = context ?? null; }
    connect(n) { return n; } disconnect() {}
  }
  define("AudioParam", AudioParam);
  define("AudioNode", AudioNode);
  for (const name of ["GainNode", "BiquadFilterNode", "ConvolverNode", "AnalyserNode", "AudioBufferSourceNode",
    "MediaElementAudioSourceNode", "MediaStreamAudioSourceNode", "StereoPannerNode", "PannerNode",
    "DynamicsCompressorNode", "DelayNode", "ChannelMergerNode", "ChannelSplitterNode", "OscillatorNode"]) {
    define(name, { [name]: class extends AudioNode {
      constructor(context, options = {}) { super(context); this.gain = new AudioParam(); this.frequency = new AudioParam();
        this.Q = new AudioParam(); this.detune = new AudioParam(); Object.assign(this, options); }
      start() {} stop() {}
    } }[name]);
  }
  define("AudioBuffer", class AudioBuffer { constructor({ length = 0, sampleRate = 44100, numberOfChannels = 1 } = {}) {
    Object.assign(this, { length, sampleRate, numberOfChannels, duration: length / sampleRate }); } getChannelData() { return new Float32Array(this.length); } });
  define("AudioContext", class AudioContext {
    constructor() { this.state = "suspended"; this.currentTime = 0; this.destination = {}; }
    resume() { return Promise.resolve(); } suspend() { return Promise.resolve(); } close() { return Promise.resolve(); }
    createGain() { return { gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {}, disconnect() {} }; }
    createAnalyser() { return { connect() {}, disconnect() {}, getFloatFrequencyData() {}, getByteFrequencyData() {} }; }
    createBufferSource() { return { connect() {}, disconnect() {}, start() {}, stop() {}, addEventListener() {} }; }
    createMediaElementSource() { return { connect() {}, disconnect() {} }; }
    decodeAudioData() { return Promise.reject(new Error("Audio decoding is unavailable in a headless runtime")); }
    addEventListener() {} removeEventListener() {}
  });
  // WebGL interface objects expose standard enum constants even when no context can be created (WebGL 1/2 specs).
  const GL_CONSTANTS = {
    ZERO: 0, ONE: 1, SRC_COLOR: 0x0300, ONE_MINUS_SRC_COLOR: 0x0301, SRC_ALPHA: 0x0302, ONE_MINUS_SRC_ALPHA: 0x0303,
    DST_ALPHA: 0x0304, ONE_MINUS_DST_ALPHA: 0x0305, DST_COLOR: 0x0306, ONE_MINUS_DST_COLOR: 0x0307,
    SRC_ALPHA_SATURATE: 0x0308, FUNC_ADD: 0x8006, FUNC_SUBTRACT: 0x800A, FUNC_REVERSE_SUBTRACT: 0x800B,
    MIN: 0x8007, MAX: 0x8008, CONSTANT_COLOR: 0x8001, ONE_MINUS_CONSTANT_COLOR: 0x8002, CONSTANT_ALPHA: 0x8003,
    ONE_MINUS_CONSTANT_ALPHA: 0x8004, TEXTURE_2D: 0x0DE1, RGBA: 0x1908, RGB: 0x1907, RED: 0x1903, UNSIGNED_BYTE: 0x1401,
    FLOAT: 0x1406, HALF_FLOAT: 0x140B, NEAREST: 0x2600, LINEAR: 0x2601, CLAMP_TO_EDGE: 0x812F, REPEAT: 0x2901,
    TRIANGLES: 0x0004, ARRAY_BUFFER: 0x8892, ELEMENT_ARRAY_BUFFER: 0x8893, STATIC_DRAW: 0x88E4, DYNAMIC_DRAW: 0x88E8
  };
  class WebGLRenderingContext {}
  class WebGL2RenderingContext {}
  for (const C of [WebGLRenderingContext, WebGL2RenderingContext]) {
    for (const [k, v] of Object.entries(GL_CONSTANTS)) { Object.defineProperty(C, k, { value: v }); Object.defineProperty(C.prototype, k, { value: v }); }
  }
  define("WebGLRenderingContext", WebGLRenderingContext);
  define("WebGL2RenderingContext", WebGL2RenderingContext);
  define("Worker", class Worker {
    constructor(url) { this.url = url; log("worker", `Web Worker requested (${url}); unavailable headless`); }
    postMessage() {} terminate() {} addEventListener() {} removeEventListener() {}
  });
}

/** Resolve relative URLs against the page location and attach the page's cookies, like a browser's fetch. */
export function installBrowserFetch(dom, qualification = null) {
  const nodeFetch = globalThis.__nodeFetch ??= globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const isRequest = typeof input === "object" && input !== null && "url" in input && !(input instanceof URL);
    const target = new URL(isRequest ? input.url : String(input), dom.window.location.href);
    if(qualification)qualificationOrigin(qualification.origin,target.href);
    const headers = new Headers(init.headers ?? (isRequest ? input.headers : undefined));
    const cookie = dom.cookieJar.getCookieStringSync(target.href);
    if (cookie && !headers.has("cookie")) headers.set("cookie", cookie);
    const res = await nodeFetch(target, { ...init, headers, ...(qualification?{redirect:"error"}:{}) });
    for (const c of res.headers.getSetCookie?.() ?? []) dom.cookieJar.setCookieSync(c, target.href, { ignoreError: true });
    return res;
  };
}

// Bound the browser-facing connections before page scripts load.
export function installQualificationWebAPIs(window,policy){
  const WebSocket=window.WebSocket;
  if(typeof WebSocket!=="function")throw Error("Qualification websocket unavailable");
  class BoundSocket extends WebSocket {
    constructor(url,...args){super(qualificationOrigin(policy.origin,url,true),...args);}
  }
  window.WebSocket=BoundSocket;globalThis.WebSocket=BoundSocket;
  const xhr=window.XMLHttpRequest?.prototype,open=xhr?.open;
  if(typeof open!=="function")throw Error("Qualification XHR unavailable");
  xhr.open=function(method,url,...args){return open.call(this,method,qualificationOrigin(policy.origin,url),...args);};
}
