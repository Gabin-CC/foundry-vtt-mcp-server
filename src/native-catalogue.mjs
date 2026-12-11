// Server-owned configuration, never a tool argument.
import fs from "node:fs/promises";
import {loadOperatorProvenance} from "./operator-provenance.mjs";
export async function loadNativeCatalogue(world,filename=process.env.FOUNDRY_NATIVE_CATALOGUE_PATH) {
 if(!filename)return null;
 const stat=await fs.stat(filename);
 if(!stat.isFile()||stat.size>2_000_000)throw new Error("Native catalogue size/type invalid.");
 const text=await fs.readFile(filename,"utf8");
 if(Buffer.byteLength(text)>2_000_000)throw new Error("Native catalogue size invalid.");
 const data=JSON.parse(text);
 if(!data||typeof data!=="object"||data.qualification!==undefined||data.complete===false||data.proposedCatalogue!==undefined||data.runtimeAdmission===false)
   throw new Error("Offline or incomplete catalogue is not admissible.");
 if(data.schema!=="native-catalogue-operator-v1")throw new Error("Legacy metadata-only catalogue is not admissible.");
 return loadOperatorProvenance(world,filename,data);
}
