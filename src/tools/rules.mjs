import { message } from "../i18n.mjs";
import { rulesQuery, rulesGlossary } from "../rules-api.mjs";
import { packsOf, packIndex } from "../pack-catalog.mjs";
import { out } from "../tool-context.mjs";

export async function runRules({ fs, session, params, a, rulesAudience, runTool }) {
  switch (params.name) {
    case "rules_list_sources":
    case "rules_search":
    case "rules_read_page": {
      // French terms are mapped to English names from the installed translation modules.
      const glossary = params.name === "rules_search"
        ? async () => {
          const packs = await packsOf(fs).catch(() => []);
          // Babele files keyed by _id are resolved through the pack index (fetched only for those packs).
          return rulesGlossary(packs.map(p => p.id), { packIndex: id => {
            const pack = packs.find(p => p.id === id);
            return pack ? packIndex(fs, pack) : [];
          } });
        } : undefined;
      try {
        let scope = null;
        const value = await rulesQuery(params.name, a, { foundryRole: fs.user?.role, audience: rulesAudience,
          glossary, onScope: value => { scope = value; } });
        return out(value, scope);
      }
      catch (error) {
        console.error(`[rules-mcp] ${params.name} failed: ${error.message}`);
        return { isError: true, content: [{ type: "text", text:
          "Rules source unavailable or query rejected. Check the indexed source and access permissions; do not invent a rule." }] };
      }
    }
    default: throw new Error("Unregistered tool in rules handler");
  }
}
