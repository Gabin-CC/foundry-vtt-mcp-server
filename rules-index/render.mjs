#!/usr/bin/env node
// Render the selected 5etools books, adventures and data-file entities to
// Markdown with the 5etools site renderer, in headless Chrome/Chromium. Run
// with a 5etools data directory (e.g. Plutonium's module data), the extracted
// 5etools release whose renderer matches that data, and a Chromium
// executable. Nothing is copied: the data directory is only read.
import {spawn} from "node:child_process";
import {createServer} from "node:http";
import {readFile, writeFile, mkdir, mkdtemp, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {resolve, join, extname, sep} from "node:path";
import {once} from "node:events";
import {parseOptions, readJson, selectionFile} from "./lib.mjs";

const usage = `Usage: node rules-index/render.mjs --data DIR --site DIR --chrome PATH --out DIR [--only SOURCE]

--data DIR     5etools data directory, e.g. Plutonium's module data   [RULES_DATA_DIR]
--site DIR     Extracted 5etools release matching that data           [RULES_5ETOOLS_SITE]
--chrome PATH  Chrome or Chromium executable                          [RULES_CHROME]
--out DIR      Output directory, read by build.mjs --rendered         [RULES_RENDERED_DIR]
--only SOURCE  Render a single book-/adventure- source (debugging)    [ONLY_SOURCE]
`;
const options = parseOptions(process.argv.slice(2), {flags:["help"], options:{
  data:"RULES_DATA_DIR", site:"RULES_5ETOOLS_SITE", chrome:"RULES_CHROME", out:"RULES_RENDERED_DIR", only:"ONLY_SOURCE"}});
if (options.help) { process.stdout.write(usage); process.exit(0); }
if (!options.data || !options.site || !options.chrome || !options.out) { process.stderr.write(usage); process.exit(2); }
const data = resolve(options.data);
const site = resolve(options.site);
const executable = options.chrome;
const dest = options.out;
const selection = await readJson(selectionFile);
const origin = "127.0.0.1";
const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, "http://localhost").pathname;
    // Every data request is answered from DATA_DIR, never from the release copy.
    const isData = path.startsWith("/data/");
    const root = isData ? data : site;
    const file = resolve(root, "." + decodeURIComponent(isData ? path.slice(5) : path));
    if (!file.startsWith(root + sep)) throw Error();
    const mime = {".js":"application/javascript",".html":"text/html",".css":"text/css",".json":"application/json"};
    res.setHeader("Content-Type", mime[extname(file)] || "application/octet-stream");
    res.setHeader("Content-Security-Policy", "default-src 'self' data:; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self'; worker-src 'none'; img-src data:");
    res.end(await readFile(file));
  } catch { res.writeHead(404).end(); }
});
server.listen(0, origin);
await once(server, "listening");
const profile = await mkdtemp(join(tmpdir(),"dnd-render-"));
const chrome = spawn(executable, ["--headless","--disable-gpu","--disable-background-networking","--disable-sync","--no-first-run","--no-default-browser-check","--remote-debugging-pipe","--user-data-dir="+profile,"about:blank"],{stdio:["ignore","ignore","ignore","pipe","pipe"]});
let id = 0, pending = new Map(), buffer = "";
chrome.stdio[4].setEncoding("utf8").on("data", chunk => {
  buffer += chunk;
  for (let end; (end = buffer.indexOf("\0")) >= 0;) {
    const msg = JSON.parse(buffer.slice(0,end));
    buffer = buffer.slice(end+1);
    const cb = pending.get(msg.id);
    if (cb) { pending.delete(msg.id); msg.error ? cb.reject(Error(msg.error.message)) : cb.resolve(msg.result); }
  }
});
chrome.on("exit", () => { for (const p of pending.values()) p.reject(Error("Chromium exited")); });
function call(method, params={}, sessionId) {
  const num = ++id;
  return new Promise((resolve,reject) => {
    pending.set(num,{resolve,reject});
    chrome.stdio[3].write(JSON.stringify({id:num,method,params,sessionId})+"\0");
  });
}

// Executed in the upstream application's renderer. Keep embedded stat blocks in
// their publishing chapter. A container's page anchors its section, including
// unnumbered descendants. Entirely unpaginated chapters have separate locators.
// `inline` lists the stat blocks resolved in the text (prop|name|source), so
// that the entity pass does not index them a second time.
async function renderBook(path, kind) {
  const payload = await (await fetch("/data/"+kind+"/"+path)).json();
  const chapters = payload[kind+"Data"][0].data;
  const output = new Map();
  const inline = new Set();
  const renderer = RendererMarkdown.get();
  function add(page, chapter, text) {
    text = text.trim().replace(/!\[[^\]]*\]\([^\n]*?\)/g,"").trim();
    if (!text) return;
    if (/Cannot render "|\*\*Unloaded statblock/i.test(text)) throw Error("Unsupported rendering in "+path+" "+chapter);
    if (!output.has(page)) output.set(page, []);
    const parts = output.get(page);
    if (parts.at(-1)?.chapter !== chapter) parts.push({chapter,lines:[]});
    parts.at(-1).lines.push(text);
  }
  let resolved = 0;
  for (const [i,raw] of chapters.entries()) {
    const section = raw.name || "Section "+(i+1);
    const chapter = await Renderer.utils.preload.pGetPreloaded(raw);
    function walk(node, page) {
      if (node == null) return;
      if (Array.isArray(node)) { for (const child of node) walk(child,page); return; }
      page = Number.isSafeInteger(node.page) && node.page > 0 ? node.page : page;
      if (node.type === "statblock") throw Error("Unresolved "+path+" "+node.tag+" "+node.name);
      if (node.type === "statblockInline") {
        resolved++;
        // Includes stat blocks nested in another one (a summon in its spell).
        (function record(n) {
          if (!n || typeof n !== "object") return;
          if (Array.isArray(n)) { n.forEach(record); return; }
          if (n.type === "statblockInline" && n.statblockData?.name && n.statblockData.source) {
            inline.add([n.statblockType, n.statblockData.name, n.statblockData.source].join("|").toLowerCase());
          }
          Object.values(n).forEach(record);
        })(node);
      }
      if (["image","gallery","map"].includes(node.type)) return;
      if (["section","entries"].includes(node.type) && Array.isArray(node.entries)) {
        if (node.name) add(page, section, Renderer.stripTags(node.name));
        walk(node.entries,page);
      } else {
        const embeddedPage = node.statblockData?.source?.toLowerCase() === payload[kind+"Data"][0].id.toLowerCase() && node.statblockData.page;
        add(Number.isInteger(embeddedPage) && embeddedPage>0 ? embeddedPage : page, section, renderer.render(node));
      }
    }
    walk(chapter,1000000+i+1);
  }
  return {resolved,inline:[...inline].sort(),pages:[...output].map(([page,parts])=>({page,text:parts.map(p=>[p.chapter,...p.lines].join("\n")).join("\n\n")}))};
}

// Entities that live in the separate data files (classes, subclasses and their
// features, spells, bestiary, items...). The upstream DataLoader resolves
// `_copy`, versions and class/subclass features; the Markdown renderer resolves
// {@tags}. Each entity is attributed to the book or adventure named by its
// `source`: `targets` maps upper-case source ids to their index file (null when
// excluded); `parts` maps a compilation source (e.g. TftYP) to the selected
// files of its parts with their page ranges.
async function renderEntities(props, targets, parts, inlineKeys) {
  const inline = new Set(inlineKeys);
  const renderer = RendererMarkdown.get();
  const entities = [];
  const skipped = {};
  const skip = (reason, prop, source) => {
    const bucket = (skipped[reason] ||= {});
    const key = prop+" "+source;
    bucket[key] = (bucket[key] || 0) + 1;
  };
  const seen = new Set();
  for (const prop of props) {
    const all = await DataLoader.pCacheAndGetAllSite(prop) || [];
    for (const ent of all) {
      const entProp = ent.__prop || prop;
      if (entProp !== prop) continue; // e.g. the item loader also returns base items
      const source = String(ent.source || "");
      let file = targets[source.toUpperCase()];
      if (file === undefined && parts[source.toUpperCase()]) {
        const candidates = parts[source.toUpperCase()];
        file = (candidates.find(([, min, max]) => ent.page >= min && ent.page <= max) ||
          candidates.find(([, , , pages]) => pages.includes(ent.page)))?.[0];
      }
      if (!file) { skip(file === null ? "excluded" : "not_in_catalogue", prop, source); continue; }
      // Generated from a generic variant (+1 Longsword) or from a base entity
      // (Dragonborn (Black), Animal Lord; Forager): the base is indexed instead.
      if (prop === "item" && ent._category === "Specific Variant") { skip("specific_variant", prop, source); continue; }
      if (ent._versionBase_isVersion) { skip("version", prop, source); continue; }
      const key = [prop, ent.name, source].join("|").toLowerCase();
      if (inline.has(key)) { skip("inline_in_book", prop, source); continue; }
      // The class loader repeats a subclass under each version of its class.
      const uid = prop === "subclass" ? key+"|"+String(ent.className).toLowerCase() : key;
      if (seen.has(uid)) { skip("duplicate_entry", prop, source); continue; }
      seen.add(uid);
      const page = Number.isSafeInteger(ent.page) && ent.page > 0 ? ent.page : null;
      // Stat blocks embedded in an entity (e.g. a subclass companion) are resolved first.
      const statblockData = await Renderer.utils.preload.pGetPreloaded(ent);
      const text = renderer.render({type:"statblockInline", statblockType: prop, statblockData})
        .replace(/!\[[^\]]*\]\([^\n]*?\)/g,"").trim();
      if (!text) { skip("empty", prop, source); continue; }
      if (/Cannot render "|\*\*Unloaded statblock/i.test(text)) throw Error("Unsupported rendering "+key);
      entities.push({file, prop, name: ent.name, source, page, text});
    }
  }
  return {entities, skipped};
}

// Props indexed from the data files. Tables are derived from book text and
// legendary groups are rendered with their creatures, so neither is listed.
const ENTITY_PROPS = ["class","subclass","spell","feat","optionalfeature","race","subrace","background",
  "item","baseitem","magicvariant","itemGroup","itemProperty","itemMastery","monster","variantrule",
  "condition","disease","status","action","skill","sense","trap","hazard","object","vehicle","vehicleUpgrade",
  "reward","charoption","facility","deity","cult","boon","psionic","language","deck","card","recipe"];

try {
  const {targetId} = await call("Target.createTarget",{url:"about:blank"});
  const {sessionId} = await call("Target.attachToTarget",{targetId,flatten:true});
  async function evaluate(expression) {
    const r = await call("Runtime.evaluate",{expression,awaitPromise:true,returnByValue:true},sessionId);
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }
  await call("Page.navigate",{url:"http://"+origin+":"+server.address().port+"/book.html"},sessionId);
  let ready = false;
  for (let i=0;i<200 && !ready;i++) {
    await new Promise(done=>setTimeout(done,150));
    ready=await evaluate('document.readyState==="complete" && typeof RendererMarkdown!=="undefined" && typeof DataLoader!=="undefined"');
  }
  if (!ready) throw Error("The matching 5etools renderer did not load");
  await mkdir(join(dest,"entities"),{recursive:true});
  const targets = {}, aliases = {}, ranges = {};
  const inline = [];
  const selected = file => (selection.common[file] || selection.gm[file]) && (!options.only || options.only === file);
  for (const kind of ["book","adventure"]) {
    const catalogue = JSON.parse(await readFile(join(data,kind+"s.json"),"utf8"))[kind];
    for (const {id, source} of catalogue) {
      const file = kind+"-"+id.toLowerCase()+".json";
      targets[id.toUpperCase()] = selected(file) ? file : null;
      // Plane Shift ids (PS-X) differ from their entity source (PSX).
      if (source && source.toUpperCase() !== id.toUpperCase()) aliases[source.toUpperCase()] ??= targets[id.toUpperCase()];
    }
    for (const file of Object.keys(selection[kind === "book" ? "common" : "gm"]).sort()) {
      if (!selected(file)) continue;
      const result = await evaluate("("+renderBook.toString()+")("+JSON.stringify(file)+","+JSON.stringify(kind)+")");
      await writeFile(join(dest,file),JSON.stringify(result));
      inline.push(...result.inline);
      ranges[file] = result.pages.map(p=>p.page).filter(p=>p<1000000);
      console.log(file,result.pages.length,result.resolved);
    }
  }
  for (const [source, file] of Object.entries(aliases)) if (!(source in targets)) targets[source] = file;
  // A compilation (Tales from the Yawning Portal) is catalogued as separate
  // adventures "TFTYP-XXX" that share their introduction and appendices; its
  // entities go to the part whose own pages span their printed page.
  const parts = {};
  for (const [id, file] of Object.entries(targets)) {
    const base = id.split("-")[0];
    if (file && ranges[file]?.length && id !== base && !(base in targets)) (parts[base] ||= []).push([file, ranges[file]]);
  }
  for (const [base, list] of Object.entries(parts)) {
    parts[base] = list.map(([file, pages], i) => {
      const own = pages.filter(page => !list.some(([, other], j) => j !== i && other.includes(page)));
      return [file, own.length ? Math.min(...own) : 0, own.length ? Math.max(...own) : -1, pages];
    });
  }
  const {entities, skipped} = await evaluate("("+renderEntities.toString()+")("+[ENTITY_PROPS,targets,parts,inline].map(v=>JSON.stringify(v)).join(",")+")");
  const byFile = Map.groupBy(entities, e => e.file);
  for (const [file, list] of byFile) await writeFile(join(dest,"entities",file),JSON.stringify(list.map(({file,...rest})=>rest)));
  await writeFile(join(dest,"entities-skipped.json"),JSON.stringify(skipped,null,1)+"\n");
  console.log(entities.length,"entities in",byFile.size,"sources");
} finally {
  chrome.kill();
  server.close();
  await once(chrome,"close").catch(()=>{});
  await rm(profile,{recursive:true,force:true}).catch(()=>{});
}
