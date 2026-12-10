import test from "node:test";
import assert from "node:assert/strict";
import {toolVisible} from "../src/tool-profiles.mjs";
import {enforceCharacterBoundary} from "../src/character-write-boundary.mjs";
test("legacy discovery cannot expose raw character writes to players or assistant GMs",()=>{
 const tool={name:"update_documents",gm:true};
 for(const role of [0,1,2]) assert.equal(toolVisible(tool,{user:{role}},undefined,"legacy"),false);
 for(const role of [0,1,2,3]) assert.equal(enforceCharacterBoundary("legacy",role),true);
 assert.equal(enforceCharacterBoundary("maintenance",4),false);
 assert.equal(enforceCharacterBoundary("focused",4),true);
 assert.equal(toolVisible({name:"advance"},{user:{role:3}},undefined,"legacy"),false);
});
