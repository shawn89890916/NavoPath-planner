import test from "node:test";
import assert from "node:assert/strict";
import {admit,reportSupabaseQuota,sendResourceAlerts} from "./resourceMeter.ts";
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
test("reportSupabaseQuota sends quota_report and swallows transient failures",async t=>{
  const payloads:unknown[]=[];
  let fail=false;
  t.mock.method(globalThis,"fetch",async (_:string,init:RequestInit)=>{
    payloads.push(JSON.parse(String(init.body)));
    return fail ? new Response(null,{status:503}) : Response.json({upstreamStatus:"healthy"});
  });
  const ok = await reportSupabaseQuota({...env,SUPABASE_EGRESS_LIMIT_BYTES:"5368709120",SUPABASE_DB_LIMIT_BYTES:"524288000"});
  assert.deepEqual(ok,{upstreamStatus:"healthy"});
  fail=true;
  const fallback = await reportSupabaseQuota(env);
  assert.equal(fallback,null);
  assert.equal(payloads.length,2);
  assert.deepEqual(payloads[0],{p_action:"quota_report",p_payload:{egressLimitBytes:5368709120,dbLimitBytes:524288000}});
});
test("sendResourceAlerts formats quota warning/critical emails and respects 402 fallback",async t=>{
  const emails:{subject:string;text:string;key:string|null;to:string[];bcc?:string[]}[]=[];
  let rpcStatus=200;
  t.mock.method(globalThis,"fetch",async (url:string,init:RequestInit)=>{
    const body=JSON.parse(String(init.body));
    if(url==="https://api.resend.com/emails"){
      emails.push({subject:body.subject,text:body.text,key:new Headers(init.headers).get("Idempotency-Key"),to:body.to,bcc:body.bcc});
      return new Response(null,{status:200});
    }
    if(rpcStatus!==200) return new Response(null,{status:rpcStatus});
    if(body.p_action==="sent") return Response.json({});
    return Response.json({
      items:[
        {slot:"1970-01-02T00:00:00Z",subject:"supabase_egress",severity:"warning",hits:1},
        {slot:"1970-01-02T00:00:00Z",subject:"supabase_db",severity:"critical",hits:2},
      ],
      recipients:["owner@example.org"],
    });
  });
  const ready={...env,RESEND_API_KEY:"test",RESEND_FROM:"test@example.org",ADMIN_ALERT_EMAILS:"fallback1@example.org, fallback2@example.org"};
  await sendResourceAlerts(ready);
  assert.equal(emails.length,2);
  assert.match(emails[0].subject,/出站流量预警/);
  assert.equal(emails[0].key,"resource-86400-supabase_egress");
  assert.match(emails[1].subject,/数据库空间严重告警/);
  assert.equal(emails[1].key,"resource-86400-supabase_db");

  rpcStatus=402;
  await sendResourceAlerts(ready);
  assert.equal(emails.length,3);
  assert.match(emails[2].subject,/HTTP 402/);
  assert.deepEqual(emails[2].to,["fallback1@example.org"]);
  assert.deepEqual(emails[2].bcc,["fallback2@example.org"]);
  assert.match(emails[2].key||"",/^resource-402-\d{4}-\d{2}-\d{2}$/);
});
