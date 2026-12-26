type Access = {
  SUPABASE_URL:string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SUPABASE_KEY?: string;
  GATEWAY_KEY?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
  RESOURCE_MONITOR?: string;
  ADMIN_ALERT_EMAILS?: string;
  SUPABASE_EGRESS_LIMIT_BYTES?: string;
  SUPABASE_DB_LIMIT_BYTES?: string;
};
type Source = "mcp" | "connector" | "scheduled" | "webhook";
class MeterHttpError extends Error {
  status: number;
  constructor(status: number, message = "Meter unavailable") {
    super(message);
    this.name = "MeterHttpError";
    this.status = status;
  }
}
const refused = new Map<string,number>();
async function meter(env: Access, name:string, params:Record<string,unknown>) {
  const key=env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_KEY;
  if (!key) throw Error("Meter unavailable");
  const response=await fetch(env.SUPABASE_URL+"/rest/v1/rpc/"+name,{
    method:"POST",redirect:"error",signal:AbortSignal.timeout(4000),
    headers:{apikey:key,"Content-Type":"application/json",...(env.SUPABASE_SERVICE_ROLE_KEY && !key.startsWith("sb_secret_") ? {authorization:"Bearer "+key}:{})},
    body:JSON.stringify(params),
  });
  if(!response.ok) throw new MeterHttpError(response.status);
  return response.json() as Promise<Record<string,any>>;
}
function parseRecipients(raw?: string) {
  return (raw || "").split(",").map(s=>s.trim()).filter(Boolean);
}
function positiveInt(raw?: string) {
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : undefined;
}
function formatAlertEmail(item:{slot:string;subject:string;severity?:string;hits?:number}) {
  const critical = item.severity === "critical";
  if (item.subject === "supabase_egress") {
    return {
      subject: critical ? "NavoPath Supabase 出站流量严重告警" : "NavoPath Supabase 出站流量预警",
      text: (critical
        ? "Supabase 出站流量已接近或超过免费套餐 5 GB 上限（≥85% 或返回 HTTP 402），请立即检查同步频率或清理异常请求。"
        : "Supabase 出站流量已达到免费套餐 5 GB 上限的预警阈值（≥70%），请提前关注用量。")
        + "\n请在 https://admin.navopath.com 查看详情。\n"+item.slot+" · "+item.subject,
    };
  }
  if (item.subject === "supabase_db") {
    return {
      subject: critical ? "NavoPath 数据库空间严重告警" : "NavoPath 数据库空间预警",
      text: (critical
        ? "Supabase 数据库空间已接近免费套餐 500 MB 上限（≥85%），请立即检查大表或清理历史记录。"
        : "Supabase 数据库空间已达到免费套餐 500 MB 上限的预警阈值（≥70%），请提前关注容量。")
        + "\n请在 https://admin.navopath.com 查看详情。\n"+item.slot+" · "+item.subject,
    };
  }
  return {
    subject: "NavoPath 资源告警",
    text: "请求频率异常，已启动保护。请在 https://admin.navopath.com 查看详情。\n"+item.slot+" · "+item.subject,
  };
}
async function sendQuotaExceededFallback(env: Access) {
  const recipients = parseRecipients(env.ADMIN_ALERT_EMAILS);
  if (!env.RESEND_API_KEY || !env.RESEND_FROM || !recipients.length) return;
  const day = new Date().toISOString().slice(0, 10);
  await fetch("https://api.resend.com/emails",{
    method:"POST",redirect:"error",signal:AbortSignal.timeout(8000),
    headers:{
      authorization:"Bearer "+env.RESEND_API_KEY,
      "Content-Type":"application/json",
      "Idempotency-Key":"resource-402-"+day,
    },
    body:JSON.stringify({
      from:env.RESEND_FROM,
      to:[recipients[0]],
      ...(recipients.length>1 ? {bcc:recipients.slice(1)}:{}),
      subject:"NavoPath Supabase 出站流量超限告警 (HTTP 402)",
      text:"Supabase 返回 HTTP 402（配额或出站流量超限），后台定时任务与同步可能已暂停。\n请在 https://admin.navopath.com 与 Supabase 控制台检查状态。\n"+day+" · supabase_egress",
    }),
  });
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
export async function reportSupabaseQuota(env: Access) {
  if(env.RESOURCE_MONITOR!=="1" || !env.SUPABASE_SERVICE_ROLE_KEY) return null;
  const payload:Record<string,unknown> = {};
  const egressLimit = positiveInt(env.SUPABASE_EGRESS_LIMIT_BYTES);
  const dbLimit = positiveInt(env.SUPABASE_DB_LIMIT_BYTES);
  if(egressLimit) payload.egressLimitBytes = egressLimit;
  if(dbLimit) payload.dbLimitBytes = dbLimit;
  try {
    return await meter(env,"navopath_resource_admin",{p_action:"quota_report",p_payload:payload});
  } catch (error) {
    if (error instanceof MeterHttpError && error.status === 402) {
      await sendQuotaExceededFallback(env).catch(()=>undefined);
    }
    return null;
  }
}
export async function sendResourceAlerts(env: Access) {
  if(env.RESOURCE_MONITOR!=="1" || !env.SUPABASE_SERVICE_ROLE_KEY) return;
  let data: Record<string,any>;
  try {
    data=await meter(env,"navopath_resource_admin",{p_action:env.RESEND_API_KEY && env.RESEND_FROM ? "mail":"cleanup"});
  } catch (error) {
    if (error instanceof MeterHttpError && error.status === 402) {
      await sendQuotaExceededFallback(env).catch(()=>undefined);
      return;
    }
    throw error;
  }
  if(!env.RESEND_API_KEY || !env.RESEND_FROM || !data.recipients?.length) return;
  for(const item of data.items) {
    const epoch=Math.floor(Date.parse(item.slot)/1000);
    const mail=formatAlertEmail(item);
    const response=await fetch("https://api.resend.com/emails",{method:"POST",redirect:"error",signal:AbortSignal.timeout(8000),
      headers:{authorization:"Bearer "+env.RESEND_API_KEY,"Content-Type":"application/json","Idempotency-Key":"resource-"+epoch+"-"+item.subject},
      body:JSON.stringify({from:env.RESEND_FROM,to:[data.recipients[0]],...(data.recipients.length>1 ? {bcc:data.recipients.slice(1)}:{}),
        subject:mail.subject,text:mail.text})});
    if(response.ok) await meter(env,"navopath_resource_admin",{p_action:"sent",p_subject:item.subject,p_rpm:epoch});
  }
}
