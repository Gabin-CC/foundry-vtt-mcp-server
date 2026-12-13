#!/usr/bin/env node
import {stat,readFile,open} from "node:fs/promises";
import {compilePrivatePlan} from "./character-qualification-prepare.mjs";
const args=process.argv.slice(2);
if(args.length!==2)throw Error("Usage: node scripts/prepare-character-qualification-stream.mjs <private-plan.json> <new-private-manifest.json>");
if((await stat(args[0])).mode&0o077)throw Error("Input must be private");
const manifest=compilePrivatePlan(JSON.parse(await readFile(args[0],"utf8")));
const f=await open(args[1],"wx",0o600);try{await f.writeFile(JSON.stringify(manifest,null,2));await f.sync();}finally{await f.close();}
console.log(JSON.stringify({paths:manifest.paths.length,checkpoints:manifest.paths.reduce((n,p)=>n+p.levels.length,0),status:"PREPARED_NOT_RUN"}));
