import { message } from "../i18n.mjs";
import { nativeDocuments } from "../native-actions.mjs";
import { resolveWhisperRecipients } from "../chat-privacy.mjs";
import { decodeUploadBase64, downloadPublicFile, validateUploadContent, validateUploadDestination } from "../upload.mjs";
import { out, findActor } from "../tool-context.mjs";

const PUBLIC_URL = (process.env.PUBLIC_URL || "").replace(/\/+$/, ""); // ex. https://foundry.example.com

export async function runWorldMisc({ fs, session, params, a }) {
  switch (params.name) {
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
      const speaker = actor ? { actor: actor._id, alias: actor.name, scene: null, token: null } : { alias: fs.user.name };
      const { documents } = await nativeDocuments(session, { operation: "create", type: "ChatMessage",
        data: [{ author: fs.userId, content: a.content, speaker, ...extra }] });
      const id = documents[0]?._id;
      if (!id) throw Error("Missing native chat acknowledgement");
      return out({ message: id });
    }

    default: throw new Error("Unregistered tool in world-misc handler");
  }
}
