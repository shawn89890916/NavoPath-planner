import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Miniflare, Response } from 'miniflare';
const cfg = JSON.parse(readFileSync('wrangler.connect.jsonc'));
assert(!cfg.queues && !cfg.triggers && !cfg.routes);
const id = '12345678-1234-4234-a234-123456789abc';
const origin = 'https://navopath-connect.shawn89890916.workers.dev';
const fake = 'sb_secret_fixture';
let bad = [], lookups = 0;
const mf = new Miniflare({
  modules: true, script: readFileSync(process.argv[2], 'utf8'),
  compatibilityDate: cfg.compatibility_date, compatibilityFlags: cfg.compatibility_flags,
  durableObjects: {MCP_OBJECT:{className:'NavoPathMCP', useSQLite:true}},
  bindings: {...cfg.vars, SUPABASE_SERVICE_ROLE_KEY:fake},
  outboundService: async r => {
    const u = new URL(r.url);
    lookups++;
    if (u.origin !== cfg.vars.SUPABASE_URL || r.headers.get('apikey') !== fake || r.headers.has('authorization')) bad.push('wrong project/headers');
    const table = u.pathname.slice('/rest/v1/'.length);
    if (table==='dayflow_profiles') return Response.json([{data:{tasks:[],projects:[],events:[{id:'fixture',title:'Preview',date:'2026-12-15',startTime:'10:00',endTime:'11:00'}]},settings:{},revision:7}]);
    if (['navopath_calendar_tokens','navopath_mcp_tokens'].includes(table)) return Response.json([{id,user_id:id,last_used_at:new Date().toISOString()}]);
    if (table==='navopath_caldav_credentials') return Response.json([{user_id:id,timezone:'Asia/Shanghai'}]);
    if (table==='rpc/exchange_navopath_sp_pairing_code') return Response.json([{pair_id:id}]);
    bad.push(table); return new Response(null,{status:503});
  },
});
const req=(p,opts)=>mf.dispatchFetch(origin+p,opts);
try {
  for(const path of ['/api/sync/status','/api/notifications','/api/workspace-events','/api/super-productivity/unknown','/api/sync/snapshot','/other']) assert.equal((await req(path)).status,404);
  const meta=await (await req('/.well-known/oauth-protected-resource')).json();
  assert.equal(meta.resource,origin+'/mcp');assert(meta.authorization_servers[0].startsWith(cfg.vars.SUPABASE_URL+'/'));
  assert.equal(lookups,0);
  const path='/calendar/nvc_'+'a'.repeat(64)+'.ics';
  const feed=await req(path);assert.equal(feed.status,200);assert.match(await feed.text(),/SUMMARY:Preview/);
  assert.equal((await req(path,{method:'HEAD'})).status,200);
  assert.equal((await req(path,{headers:{'if-none-match':feed.headers.get('etag')}})).status,304);
  const password='nvd_'+'a'.repeat(64);
  const dav=await req('/caldav/',{method:'PROPFIND',headers:{depth:'0',authorization:'Basic '+btoa(id+':'+password)}});
  assert.equal(dav.status,207);assert.doesNotMatch(await dav.text(),/password_hash|nvd_|sb_secret_|[a-f0-9]{64}/);
  const sp=await req('/api/super-productivity/exchange',{method:'POST',body:JSON.stringify({code:'nvp_sp_v2_'+'a'.repeat(64)})});
  assert.match((await sp.json()).token,/^nvs_v2_[a-f0-9]{64}$/);
  console.log('PASS metadata, 404, ICS GET HEAD 304, CalDAV, SP exchange');
  const headers={'content-type':'application/json',accept:'application/json, text/event-stream',authorization:'Bearer nvp_'+'b'.repeat(64)};
  async function rpc(method,params={}) {
    const r=await req('/mcp',{method:'POST',headers,body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
    const body=await r.text();
    assert.equal(r.status,200,body.slice(0,250));
    if(r.headers.has('mcp-session-id')) headers['mcp-session-id']=r.headers.get('mcp-session-id');
    return JSON.parse(body.match(/^data: (.+)$/m)?.[1]??body).result;
  }
  await rpc('initialize',{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'test',version:'1'}});
  const {tools}=await rpc('tools/list');
  assert.equal(tools.length,10); assert(tools.every(t=>t.annotations?.readOnlyHint));
  const summary=await rpc('tools/call',{name:'get_workspace_summary',arguments:{}});
  assert(!summary.isError);
  assert.deepEqual(bad,[]);
  console.log('PASS MCP initialize, 10 read-only tools, profile summary, isolated apikey-only fetch',lookups);
} finally {await mf.dispose()}


for (const file of ['plugin.js','index.html']) {
  const source = readFileSync('../integrations/super-productivity-navopath/'+file, 'utf8');
  const select = source.match(/const gateway = ([^;]+);/)[1];
  const legacy = 'https://navopath-mcp.shawn89890916.workers.dev';
  const {runInNewContext} = await import('node:vm');
  const gateway = runInNewContext(select, {BASE:legacy});
  const tail = 'a'.repeat(64);
  assert.equal(gateway('exchange',{code:'nvp_sp_'+tail}), legacy);
  assert.equal(gateway('exchange',{code:'nvp_sp_v2_'+tail}), origin);
  assert.equal(gateway('state',null,'nvs_'+tail), legacy);
  assert.equal(gateway('snapshot',null,'nvs_v2_'+tail), origin);
}
console.log('PASS legacy and preview SP companion routing');
