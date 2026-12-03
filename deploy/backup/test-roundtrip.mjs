// Real LevelDB round trip with fictitious data only. No Foundry server or
// production paths, credentials, snapshots or network calls are used.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ClassicLevel } from "classic-level";
import { compilePack } from "@foundryvtt/foundryvtt-cli";

const here = path.dirname(fileURLToPath(import.meta.url));
const gm = "gmFixture0000001", player = "playerFixture001", actor = "actorFixture0001";
const write = async (dir, name, obj) => {
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir,name+".json"), JSON.stringify(obj));
};
const run = (script, args) => spawnSync(process.execPath,[path.join(here,script),...args],
  {encoding:"utf8",timeout:30000});
const exists = async p => fs.stat(p).then(()=>true,()=>false);
async function readDb(p) {
  const db = new ClassicLevel(p,{keyEncoding:"utf8",valueEncoding:"json",createIfMissing:false});
  try { const rows = {}; for await (const [key,value] of db.iterator()) rows[key]=value; return rows; }
  finally { await db.close(); }
}

test("actual backup roundtrip strips hashes, restores them by ID and refuses unsafe promotion",async t=>{
  const root=await fs.mkdtemp(path.join(tmpdir(),"foundry-roundtrip-"));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const sources=path.join(root,"sources"), old=path.join(root,"old"), unpacked=path.join(root,"backup"), restored=path.join(root,"restored");
  for (const [id,role] of [[gm,4],[player,1]]) {
    await write(path.join(sources,"users"),id,{_id:id,_key:"!users!"+id,name:id,role,password:"fixture-hash-"+id,passwordSalt:"fixture-salt-"+id});
  }
  await write(path.join(sources,"actors"),actor,{_id:actor,_key:"!actors!"+actor,name:"Fixture",type:"character",items:[],effects:[],system:{abilities:{str:{value:12}}}});
  for(const name of ["users","actors"]) await compilePack(path.join(sources,name),path.join(old,"data",name));
  await fs.writeFile(path.join(old,"world.json"),JSON.stringify({id:"fixture",title:"Fixture"}));
  const exportResult=run("unpack.mjs",[old,unpacked]);
  assert.equal(exportResult.status,0,exportResult.stderr);
  await fs.copyFile(path.join(old,"world.json"),path.join(unpacked,"world.json"));
  const userFiles=await fs.readdir(path.join(unpacked,"data","users"));
  assert.equal(userFiles.length,2);
  for(const f of userFiles) {
    const u=JSON.parse(await fs.readFile(path.join(unpacked,"data","users",f),"utf8"));
    assert.equal(u.password,undefined);assert.equal(u.passwordSalt,undefined);
  }
  const rejected=run("restore.mjs",[unpacked,restored]);
  assert.notEqual(rejected.status,0);assert.match(rejected.stderr,/Restore refused/);
  assert.equal(await exists(restored),false);
  assert.equal((await fs.readdir(root)).some(x=>x.startsWith(".foundry-restore-")),false);
  const ok=run("restore.mjs",[unpacked,restored,"--passwords-from",old]);
  assert.equal(ok.status,0,ok.stderr);
  assert.deepEqual(await readDb(path.join(restored,"data","users")),await readDb(path.join(old,"data","users")));
  assert.deepEqual(await readDb(path.join(restored,"data","actors")),await readDb(path.join(old,"data","actors")));
  assert.equal(await fs.readFile(path.join(restored,"world.json"),"utf8"),await fs.readFile(path.join(old,"world.json"),"utf8"));
  assert.notEqual(run("restore.mjs",[unpacked,restored,"--passwords-from",old]).status,0);
  const offline=path.join(root,"offline");
  assert.equal(run("restore.mjs",[unpacked,offline,"--offline-allow-passwordless"]).status,0);
  const users=await readDb(path.join(offline,"data","users"));
  assert.equal(users["!users!"+gm].password,undefined);
  const empty=path.join(root,"empty"), invalid=path.join(root,"invalid");
  await fs.mkdir(empty);
  assert.notEqual(run("restore.mjs",[empty,invalid,"--offline-allow-passwordless"]).status,0);
  assert.equal(await exists(invalid),false);
});
