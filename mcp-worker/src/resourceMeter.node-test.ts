import test from "node:test";
import assert from "node:assert/strict";
import {admit,sendResourceAlerts} from "./resourceMeter.ts";
const env={RESOURCE_MONITOR:"1",SUPABASE_URL:"https://db.invalid",SUPABASE_SERVICE_ROLE_KEY:"test"};
test("refusal is scoped to one user",async t=>{
  t.mock.method(Date,"now",()=>90000);
  const api=t.mock.method(globalThis,"fetch",async (_:unknown,init:RequestInit)=>Response.json({ok:JSON.parse(String(init.body)).p_user==="b"}));
  assert.equal(await admit(env,"a","mcp"),false);
  assert.equal(await admit(env,"a","mcp"),false);
  assert.equal(await admit(env,"b","mcp"),true);
  assert.equal(api.mock.calls.length,2);
});
test("only claim configured mail and acknowledge accepted requests",async t=>{
  const calls:string[]=[];
  let status=429;
  t.mock.method(globalThis,"fetch",async (url:string,init:RequestInit)=>{
    const body=JSON.parse(String(init.body));
    calls.push(body.p_action||"send");
    if(url==="https://api.resend.com/emails"){
      assert.deepEqual(body.bcc,["admin@example.org"]);
      assert.deepEqual(body.to,["owner@example.org"]);
      assert.equal(new Headers(init.headers).get("Idempotency-Key"),"resource-3600-global");
      return new Response(null,{status});
    }
    return Response.json({items:[{slot:"1970-01-01T01:00:00Z",subject:"global"}],recipients:["owner@example.org","admin@example.org"]});
  });
  await sendResourceAlerts(env);
  const ready={...env,RESEND_API_KEY:"test",RESEND_FROM:"test@example.org"};
  await sendResourceAlerts(ready);
  status=200;
  await sendResourceAlerts(ready);
  assert.deepEqual(calls,["cleanup","mail","send","mail","send","sent"]);
});
