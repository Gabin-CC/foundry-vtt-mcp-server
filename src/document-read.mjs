import { packsOf } from "./pack-catalog.mjs";
import { translateDoc } from "./dnd5e.mjs";
import { isStub, limitedError } from "./access.mjs";
import { getPath, parentOpt } from "./tool-context.mjs";
import { message } from "./i18n.mjs";

// A single read path; never fetch unfiltered documents or rehydrate a limited
// document from a translation file. Keep the existing raw mode by default.
export async function readDocument(fs, { type, id, parent, pack, path, translate = false }, { legacyCompendium = false } = {}) {
  if (typeof id !== "string" || !id) throw new Error("Document ID required.");
  if (typeof translate !== "boolean") throw new Error("translate must be a boolean.");
  if (translate && (!pack || parent)) throw new Error("Translated reads require a root compendium entry.");
  if (pack && !parent && (!type || translate || legacyCompendium)) {
    const descriptor = (await packsOf(fs)).find(p => p.id === pack);
    if (!descriptor) return message(`Unknown compendium: ${pack}`, `Compendium inconnu : ${pack}`);
    if (type && type !== descriptor.type) throw new Error("Document type does not match the compendium.");
    type = descriptor.type;
  }
  if (!type) throw new Error("Document type required outside a root compendium.");
  const d = (await fs.doc("get", type, { query: { _id: id }, ...parentOpt(parent, pack) })).find(x => x._id === id);
  if (!d) return legacyCompendium ? message("Entry not found", "Entrée introuvable")
    : message(`Not found: ${type} ${id}`, `Introuvable : ${type} ${id}`);
  if (isStub(d)) {
    if (path && !Object.hasOwn(d, path.split(".")[0])) throw limitedError(d.name);
    return getPath(d,path);
  }
  return getPath(translate ? await translateDoc(pack,d) : d,path);
}
