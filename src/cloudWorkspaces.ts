import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { PlannerApi, PlannerData, Settings, WorkspaceInfo } from "./types";
import { selectedSpace, setSpace } from "./workspaceScope";
import { getDefaultSettings } from "./defaultSettings";
import { normalizeWorkspaceIcon } from "./workspaceIcons";
import { pickAccountLevelSettings } from "./accountSettingsScope";

function isMissingRpcError(error: any): boolean {
  if (!error) return false;
  return error.code === "PGRST202"
    || Number(error.status ?? error.statusCode) === 404
    || /Could not find the function/i.test(error.message || "");
}

export function workspaceActions({
  supabase,
  requireUser,
  ensureProfile,
  emptyCloudData,
  current,
  version: readVersion,
  isCurrentAuth,
  retryTransientRequest,
}: {
  supabase: SupabaseClient;
  requireUser: () => Promise<User>;
  ensureProfile: (user: User) => Promise<{ settings: Settings; revision: number }>;
  emptyCloudData: () => PlannerData;
  current: () => string | undefined;
  version: () => number;
  isCurrentAuth: (id: string, version: number) => boolean;
  retryTransientRequest?: (call: () => any, options?: { retryNetworkFailures?: boolean; retryAuthRejection?: boolean }) => Promise<any>;
}): Required<Pick<PlannerApi, "listWorkspaces" | "createWorkspace" | "editWorkspace" | "deleteWorkspace" | "selectWorkspace">> {
  const run = async (call: () => any) => retryTransientRequest
    ? retryTransientRequest(call, { retryNetworkFailures: true })
    : Promise.resolve().then(call);

  return {
    async listWorkspaces() {
      const user = await requireUser();
      const rpcRes = await run(() => supabase.rpc("list_user_workspaces"));
      if (!rpcRes.error && Array.isArray(rpcRes.data)) {
        return rpcRes.data.map((row: any): WorkspaceInfo => {
          const isDefault = Boolean(row.is_default) || !row.id;
          return {
            id: isDefault ? "" : String(row.id),
            title: typeof row.title === "string" ? row.title.trim() : "",
            icon: normalizeWorkspaceIcon(row.icon, isDefault),
            isDefault,
            revision: typeof row.revision === "number" ? row.revision : Number(row.revision || 0),
          };
        });
      }

      if (rpcRes.error && !isMissingRpcError(rpcRes.error)) {
        throw new Error(rpcRes.error.message);
      }

      // Fallback when migration RPC is not yet deployed.
      const [profileRes, spacesRes] = await Promise.all([
        run(() => supabase.from("dayflow_profiles").select("settings,revision").eq("user_id", user.id).maybeSingle()),
        run(() => supabase.from("navopath_workspaces").select("id,title,icon,revision").eq("user_id", user.id).order("created_at")),
      ]);
      if (spacesRes.error) throw new Error(spacesRes.error.message);
      const defaultMeta = (profileRes.data?.settings as Settings | undefined)?.defaultWorkspaceMeta;
      const defaultRow: WorkspaceInfo = {
        id: "",
        title: typeof defaultMeta?.title === "string" ? defaultMeta.title.trim() : "",
        icon: normalizeWorkspaceIcon(defaultMeta?.icon, true),
        isDefault: true,
        revision: Number(profileRes.data?.revision || 0),
      };
      const customRows: WorkspaceInfo[] = (spacesRes.data || []).map((row: any) => ({
        id: String(row.id),
        title: typeof row.title === "string" ? row.title.trim() : "",
        icon: normalizeWorkspaceIcon(row.icon, false),
        isDefault: false,
        revision: Number(row.revision || 0),
      }));
      return [defaultRow, ...customRows];
    },

    async createWorkspace({ id, title, icon }, initial, expectedOwner) {
      const user = await requireUser();
      if (expectedOwner && expectedOwner !== user.id) throw Error("Account changed");
      const profile = await ensureProfile(user);
      const cleanTitle = title.trim();
      const cleanIcon = normalizeWorkspaceIcon(icon, false);
      const settings: Settings = initial?.settings ?? {
        ...getDefaultSettings(),
        ...pickAccountLevelSettings(profile.settings, { includeExtensions: true }),
      };
      if (current() !== user.id) throw new Error("Account changed");
      const { error } = await run(() => supabase.from("navopath_workspaces").insert({
        id,
        title: cleanTitle,
        icon: cleanIcon,
        data: initial?.data ?? emptyCloudData(),
        settings: { ...settings, workspaceIdentity: undefined, defaultWorkspaceMeta: undefined, hasApiKey: false, apiKeyPreview: "" },
      }));
      if (error) {
        if (initial && error.code === "23505") {
          const found = await run(() => supabase.from("navopath_workspaces").select("id").eq("id", id).eq("user_id", user.id).maybeSingle());
          if (found.data?.id === id) return;
        }
        throw new Error(error.message);
      }
    },

    async editWorkspace({ id, title, icon, isDefault }) {
      const user = await requireUser();
      const cleanTitle = title.trim();
      const targetIsDefault = Boolean(isDefault) || !id;
      const cleanIcon = normalizeWorkspaceIcon(icon, targetIsDefault);
      if (targetIsDefault) {
        const rpcRes = await run(() => supabase.rpc("update_default_workspace_meta", {
          next_title: cleanTitle,
          next_icon: cleanIcon,
        }));
        if (!rpcRes.error) return;
        if (!isMissingRpcError(rpcRes.error)) throw new Error(rpcRes.error.message);
        // Legacy fallback: update dayflow_profiles.settings.defaultWorkspaceMeta directly.
        const currentProfile = await run(() => supabase.from("dayflow_profiles").select("settings").eq("user_id", user.id).single());
        if (currentProfile.error) throw new Error(currentProfile.error.message);
        const nextSettings = {
          ...(currentProfile.data?.settings || {}),
          defaultWorkspaceMeta: { title: cleanTitle, icon: cleanIcon },
        };
        const { error } = await run(() => supabase.from("dayflow_profiles").update({ settings: nextSettings }).eq("user_id", user.id));
        if (error) throw new Error(error.message);
        return;
      }

      if (!cleanTitle) throw new Error("Workspace title is required");
      const { error } = await run(() => supabase.from("navopath_workspaces").update({ title: cleanTitle, icon: cleanIcon })
        .eq("user_id", user.id).eq("id", id).select("id").single());
      if (error) throw new Error(error.message);
    },

    async deleteWorkspace(id, expectedOwner) {
      const user = await requireUser();
      if (expectedOwner && expectedOwner !== user.id) throw Error("Account changed");
      if (!id) throw new Error("Default workspace cannot be deleted");
      const rpcRes = await run(() => supabase.rpc("delete_navopath_workspace", {
        target_workspace_id: id,
      }));
      if (rpcRes.error) throw new Error(rpcRes.error.message);
      const row = Array.isArray(rpcRes.data) ? rpcRes.data[0] : rpcRes.data;
      if (selectedSpace(user.id) === id) {
        setSpace(user.id, "");
      }
      return {
        deletedId: row?.deleted_id || id,
        revokedTokenCount: Number(row?.revoked_token_count || 0),
      };
    },

    async selectWorkspace(id, expectedOwner) {
      const user = await requireUser();
      if (expectedOwner && user.id !== expectedOwner) throw Error("Account changed");
      const version = readVersion();
      const targetId = id || "";
      const result = await run(() => supabase.from(targetId ? "navopath_workspaces" : "dayflow_profiles")
        .select("revision").eq("user_id", user.id).eq(targetId ? "id" : "user_id", targetId || user.id).single());
      if (!result.data || result.error || !isCurrentAuth(user.id, version)) throw new Error("Workspace unavailable");
      setSpace(user.id, targetId);
    },
  };
}
