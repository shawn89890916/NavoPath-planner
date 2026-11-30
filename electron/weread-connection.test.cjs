const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {createWeReadConnection}=require("./weread-connection.cjs");
const account="11111111-1111-1111-1111-111111111111",other="22222222-2222-2222-2222-222222222222";
const key="wrk-example-token";
function fixture(t,fetchImpl,available=true){
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),"nvp-weread-"));t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
  const safeStorage={isEncryptionAvailable:()=>available,encryptString:v=>Buffer.from(v).map(x=>x^42),decryptString:v=>Buffer.from(v).map(x=>x^42).toString()};
  return {directory,service:createWeReadConnection({directory,safeStorage,fetchImpl})};
}
const response=data=>new Response(JSON.stringify(data));
test("verifies official shelf, encrypts per account, never returns key or shelf contents",async t=>{
  const {directory,service}=fixture(t,async(url,options)=>{
    assert.equal(url,"https://i.weread.qq.com/api/agent/gateway");assert.equal(options.redirect,"error");assert.equal(options.headers.Authorization,"Bearer "+key);
    assert.deepEqual(JSON.parse(options.body),{api_name:"/shelf/sync",skill_version:"1.0.6"});
    return response({books:[{title:"Private title"}],albums:[{}],mp:{id:1},upgrade_info:{version:"1.0.6"}});
  });
  assert.deepEqual(await service.run(account,"status"),{ok:true,connected:false});
  const result=await service.run(account,"connect",key);assert.deepEqual(result.counts,{books:1,audiobooks:1,articles:1});
  assert.doesNotMatch(JSON.stringify(result),/Private title|wrk-example|upgrade_info/);assert.equal(result.upgradeNotice,true);assert.equal(result.ok,true);
  assert.equal(fs.readdirSync(directory).length,2);for(const name of fs.readdirSync(directory))assert.ok(!fs.readFileSync(path.join(directory,name)).includes(key));
  assert.equal((await service.run(other,"status")).connected,false);
  assert.equal((await service.run(account,"test")).ok,true);
  assert.equal((await service.run(account,"disconnect")).connected,false);
  assert.equal(fs.readdirSync(directory).length,0);
});
test("rejects bad keys, unavailable encryption, API errors and failed replacement",async t=>{
  let bad=false;const {service}=fixture(t,async()=>bad?new Response("",{status:401}):response({books:[],albums:[]}));
  assert.equal((await service.run(account,"connect","wrong")).code,"format");
  assert.equal((await service.run(account,"connect",key)).ok,true);bad=true;
  assert.equal((await service.run(account,"connect","wrk-other-key")).code,"auth");
  assert.equal((await service.run(account,"status")).connected,true);
  const blocked=fixture(t,async()=>{throw Error("must not fetch")},false);
  assert.equal((await blocked.service.run(account,"connect",key)).code,"storage");
  assert.equal(fs.readdirSync(blocked.directory).length,0);
});
test("never silently falls back to Linux basic_text and disconnect works after storage becomes unavailable",async t=>{
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),"nvp-weread-"));t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
  let basic=false;const safeStorage={isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=>basic?"basic_text":"kwallet",encryptString:v=>Buffer.from(v).map(x=>x^42),decryptString:v=>Buffer.from(v).map(x=>x^42).toString()};
  const service=createWeReadConnection({directory,safeStorage,fetchImpl:async()=>response({books:[],albums:[]})});
  assert.equal((await service.run(account,"connect",key)).ok,true);basic=true;
  assert.equal((await service.run(account,"status")).connected,true);
  assert.equal((await service.run(account,"test")).code,"storage");
  assert.equal((await service.run(other,"connect",key)).code,"storage");
  assert.equal((await service.run(account,"disconnect")).connected,false);
});
test("treats upgrade_info as non-blocking and rejects unapproved scopes or concurrent writes",async t=>{
  let release;const {service}=fixture(t,()=>new Promise(r=>release=r));
  const pending=service.run(account,"connect",key);
  assert.equal((await service.run(account,"disconnect")).code,"busy");
  release(response({books:[{}],albums:[{}],upgrade_info:{version:"1.0.6"}}));const upgraded=await pending;assert.equal(upgraded.ok,true);assert.equal(upgraded.upgradeNotice,true);assert.deepEqual(upgraded.counts,{books:1,audiobooks:1,articles:0});
  assert.equal((await service.run(account,"status")).connected,true);
  assert.equal((await service.run("../outside","status")).code,"account");
});

test("reads sanitized shelf/progress/weekly statistics; isolates credential changes and does not expose secrets",async t=>{
  const calls=[];
  const {service,directory}=fixture(t,async(_url,options)=>{
    const body=JSON.parse(options.body);calls.push(body);
    if(body.api_name==="/shelf/sync")return response({books:[{bookId:"book1",title:"Book",author:"Author",secret:0,readUpdateTime:100,cover:"https://wfqqreader-1252317822.image.myqcloud.com/cover",readerLink:"https://weread.qq.com/web/reader/abc",token:"must-not-return"},{bookId:"book2",title:"Private",secret:1,cover:"https://myqcloud.com.attacker.example/cover",readerLink:"javascript:alert(1)"},{bookId:"book1",title:"Duplicate",secret:0}],albums:[{albumInfo:{albumId:"album1",name:"Audio"},albumInfoExtra:{secret:0,lectureReadUpdateTime:50}}],mp:{id:"mp"}});
    if(body.api_name==="/book/getprogress")return response({bookId:body.bookId,book:{progress:1,readingTime:3600,recordReadingTime:0,updateTime:101,isStartReading:1}});
    if(body.api_name==="/readdata/detail")return response({baseTime:100,totalReadTime:3600,readTimes:{"100":1800,"86500":1800},readDays:2});
    throw Error("Unexpected endpoint");
  });
  // Simulate an installed Beta 144 key file (fake fixture encryption only).
  const {createHash}=require("node:crypto");const filename="weread-"+createHash("sha256").update(account).digest("hex")+".enc";
  fs.writeFileSync(path.join(directory,filename),Buffer.from(key).map(x=>x^42));
  const shelf=await service.run(account,"shelf");assert.equal(shelf.ok,true);assert.equal(shelf.shelf.length,3);
  assert.equal(shelf.shelf[1].private,true);assert.equal(shelf.shelf[1].cover,undefined);assert.equal(shelf.shelf[1].readerLink,undefined);assert.equal(shelf.shelf[0].cover,"https://wfqqreader-1252317822.image.myqcloud.com/cover");
  assert.doesNotMatch(JSON.stringify(shelf),/must-not-return|wrk-example/);
  const id=shelf.connectionId;assert.ok(id);
  const next=await service.run(account,"progress","book1");assert.equal(next.connectionId,id);assert.equal(next.progress.percent,1);assert.equal(next.progress.seconds,3600);assert.equal(next.progress.streamId,createHash("sha256").update("navopath-weread-stream-v1:").update(createHash("sha256").update(key).digest("hex").slice(0,40)).update(":").update("book1").digest("hex").slice(0,40));
  assert.deepEqual(calls.at(-1),{api_name:"/book/getprogress",skill_version:"1.0.6",bookId:"book1"});
  const stats=await service.run(account,"statistics");assert.equal(stats.statistics.totalSeconds,3600);assert.equal(stats.statistics.period,"weekly");assert.equal(stats.statistics.days.length,2);
  assert.equal((await service.run(account,"statistics","monthly")).statistics.period,"monthly");
  assert.equal((await service.run(account,"statistics","invalid")).code,"format");
  assert.equal((await service.run(account,"connect",key)).ok,true);assert.equal((await service.run(account,"shelf")).connectionId,id);
  assert.equal((await service.run(account,"connect","wrk-other-key")).ok,true);assert.notEqual((await service.run(account,"shelf")).connectionId,id);
  assert.equal((await service.run(other,"shelf")).code,"not-connected");
});
test("rejects mismatched book IDs and invalid progress payloads",async t=>{
  let malformed=false;const {service}=fixture(t,async(_u,opts)=>JSON.parse(opts.body).api_name==="/shelf/sync"?response({books:[],albums:[]}):response({bookId:malformed?"book":"other",book:{progress:101}}));
  assert.equal((await service.run(account,"connect",key)).ok,true);
  assert.equal((await service.run(account,"progress","book")).code,"response");malformed=true;assert.equal((await service.run(account,"progress","book")).code,"response");
});

test("uses ordinary readingTime, never falls back to the recitation counter", async t=>{
  let book={progress:15,readingTime:1520,recordReadingTime:0,updateTime:101,isStartReading:1};
  const {service}=fixture(t,async(_u,opts)=>JSON.parse(opts.body).api_name==="/shelf/sync"?response({books:[],albums:[]}):response({bookId:"book",book}));
  await service.run(account,"connect",key);
  const first=await service.run(account,"progress","book");assert.equal(first.progress.seconds,1520);
  book={...book,readingTime:undefined,recordReadingTime:120};
  const missing=await service.run(account,"progress","book");assert.equal(missing.progress.seconds,undefined);
});

test("uses a stable non-secret stream fingerprint across devices with the same API key",async t=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),"nvp-weread-stream-"));t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
 const {createHash}=require("node:crypto");const check=createHash("sha256").update(key).digest("hex");
 const safeStorage={isEncryptionAvailable:()=>true,encryptString:v=>Buffer.from(v).map(x=>x^42),decryptString:v=>Buffer.from(v).map(x=>x^42).toString()};
 const make=()=>createWeReadConnection({directory,safeStorage,fetchImpl:async(_u,opts)=>{const body=JSON.parse(opts.body);return body.api_name==="/shelf/sync"?response({books:[],albums:[]}):response({bookId:body.bookId,book:{progress:1,readingTime:10,updateTime:101}});}});
 const a=make(),b=make();await a.run(account,"connect",key);await b.run(other,"connect",key);
 const one=await a.run(account,"progress","book"),two=await b.run(other,"progress","book");
 assert.notEqual(one.connectionId,two.connectionId);assert.equal(one.progress.streamId,two.progress.streamId);assert.equal(one.progress.streamId,createHash("sha256").update("navopath-weread-stream-v1:").update(check.slice(0,40)).update(":").update("book").digest("hex").slice(0,40));
 const another=await a.run(account,"progress","another-book");assert.notEqual(one.progress.streamId,another.progress.streamId);
 assert.doesNotMatch(JSON.stringify(one),new RegExp(key));
});


test("gateway accepts only fixed read routes and schema-defined parameters", async () => {
  const { createWeReadGateway } = require("./weread-gateway.cjs");
  const calls = [];
  const request = createWeReadGateway(async (url, options) => {
    calls.push(JSON.parse(options.body));
    assert.equal(url, "https://i.weread.qq.com/api/agent/gateway");
    assert.equal(options.redirect, "error");
    assert.ok(options.signal instanceof AbortSignal);
    return response({ bookId: "book" });
  });

  assert.deepEqual(await request(key, "/shelf/mutate", "1.0.6"), { ok: false, code: "format" });
  assert.deepEqual(await request(key, "/book/getprogress", "1.0.6", null), { ok: false, code: "format" });
  assert.deepEqual(await request(key, "/readdata/detail", "1.0.6", { mode: "custom", baseTime: 0 }), { ok: false, code: "format" });
  assert.equal(calls.length, 0);
  const result = await request(key, "/book/getprogress", "1.0.7", { bookId: "book", api_name: "/shelf/mutate", skill_version: "wrong" });
  assert.deepEqual(calls, [{ api_name: "/book/getprogress", skill_version: "1.0.7", bookId: "book" }]);
  assert.deepEqual(result, { ok: true, data: { bookId: "book" } });
});

test("gateway rejects redirects and cancels responses above its streamed size limit", async () => {
  const { createWeReadGateway } = require("./weread-gateway.cjs");
  const redirected = createWeReadGateway(async () => Response.redirect("https://weread.qq.com/", 307));
  assert.deepEqual(await redirected(key, "/shelf/sync", "1.0.6"), { ok: false, code: "network" });

  let cancelled = false;
  const oversized = createWeReadGateway(async () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(new Uint8Array(8 * 1024 * 1024 + 1)); },
    cancel() { cancelled = true; },
  })));
  assert.deepEqual(await oversized(key, "/shelf/sync", "1.0.6"), { ok: false, code: "response" });
  assert.equal(cancelled, true);
});


test("the plugin uses local encrypted credentials and receives only its WeRead read fields", async t => {
  const requests = [];
  const { directory, service } = fixture(t, async (_url, options) => {
    const body = JSON.parse(options.body);
    requests.push(body);
    if (options.headers.Authorization !== "Bearer " + key) return response({ errcode: 9, upgrade_info: { credential: key } });
    return response({
      books: [{ bookId: "book", title: "Useful title", author: key, raw: "private raw field" }],
      albums: [], mp: { secret: key }, upgrade_info: { credential: key },
    });
  });
  const version = "1.0.7";
  const connected = await service.runPlugin(account, { kind: "connect", version, credential: key });
  assert.equal(connected.connected, true);
  assert.deepEqual(connected.payload.books, [{}]);
  assert.equal(connected.payload.hasArticles, true);
  assert.equal(connected.payload.upgrade_info, true);
  assert.doesNotMatch(JSON.stringify(connected), /Useful title|wrk-example|private raw field/);
  assert.equal((await service.runPlugin(other, { kind: "shelf", version })).code, "not-connected");
  const shelf = await service.runPlugin(account, { kind: "shelf", version });
  assert.deepEqual(shelf.payload.books, [{ bookId: "book", title: "Useful title" }]);
  assert.equal(shelf.connectionId, connected.connectionId);
  assert.deepEqual(requests, Array.from({ length: 2 }, () => ({ api_name: "/shelf/sync", skill_version: version })));

  const bad = await service.runPlugin(account, { kind: "connect", version, credential: "wrk-wrong-key" });
  assert.deepEqual(bad, { ok: true, connected: false, payload: { errcode: 9, upgrade_info: true } });
  assert.equal((await service.runPlugin(account, { kind: "status" })).connectionId, connected.connectionId);
  assert.equal((await service.run(account, "status")).connected, true);
  for (const name of fs.readdirSync(directory)) assert.ok(!fs.readFileSync(path.join(directory, name)).includes(key));
  await service.runPlugin(account, { kind: "disconnect" });
  assert.equal((await service.run(account, "status")).connected, false);
});
