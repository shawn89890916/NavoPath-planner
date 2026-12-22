import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { PlannerApi, PlannerData, Settings } from "./types";
import { setSpace } from "./workspaceScope";
import { getDefaultSettings } from "./defaultSettings";
export function workspaceActions({supabase, requireUser, ensureProfile, emptyCloudData, current, version: readVersion, isCurrentAuth}: {
  supabase: SupabaseClient;
  requireUser: () => Promise<User>;
  ensureProfile: (user:User)=>Promise<{settings:Settings}>;
  emptyCloudData: ()=>PlannerData;
  current: ()=>string|undefined;
  version: ()=>number;
  isCurrentAuth:(id:string, version:number)=>boolean;
}): Required<Pick<PlannerApi,"listWorkspaces"|"createWorkspace"|"editWorkspace"|"selectWorkspace">> {
  return {
    async listWorkspaces() {
      const user = await requireUser();
      const { data, error } = await supabase.from("navopath_workspaces").select("id,title,icon")
        .eq("user_id", user.id).order("created_at");
      if (error) throw new Error(error.message);
      return data || [];
    },
    async createWorkspace({ id, title, icon }, initial, expectedOwner) {
      const user = await requireUser();
      if (expectedOwner && expectedOwner !== user.id) throw Error("Account changed");
      const profile = await ensureProfile(user);
      const settings = initial?.settings ?? { ...getDefaultSettings(), language: profile.settings.language };
      if (current() !== user.id) throw new Error("Account changed");
      const { error } = await supabase.from("navopath_workspaces").insert({
        id, title, icon, data: initial?.data ?? emptyCloudData(),
        settings: { ...settings, workspaceIdentity: undefined, hasApiKey: false, apiKeyPreview: "" },
      });
      if (error) {
        if (initial && error.code === "23505") {
          const found = await supabase.from("navopath_workspaces").select("id").eq("id", id).eq("user_id", user.id).maybeSingle();
          if (found.data?.id === id) return;
        }
        throw new Error(error.message);
      }
    },
    async editWorkspace({ id, title, icon }) {
      const user = await requireUser();
      const { error } = await supabase.from("navopath_workspaces").update({ title, icon })
        .eq("user_id", user.id).eq("id", id).select("id").single();
      if (error) throw new Error(error.message);
    },
    async selectWorkspace(id, expectedOwner) {
      const user = await requireUser();
      if (user.id !== expectedOwner) throw Error("Account changed");
      const version = readVersion();
      const result = await supabase.from(id ? "navopath_workspaces" : "dayflow_profiles")
        .select("revision").eq("user_id", user.id).eq(id ? "id" : "user_id", id || user.id).single();
      if (!result.data || result.error || !isCurrentAuth(user.id, version)) throw new Error("Workspace unavailable");
      setSpace(user.id, id);
    },
  };
}
