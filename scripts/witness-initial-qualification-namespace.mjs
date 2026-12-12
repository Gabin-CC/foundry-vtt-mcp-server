// Trusted operator only; does not create mounts, enter namespaces or start services.
import {createInitialNamespaceWitness} from "./character-qualification-network.mjs";
try{if(process.argv.length!==2)throw Error("No arguments permitted");createInitialNamespaceWitness();console.log("Initial namespace witnessed; independent qualification still required.");}
catch{console.error("Initial namespace witness refused; qualification remains blocked.");process.exitCode=2;}
