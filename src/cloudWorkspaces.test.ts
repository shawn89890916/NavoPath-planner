import { describe, expect, it, vi } from "vitest";
import { workspaceActions } from "./cloudWorkspaces";
import { getDefaultSettings } from "./defaultSettings";
import { selectedSpace, setSpace } from "./workspaceScope";

const USER_ID = "00000000-0000-4000-8000-000000000001";
const SPACE_ID = "11111111-1111-4111-8111-111111111111";

function setupMocks() {
  const rpcCalls: Array<{ fn: string; args: any }> = [];
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  });

  const supabase: any = {
    rpc: vi.fn(async (fn: string, args: any) => {
      rpcCalls.push({ fn, args });
      if (fn === "list_user_workspaces") {
        return {
          data: [
            { id: null, title: "", icon: "🏠", is_default: true, revision: 2 },
            { id: SPACE_ID, title: "Research", icon: "📚", is_default: false, revision: 4 },
          ],
          error: null,
        };
      }
      if (fn === "update_default_workspace_meta") {
        return { data: [{ revision: 3 }], error: null };
      }
      if (fn === "delete_navopath_workspace") {
        return { data: [{ deleted_id: args.target_workspace_id, revoked_token_count: 2 }], error: null };
      }
      return { data: null, error: null };
    }),
    from: vi.fn(() => ({
      insert: vi.fn(async () => ({ error: null })),
      update: vi.fn(() => ({
        eq: vi.fn().mockReturnThis(),
        select: vi.fn(() => ({ single: vi.fn(async () => ({ data: { id: SPACE_ID }, error: null })) })),
      })),
      select: vi.fn(() => ({
        eq: vi.fn().mockReturnThis(),
        single: vi.fn(async () => ({ data: { revision: 4 }, error: null })),
      })),
    })),
  };

  const actions = workspaceActions({
    supabase,
    requireUser: async () => ({ id: USER_ID, email: "u@example.com" } as any),
    ensureProfile: async () => ({ settings: { ...getDefaultSettings(), language: "zh" }, revision: 2 }),
    emptyCloudData: () => ({
      version: 1, importedSeedVersion: "cloud", generatedAt: "", goals: [], projects: [], tasks: [],
      timeEntries: [], longTasks: [], events: [], notes: [], drafts: [], chat: [], aiMemories: [],
    }),
    current: () => USER_ID,
    version: () => 1,
    isCurrentAuth: () => true,
  });

  return { actions, rpcCalls, supabase };
}

describe("cloudWorkspaces", () => {
  it("lists default and custom workspaces with normalized monochrome icon keys", async () => {
    const { actions } = setupMocks();
    const list = await actions.listWorkspaces();
    expect(list).toEqual([
      { id: "", title: "", icon: "home", isDefault: true, revision: 2 },
      { id: SPACE_ID, title: "Research", icon: "book", isDefault: false, revision: 4 },
    ]);
  });

  it("edits default workspace metadata via update_default_workspace_meta RPC", async () => {
    const { actions, rpcCalls } = setupMocks();
    await actions.editWorkspace({ id: "", title: "Daily", icon: "calendar", isDefault: true });
    expect(rpcCalls[0]).toEqual({
      fn: "update_default_workspace_meta",
      args: { next_title: "Daily", next_icon: "calendar" },
    });
  });

  it("deletes custom workspace, returns revoked token count, and resets active scope to default", async () => {
    const { actions } = setupMocks();
    setSpace(USER_ID, SPACE_ID);
    expect(selectedSpace(USER_ID)).toBe(SPACE_ID);

    const res = await actions.deleteWorkspace(SPACE_ID, USER_ID);
    expect(res).toEqual({ deletedId: SPACE_ID, revokedTokenCount: 2 });
    expect(selectedSpace(USER_ID)).toBe("");

    await expect(actions.deleteWorkspace("", USER_ID)).rejects.toThrow(/Default workspace cannot be deleted/);
  });

  it("selectWorkspace switches reactively without reload", async () => {
    const { actions } = setupMocks();
    await actions.selectWorkspace(SPACE_ID, USER_ID);
    expect(selectedSpace(USER_ID)).toBe(SPACE_ID);
    await actions.selectWorkspace("", USER_ID);
    expect(selectedSpace(USER_ID)).toBe("");
  });

  it("deep-compares account-level object settings and shares one key list", async () => {
    const { ACCOUNT_LEVEL_SETTING_KEYS, settingsValuesEqual, pickAccountLevelSettings } = await import("./accountSettingsScope");
    const { ACCOUNT_LEVEL_SETTING_KEYS: actionKeys } = await import("./multiAccountActions");
    expect(actionKeys).toBe(ACCOUNT_LEVEL_SETTING_KEYS);
    expect(settingsValuesEqual({ flat: 24, glass: 32 }, { glass: 32, flat: 24 })).toBe(true);
    expect(settingsValuesEqual({ flat: 24, glass: 32 }, { flat: 20, glass: 32 })).toBe(false);
    expect(pickAccountLevelSettings({ language: "zh", themeCornerRadii: { flat: 24 }, hideCompleted: true } as any)).toEqual({
      language: "zh",
      themeCornerRadii: { flat: 24 },
    });
  });
});
