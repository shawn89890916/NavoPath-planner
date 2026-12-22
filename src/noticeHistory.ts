import type { SupabaseClient } from "@supabase/supabase-js";
import type { Settings } from "./types";
type Entries = NonNullable<Settings["dismissedAnnouncements"]>;
let client: SupabaseClient | undefined;
export function setNoticeClient(value?: SupabaseClient) { client = value; }
export async function shareDismissals(owner: string | undefined, entries: Entries) {
  if (!client || !owner || owner === "local") return;
  const missing = entries.map(({revision,zh,en})=>({uid:owner,revision,zh,en}));
  if (missing.length) await client.from("navopath_notice_history").upsert(missing,{ignoreDuplicates:true});
}
export async function noticeHistory(owner: string | undefined, entries: Entries) {
  if (!client || !owner || owner === "local") return entries;
  const {data,error} = await client.from("navopath_notice_history").select("revision,zh,en")
    .eq("uid",owner).order("dismissed_at",{ascending:false});
  if (error || !data) return entries;
  const known = new Set(data.map(row=>row.revision));
  const missing = entries.filter(row=>!known.has(row.revision));
  if (missing.length) void shareDismissals(owner,missing).catch(()=>{});
  return [...missing,...data] as Entries;
}
