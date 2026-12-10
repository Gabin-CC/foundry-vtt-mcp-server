import { executeNativeWorld, nativeWorldSelected } from "../native-world-routing.mjs";
import { acquireInventory } from "../inventory-acquisition.mjs";
import { resolveWhisperRecipients } from "../chat-privacy.mjs";
import { message } from "../i18n.mjs";
import { decodeUploadBase64, downloadPublicFile, validateUploadContent, validateUploadDestination } from "../upload.mjs";
import { num0, out, findActor, postChat, esc, lootWeight } from "../tool-context.mjs";

const PUBLIC_URL = (process.env.PUBLIC_URL || "").replace(/\/+$/, ""); // ex. https://foundry.example.com

export async function runWorldMisc({ fs, session, params, a, rulesAudience, runTool }) {
  switch (params.name) {
    case "give_loot": {
      if (a.compendium_items !== undefined && a.apply === true && nativeWorldSelected()) return out(await executeNativeWorld(fs, session, params.name, a));
      const actor = await findActor(fs, a.actor);
      if (a.compendium_items !== undefined) {
        if (a.currency !== undefined || a.items !== undefined)
          throw new Error("Exact-source acquisitions must be submitted separately from currency and descriptive loot.");
        return out(await acquireInventory(fs, actor, a.compendium_items, {
          apply: a.apply ?? false, readActor: id => findActor(fs,id)
        }));
      }
      const lines = [];
      if (a.currency) {
        const cur = { ...(actor.system.currency || {}) }, upd = {};
        for (const [k, v] of Object.entries(a.currency)) {
          const key = { po: "gp", pa: "sp", pc: "cp", pe: "ep", pp: "pp" }[k] || k;
          upd[`system.currency.${key}`] = Math.max(0, num0(cur[key]) + num0(v));
          lines.push(`${v >= 0 ? "+" : ""}${v} ${key}`);
        }
        await fs.doc("update", "Actor", { updates: [{ _id: actor._id, ...upd }], diff: true, modifiedTime: Date.now() });
      }
      if (a.items?.length) {
        const data = a.items.map(i => ({ name: i.name, type: i.type || "loot", img: i.img || undefined,
          system: { quantity: i.quantity ?? 1, description: { value: i.description ? `<p>${esc(i.description)}</p>` : "" },
            price: { value: i.price_gp ?? 0, denomination: "gp" }, weight: lootWeight(i.weight, a.weight_unit), rarity: i.rarity || "" } }));
        const r = await fs.doc("create", "Item", { parentUuid: `Actor.${actor._id}`, data, modifiedTime: Date.now() });
        lines.push(...r.map(x => `${x.name}${x.system?.quantity > 1 ? " ×" + x.system.quantity : ""}`));
      }
      await postChat(fs, { actor, flavor: message("Loot", "Butin"),
        content: message(`<p><b>${esc(actor.name)}</b> receives:</p>`, `<p><b>${esc(actor.name)}</b> reçoit :</p>`)
          + `<ul>${lines.map(l => `<li>${esc(l)}</li>`).join("")}</ul>`, mode: a.mode });
      return out({ a: actor.name, recu: lines });
    }
    case "upload_file": {
      const { filename, folder, mime } = validateUploadDestination(a.filename, a.folder);
      if (!!a.url === !!a.base64) throw new Error(message("Provide exactly one of 'url' or 'base64'",
        "Fournir exactement l'un des paramètres « url » ou « base64 »"));
      const buf = a.url ? await downloadPublicFile(a.url) : decodeUploadBase64(a.base64);
      validateUploadContent(buf, filename);
      const path = await fs.upload(folder, filename, buf, mime);
      return out({ chemin: path, ...(PUBLIC_URL ? { url: `${PUBLIC_URL}/${encodeURI(path)}` } : {}) });
    }
    case "send_chat": {
      const actor = a.actor ? await findActor(fs, a.actor) : null;
      let extra = {};
      if (a.whisper_to !== undefined) {
        const users = await fs.doc("get", "User", { query: {} });
        extra.whisper = resolveWhisperRecipients(users,a.whisper_to);
      }
      const id = await postChat(fs, { actor, content: a.content, extra });
      return out({ message: id });
    }

    default: throw new Error("Unregistered tool in world-misc handler");
  }
}
