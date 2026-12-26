type Access = {
  SUPABASE_URL:string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SUPABASE_KEY?: string;
  GATEWAY_KEY?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
  RESOURCE_MONITOR?: string;
};
type Source = "mcp" | "connector" | "scheduled" | "webhook";
const refused = new Map<string,number>();
async function meter(env: Access, name:string, params:Record<string,unknown>) {
  const key=env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_KEY;
  if (!key) throw Error("Meter unavailable");
  const response=await fetch(env.SUPABASE_URL+"/rest/v1/rpc/"+name,{
    method:"POST",redirect:"error",signal:AbortSignal.timeout(4000),
    headers:{apikey:key,"Content-Type":"application/json",...(env.SUPABASE_SERVICE_ROLE_KEY && !key.startsWith("sb_secret_") ? {authorization:"Bearer "+key}:{})},
    body:JSON.stringify(params),
  });
  if(!response.ok) throw Error("Meter unavailable");
  return response.json() as Promise<Record<string,any>>;
}
export async function admit(env:Access,uid:string,source:Source) {
  if(env.RESOURCE_MONITOR!=="1") return true;
  const minute=Math.floor(Date.now()/60000);
  const key=source+":"+uid;
  if(refused.get(key)===minute) return false;
  try {
    const result=await meter(env,"navopath_admit",{p_user:uid,p_source:source,p_gateway:env.GATEWAY_KEY});
    if(result.ok===true) return true;
    if (refused.size>=2048) refused.clear();
    refused.set(key,minute);
    return false;
  } catch {
    // A monitoring outage must not block account recovery or planner saves.
    return false;
  }
}
export const limited=()=>new Response(JSON.stringify({error:"Rate limited"}),{status:429,
 headers:{"Retry-After":String(60-Math.floor(Date.now()/1000)%60),"Content-Type":"application/json","Cache-Control":"no-store"}});
export async function sendResourceAlerts(env: Access) {
  if(env.RESOURCE_MONITOR!=="1" || !env.SUPABASE_SERVICE_ROLE_KEY) return;
  const data=await meter(env,"navopath_resource_admin",{p_action:env.RESEND_API_KEY && env.RESEND_FROM ? "mail":"cleanup"});
  if(!env.RESEND_API_KEY || !env.RESEND_FROM || !data.recipients?.length) return;
  for(const item of data.items) {
    const epoch=Math.floor(Date.parse(item.slot)/1000);
    const response=await fetch("https://api.resend.com/emails",{method:"POST",redirect:"error",signal:AbortSignal.timeout(8000),
      headers:{authorization:"Bearer "+env.RESEND_API_KEY,"Content-Type":"application/json","Idempotency-Key":"resource-"+epoch+"-"+item.subject},
      body:JSON.stringify({from:env.RESEND_FROM,to:[data.recipients[0]],...(data.recipients.length>1 ? {bcc:data.recipients.slice(1)}:{}),
        subject:"NavoPath 资源告警",text:"请求频率异常，已启动保护。请在 https://admin.navopath.com 查看详情。\n"+item.slot+" · "+item.subject})});
    if(response.ok) await meter(env,"navopath_resource_admin",{p_action:"sent",p_subject:item.subject,p_rpm:epoch});
  }
}
