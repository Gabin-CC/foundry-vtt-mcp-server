// Native operations queue: arrival order, bounded waiting, refused when waiting too long.
import test from "node:test";
import assert from "node:assert/strict";
import { createQueue } from "../src/native-advancement.mjs";

const later = (ms, value, log) => () => new Promise(r => setTimeout(() => { log?.push(value); r(value); }, ms));

test("operations run one at a time, in arrival order", async () => {
  const run = createQueue({ max: 8, waitMs: 1000 }), log = [];
  const results = await Promise.all([run(later(30, "a", log)), run(later(5, "b", log)), run(later(1, "c", log))]);
  assert.deepEqual(results, ["a", "b", "c"]);
  assert.deepEqual(log, ["a", "b", "c"]);
});

test("a failed operation does not block the next ones", async () => {
  const run = createQueue({ max: 8, waitMs: 1000 });
  const first = run(async () => { throw new Error("boom"); });
  await assert.rejects(first, /boom/);
  assert.equal(await run(later(1, "ok")), "ok");
});

test("too many waiting, or waiting too long: refused without running", async () => {
  const run = createQueue({ max: 1, waitMs: 20 });
  const slow = run(later(60, "slow"));
  const waiter = run(later(1, "never"));
  await assert.rejects(run(later(1, "extra")), /already waiting/);
  await assert.rejects(waiter, /not started/);
  assert.equal(await slow, "slow");
  assert.equal(await run(later(1, "after")), "after");
});

const { withWorldTransaction } = await import("../src/world-transaction.mjs");
test("a cancelled queued MCP call never starts and does not let a later call overtake the current operation", async () => {
  let open, entered;
  const release = new Promise(resolve => { open = resolve; });
  const began = new Promise(resolve => { entered = resolve; });
  const log = [];
  const first = withWorldTransaction(async () => { log.push("start"); entered(); await release; log.push("finish"); });
  await began;
  const controller = new AbortController();
  const second = withWorldTransaction(async () => log.push("cancelled"), {signal:controller.signal});
  const third = withWorldTransaction(async () => log.push("third"));
  controller.abort();
  await assert.rejects(second,/not started|cancelled/);
  assert.deepEqual(log,["start"]);
  open();
  await Promise.all([first,third]);
  assert.deepEqual(log,["start","finish","third"]);
});
test("an abort after operation entry does not release the lock while the operation drains", async () => {
  let open, entered;
  const release = new Promise(resolve => { open=resolve; });
  const began = new Promise(resolve => { entered=resolve; });
  const controller = new AbortController(), log=[];
  const first=withWorldTransaction(async()=>{entered();await release;log.push("drained");},{signal:controller.signal});
  await began;
  controller.abort();
  const second=withWorldTransaction(async()=>log.push("next"));
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(log,[]);
  open();await Promise.all([first,second]);
  assert.deepEqual(log,["drained","next"]);
});

const { withMutationTransport, markTransactionUncertain, notStarted, nativeRequestMayWrite } = await import("../src/world-transaction.mjs");
const { mkdtemp, readdir, readFile, rm } = await import("node:fs/promises");
const { tmpdir } = await import("node:os");
const { join } = await import("node:path");
async function withReceiptDir(fn) {
  const prior = process.env.SNAPSHOT_DIR;
  const dir = await mkdtemp(join(tmpdir(),"mcp-receipt-test-"));
  process.env.SNAPSHOT_DIR = dir;
  try { return await fn(dir); }
  finally {
    if (prior === undefined) delete process.env.SNAPSHOT_DIR;
    else process.env.SNAPSHOT_DIR = prior;
    await rm(dir,{recursive:true,force:true});
  }
}
const receipts = async dir => (await readdir(dir)).filter(n=>n.endsWith(".pending"));

test("durable receipt precedes first remote write and is retained until the entire operation finishes",async()=>withReceiptDir(async dir=>{
  const session={world:{id:"test-world"}};
  await withWorldTransaction(async()=>{
    await withMutationTransport(session,"native:edit",async()=>{
      const [name]=await receipts(dir);
      assert.ok(name);
      const receipt=JSON.parse(await readFile(join(dir,name),"utf8"));
      assert.equal(receipt.world,"test-world");
      assert.equal(receipt.label,"native:edit");
      assert.ok(receipt.id);
      return "ack";
    });
    assert.equal((await receipts(dir)).length,1);
    await withMutationTransport(session,"document:update:Actor",async()=>[]);
  });
  assert.deepEqual(await receipts(dir),[]);
}));

test("lost acknowledgement retains receipt; future writes blocked even across new session objects",async()=>withReceiptDir(async dir=>{
  const session={world:{id:"test-world"}};
  let writes=0;
  await assert.rejects(withWorldTransaction(()=>withMutationTransport(session,"native:damage",async()=>{
    writes++;throw new Error("simulated lost ack");
  })),/reconciliation/);
  assert.equal((await receipts(dir)).length,1);
  await assert.rejects(withWorldTransaction(()=>withMutationTransport({world:{id:"test-world"}},"document:update:Actor",async()=>{writes++;})),/Unresolved MCP mutation receipt/);
  assert.equal(writes,1);
  // A fresh module instance models coordinator restart: the guard is the file, not process memory.
  const reopened = await import("../src/world-transaction.mjs?restart-test");
  await assert.rejects(reopened.withWorldTransaction(()=>reopened.withMutationTransport(session,"native:edit",async()=>{writes++;})),/Unresolved MCP mutation receipt/);
  assert.equal(writes,1);
  // Read-only work and independent worlds do not remove or bypass that receipt.
  assert.equal(await withWorldTransaction(()=>42),42);
  await withWorldTransaction(()=>withMutationTransport({world:{id:"other-world"}},"document:update:Actor",async()=>[]));
  assert.equal((await receipts(dir)).length,1);
}));

test("a proven not-started refusal clears its receipt; a partial result retains it",async()=>withReceiptDir(async dir=>{
  const session={world:{id:"test-world"}};
  await assert.rejects(withWorldTransaction(()=>withMutationTransport(session,"mock",async()=>{throw notStarted("no action");})),/no action/);
  assert.deepEqual(await receipts(dir),[]);
  const result=await withWorldTransaction(()=>withMutationTransport(session,"mock",async()=>{markTransactionUncertain();return {status:"error",actor:{id:"partial"}};}));
  assert.equal(result.outcome,"uncertain");
  assert.equal(result.actor.id,"partial");
  assert.equal((await receipts(dir)).length,1);
}));

test("cancellation after acknowledged mutation retains receipt rather than inviting replay",async()=>withReceiptDir(async dir=>{
  const session={world:{id:"test-world"}}, controller=new AbortController();
  const result=await withWorldTransaction(async()=>{
    await withMutationTransport(session,"mock",async()=>[]);
    controller.abort();
    return {content:[{type:"text",text:"success"}]};
  },{signal:controller.signal});
  assert.equal(result.isError,true);
  assert.equal((await receipts(dir)).length,1);
}));

test("native action classifier accounts for chat, initiative, consumption and read-only previews",()=>{
  for(const action of ["roll","check","use","damage","unknown"])assert.equal(nativeRequestMayWrite({kind:"action",action}),true);
  assert.equal(nativeRequestMayWrite({kind:"action",action:"sheet"}),false);
  for(const [action,operation] of [["combat","status"],["table","show"],["cards","list"],["music","list"]])assert.equal(nativeRequestMayWrite({kind:"action",action,operation}),false);
  for(const [action,operation] of [["combat","next"],["table","draw"],["cards","deal"],["music","play"],["pause",undefined]])assert.equal(nativeRequestMayWrite({kind:"action",action,operation}),true);
  for(const kind of ["build","advancement","spellbook"]) {
    assert.equal(nativeRequestMayWrite({kind,apply:false}),false);
    assert.equal(nativeRequestMayWrite({kind,apply:true}),true);
  }
  assert.equal(nativeRequestMayWrite({kind:"action",action:"rest",apply:false}),false);
});

test("native IPC timeout removes pending request and ignores late result",async()=>{
  const {sendNativeRequest}=await import("../src/native-advancement.mjs");
  let sent, killed=0;
  const worker={pending:new Map(),child:{send(message,cb){sent=message;cb(null);}}};
  const result=await sendNativeRequest(worker,{request:{kind:"action",action:"damage"}},{timeoutMs:5,stopWorker:()=>{killed++;}});
  assert.equal(result.timeout,true);
  assert.equal(killed,1);
  assert.equal(worker.pending.has(sent.id),false);
  assert.equal(worker.pending.size,0);
});

test("native IPC send failure rejects once and removes the pending request",async()=>{
  const {sendNativeRequest}=await import("../src/native-advancement.mjs");
  let killed=0;
  const worker={pending:new Map(),child:{send(message,cb){cb(new Error("pipe closed"));}}};
  const result=await sendNativeRequest(worker,{}, {timeoutMs:1000,stopWorker:()=>{killed++;}});
  assert.match(result.error,/IPC failed/);
  assert.equal(killed,1);
  assert.equal(worker.pending.size,0);
});

test("raw Foundry socket mutation participates in same durable receipt protocol",async()=>withReceiptDir(async dir=>{
  const {FoundrySession}=await import("../src/foundry.mjs");
  const session=new FoundrySession();session.world={id:"test-world"};
  let attempts=0;
  session.socket={emit(){attempts++;throw new Error("socket send failure");}};
  await assert.rejects(withWorldTransaction(()=>session.doc("update","Actor",{updates:[{_id:"x",name:"new"}]})),/reconciliation/);
  assert.equal((await receipts(dir)).length,1);
  await assert.rejects(withWorldTransaction(()=>session.doc("update","Actor",{updates:[{_id:"x",name:"again"}]})),/Unresolved MCP mutation receipt/);
  assert.equal(attempts,1);
}));

test("partial raw batch acknowledgement is not treated as a successful transaction",async()=>withReceiptDir(async dir=>{
  const {FoundrySession}=await import("../src/foundry.mjs");
  const session=new FoundrySession();session.world={id:"test-world"};
  session.socket={emit(event,request,cb){cb({result:[{_id:"a"}]});}};
  await assert.rejects(withWorldTransaction(()=>session.doc("update","Actor",{updates:[{_id:"a",name:"new"},{_id:"b",name:"new"}]})),/acknowledgement count differs/);
  assert.equal((await receipts(dir)).length,1);
}));

test("operation identity survives successful response loss and coordinator restart",async()=>withReceiptDir(async dir=>{
  const {bindOperation}=await import("../src/world-transaction.mjs");
  const session={world:{id:"world"},userId:"owner"};
  let writes=0;
  const request={name:"edit_actor",arguments:{a:1,b:2}};
  const run=(r)=>withWorldTransaction(async()=>{await bindOperation(session,"request-123",r);return withMutationTransport(session,"native:edit",async()=>{writes++;return {content:[{type:"text",text:"success"}]};});});
  const result=await run(request);
  assert.equal(result._meta["foundry/operation"].status,"acknowledged");
  assert.equal(result._meta["foundry/operation"].id,"request-123");
  await assert.rejects(run({arguments:{b:2,a:1},name:"edit_actor"}),/already recorded \(acknowledged\)/);
  await assert.rejects(run({name:"edit_actor",arguments:{a:3,b:2}}),/different request/);
  const reopened=await import("../src/world-transaction.mjs?operation-restart");
  await assert.rejects(reopened.withWorldTransaction(()=>reopened.bindOperation(session,"request-123",request)),/already recorded/);
  assert.equal(writes,1);
  assert.deepEqual(await receipts(dir),[]);
  // Other accounts have a different identity namespace; never retrieve previous result.
  await withWorldTransaction(()=>bindOperation({...session,userId:"other"},"request-123",request));
}));
test("pre-mutation cancellation does not transmit a write or bind a receipt",async()=>withReceiptDir(async dir=>{
  const controller=new AbortController();let writes=0;
  await assert.rejects(withWorldTransaction(async()=>{controller.abort();return withMutationTransport({world:{id:"world"}},"mock",async()=>{writes++;});},{signal:controller.signal}),/cancelled before mutation/);
  assert.equal(writes,0);assert.deepEqual(await receipts(dir),[]);
}));

test("expired async scope cannot send a detached mutation or restart a transaction",async()=>withReceiptDir(async dir=>{
  let late, writes=0;
  const session={world:{id:"world"},userId:"owner",session:"cookie",user:{role:1}};
  await withWorldTransaction(async()=>{
    late=new Promise(resolve=>setImmediate(async()=>{
      const mutation=await withMutationTransport(session,"late",async()=>{writes++;}).catch(e=>e);
      const transaction=await withWorldTransaction(async()=>{writes++;}).catch(e=>e);
      resolve([mutation,transaction]);
    }));
  });
  const errors=await late;
  assert.ok(errors.every(e=>e.outcome==="not_started"&&/scope already closed/.test(e.message)));
  assert.equal(writes,0);
  assert.deepEqual(await receipts(dir),[]);
}));

test("escaped in-flight transport drains before the next transaction and preserves quarantine",async()=>withReceiptDir(async dir=>{
  let entered, release, detached, outerDone=false;
  const began=new Promise(resolve=>{entered=resolve;});
  const gate=new Promise(resolve=>{release=resolve;});
  const session={world:{id:"world"},userId:"owner",session:"cookie",user:{role:1}};
  const first=withWorldTransaction(async()=>{
    detached=withMutationTransport(session,"detached",async()=>{entered();await gate;return "ack";});
    await began;
    return "premature";
  }).finally(()=>{outerDone=true;});
  await began;
  const refusal=assert.rejects(first,/Detached MCP mutation transport.*reconciliation/);
  let nextEntered=false;
  const next=withWorldTransaction(async()=>{nextEntered=true;});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(outerDone,false);assert.equal(nextEntered,false);
  assert.equal((await receipts(dir)).length,1);
  release();assert.equal(await detached,"ack");
  await refusal;await next;
  assert.equal((await receipts(dir)).length,1);
  await assert.rejects(withWorldTransaction(()=>withMutationTransport(session,"retry",async()=>assert.fail("replayed"))),/Unresolved MCP mutation receipt/);
}));

test("a transport from another identity cannot join a bound operation before or after its first write",async()=>withReceiptDir(async dir=>{
  const {bindOperation}=await import("../src/world-transaction.mjs");
  const session={world:{id:"world"},userId:"owner",session:"cookie",user:{role:1}};
  const foreign=[
    {...session,userId:"other"},
    {...session,session:"different"},
    {...session,user:{role:4}},
    {...session,world:{id:"other-world"}}
  ];
  let writes=0;
  await withWorldTransaction(async()=>{
    await bindOperation(session,"identity-123",{name:"fixture"});
    await assert.rejects(bindOperation(session,"identity-456",{name:"other"}),/rebinding refused/);
    for(const other of foreign)await assert.rejects(withMutationTransport(other,"wrong",async()=>{writes++;}),/identity changed/);
    assert.deepEqual(await receipts(dir),[]);
    await withMutationTransport(session,"allowed",async()=>{writes++;});
    for(const other of foreign)await assert.rejects(withMutationTransport(other,"wrong",async()=>{writes++;}),/identity changed/);
    await withMutationTransport(session,"allowed",async()=>{writes++;});
  });
  assert.equal(writes,2);
  assert.deepEqual(await receipts(dir),[]);
}));

test("an internal transaction without explicit operation binding still cannot change identity mid-write",async()=>withReceiptDir(async dir=>{
  const session={world:{id:"world"},userId:"owner",session:"cookie",user:{role:1}};
  await withWorldTransaction(async()=>{
    await withMutationTransport(session,"first",async()=>true);
    await assert.rejects(withMutationTransport({...session,userId:"other"},"wrong",async()=>assert.fail("foreign write")),/identity changed/);
  });
  assert.deepEqual(await receipts(dir),[]);
}));

test("closing a transaction during asynchronous journal preparation cannot transmit a detached write",async()=>withReceiptDir(async dir=>{
  let task,writes=0;
  const session={world:{id:"world"},userId:"owner",session:"cookie",user:{role:1}};
  await assert.rejects(withWorldTransaction(async()=>{
    task=withMutationTransport(session,"detached",async()=>{writes++;});
  }),/Detached MCP mutation transport/);
  await assert.rejects(task,/closed before transmission/);
  assert.equal(writes,0);
  assert.equal((await receipts(dir)).length,1);
}));

test("another OS process sharing the receipt directory cannot send a concurrent mutation",async()=>withReceiptDir(async dir=>{
  const {execFile}=await import("node:child_process");
  const {promisify}=await import("node:util");
  const run=promisify(execFile);
  const moduleUrl=new URL("../src/world-transaction.mjs",import.meta.url).href;
  const session={world:{id:"world"},userId:"owner",session:"cookie",user:{role:1}};
  await withWorldTransaction(()=>withMutationTransport(session,"parent",async()=>{
    const source=`import {withWorldTransaction,withMutationTransport} from ${JSON.stringify(moduleUrl)};
      try { await withWorldTransaction(()=>withMutationTransport({world:{id:"world"},userId:"another"},"child",async()=>{console.log("WRITE");})); }
      catch(e) { console.log(e.message); }`;
    const {stdout}=await run(process.execPath,["--input-type=module","-e",source],{env:{...process.env,SNAPSHOT_DIR:dir},timeout:10000});
    assert.match(stdout,/Unresolved MCP mutation receipt/);
    assert.doesNotMatch(stdout,/WRITE/);
    return true;
  }));
  assert.deepEqual(await receipts(dir),[]);
}));

test("fulfilled uncertain transport cannot retire quarantine or send a second mutation",async()=>withReceiptDir(async dir=>{
  for(const payload of [{outcome:"uncertain"},{outcome:"partial"},{native_completion:{requires_reconciliation:true}},{completion:{requires_reconciliation:true}},{status:"error"},{status:"partial"},{actor:{partial:true}},{acteur_partiel:true},{erreur:"partial"},{applied:[{error:"partial"}]}]){
    const session={world:{id:"world-"+JSON.stringify(payload)},userId:"owner"};
    let writes=0;
    const result=await withWorldTransaction(async()=>{
      const response=await withMutationTransport(session,"first",async()=>{writes++;return payload;});
      await assert.rejects(withMutationTransport(session,"second",async()=>{writes++;}),/Previous mutation outcome uncertain/);
      return response;
    });
    assert.equal(result.outcome,"uncertain");
    assert.ok(result.mutation_receipt);
    await assert.rejects(withWorldTransaction(()=>withMutationTransport(session,"retry",async()=>{writes++;})),/Unresolved MCP mutation receipt/);
    assert.equal(writes,1);
  }
  assert.equal((await receipts(dir)).length,10);
}));

test("shared write policy: explicit read-only requests, unknown operations may write",async()=>{
  const {nativeRequestMayWrite: workerPolicy}=await import("../native-client/request-write-policy.mjs");
  assert.equal(workerPolicy,nativeRequestMayWrite);
  assert.equal(workerPolicy({kind:"action",action:"sheet"}),false);
  assert.equal(workerPolicy({kind:"build",apply:false}),false);
  assert.equal(workerPolicy({kind:"world",domain:"combat"}),true);
  assert.equal(workerPolicy({kind:"unknown"}),true);
  assert.equal(workerPolicy(null),true);
  for(const kind of ["build","advancement","spellbook"]){
    for(const apply of [undefined, null, "true", 1])assert.equal(workerPolicy({kind,apply}),true);
    assert.equal(workerPolicy({kind,apply:false}),false);
  }
  assert.equal(workerPolicy({kind:"action",action:"edit"}),true);
  assert.equal(workerPolicy({kind:"action",action:"rest",apply:true}),true);
});

test("failure after acknowledgement exposes only a structured receipt and preserves the durable quarantine",async()=>withReceiptDir(async dir=>{
  const {bindOperation}=await import("../src/world-transaction.mjs");
  const session={world:{id:"world"},userId:"owner",session:"cookie",user:{role:4}};
  await assert.rejects(withWorldTransaction(async()=>{
    await bindOperation(session,"revoked-123",{name:"fixture"});
    await withMutationTransport(session,"write",async()=>({private:"not returned"}));
    throw Error("role changed");
  }),error=>{
    assert.equal(error.outcome,"uncertain");
    assert.deepEqual(error.operationReceipt,{id:"revoked-123",status:"uncertain"});
    assert.doesNotMatch(error.message,/not returned|cookie/);
    return /role changed.*reconciliation/.test(error.message);
  });
  assert.equal((await receipts(dir)).length,1);
  const reopened=await import("../src/world-transaction.mjs?revocation-restart");
  await assert.rejects(reopened.withWorldTransaction(()=>reopened.withMutationTransport(session,"retry",async()=>assert.fail("replayed"))),/Unresolved MCP mutation receipt/);
}));

test("reconciliation classifier preserves decisions and previews as non-error results",async()=>{
  const {mutationNeedsReconciliation}=await import("../src/mutation-outcome.mjs");
  for(const status of ["preview","decision_required","invalid_decision","no_change","committed","rested"])
    assert.equal(mutationNeedsReconciliation({status,applied:[]}),false);
  assert.equal(mutationNeedsReconciliation({applied:"not an array"}),false);
  assert.equal(mutationNeedsReconciliation({applied:[null,{error:null}]}),false);
  assert.equal(mutationNeedsReconciliation({actor:{partial:{id:"fixture"}}}),true);
  assert.equal(mutationNeedsReconciliation({status:"observed_unqualified"}),true);
});

test("raw document acknowledgements require exact explicit IDs, not just matching counts",async()=>withReceiptDir(async dir=>{
  const {FoundrySession}=await import("../src/foundry.mjs");
  const cases=[
    ["update",{updates:[{_id:"a"},{_id:"b"}]},[{_id:"b"},{_id:"a"}],true],
    ["update",{updates:[{_id:"a"},{_id:"b"}]},[{_id:"a"},{_id:"c"}],false],
    ["update",{updates:[{_id:"a"},{_id:"b"}]},[{_id:"a"},{_id:"a"}],false],
    ["delete",{ids:["a","b"]},["b","a"],true],
    ["delete",{ids:["a","b"]},[{_id:"a"},{_id:"c"}],false],
    ["create",{keepId:true,data:[{_id:"a"},{name:"assigned"}]},[{_id:"a"},{_id:"b"}],true],
    ["create",{keepId:true,data:[{_id:"a"}]},[{_id:"b"}],false]
  ];
  for(const [i,[action,request,response,ok]] of cases.entries()){
    const session=new FoundrySession();session.world={id:"ack-world-"+i};
    let sent=0;
    session.socket={emit(event,payload,cb){sent++;cb({result:response});}};
    const invoke=()=>withWorldTransaction(()=>session.doc(action,"Actor",request));
    if(ok)assert.deepEqual(await invoke(),response);
    else {
      await assert.rejects(invoke(),/acknowledgement identity differs.*reconciliation/);
      await assert.rejects(invoke(),/Unresolved MCP mutation receipt/);
    }
    assert.equal(sent,1);
  }
  assert.equal((await receipts(dir)).length,4);
}));

test("falsy and non-Error transaction rejections never retire a possible write",async()=>withReceiptDir(async dir=>{
  const {bindOperation}=await import("../src/world-transaction.mjs");
  const values=[undefined,null,false,0,"","opaque rejection"];
  for(const [i,value] of values.entries()){
    await assert.rejects(withWorldTransaction(async()=>{throw value;}),/transaction callback rejected/);
    for(const phase of ["after","during"]){
      const session={world:{id:"falsy-"+phase+"-"+i},userId:"owner",session:"cookie",user:{role:4}};
      const id="falsy-"+phase+"-"+i;
      let writes=0;
      await assert.rejects(withWorldTransaction(async()=>{
        await bindOperation(session,id,{name:"fixture"});
        await withMutationTransport(session,"write",async()=>{
          writes++;
          if(phase==="during")throw value;
          return {status:"committed"};
        });
        throw value;
      }),error=>error.outcome==="uncertain"&&error.operationReceipt?.id===id&&
        error.operationReceipt?.status==="uncertain"&&/reconciliation/.test(error.message));
      await assert.rejects(withWorldTransaction(()=>withMutationTransport(session,"retry",async()=>{writes++;})),/Unresolved MCP mutation receipt/);
      assert.equal(writes,1);
    }
  }
  assert.equal((await receipts(dir)).length,values.length*2);
}));
