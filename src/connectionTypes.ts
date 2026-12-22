interface Values {
  title: string;
  dueDate: string | null;
  completed: boolean;
}
export interface Conflict {
  taskId: string;
  local: Values;
  remote: Values;
  fields: (keyof Values)[];
}
export interface ImportRule {
  write?: boolean;
  projectId?: string;
  label?: string;
}
export interface ConnectionRequest {
  expectedOwner?: string;
  resolveDuplicate?: boolean;
  action:
    | "exportPreview"
    | "exportConfirm"
    | "options"
    | "pause"
    | "resolve"
    | "bind"
    | "list"
    | "rotate"
    | "disconnect"
    | "authorize"
    | "preview"
    | "confirm"
    | "refresh";
  access?: string;
  sourceId?: string;
  write?: boolean;
  paused?: boolean;
  rule?: ImportRule;
  choice?: Conflict & { prefer: "local" | "remote" };
  provider?: string;
  project?: string;
  scope?: string;
  exportPage?: number;
  exportProject?: string;
  exportTask?: { notes?: string; priority?: number; id: string; title: string; dueDate: string | null };
  fingerprint?: string;
}
export interface ConnectionLink {
  workspaceId?: string | null;
  workspaceTitle?: string | null;
  provider: string;
  account: string;
  project?: string;
  scope?: string;
  lastOk?: string;
  writable?: boolean;
  paused?: boolean;
  rule?: ImportRule;
  conflicts?: Conflict[];
  nextCheck?: string;
  summary?: {
    added?: number;
    written?: number;
    updated?: number;
    blocked?: number;
  };
  problem?: string;
}
export interface ConnectionResponse {
  workspaceId?: string | null;
  workspaceTitle?: string | null;
  links?: ConnectionLink[];
  enabled?: string[];
  todoistExportAvailable?: boolean;
  projects?: { id: string; title: string }[];
  url?: string;
  secret?: string;
  added?: number;
  exported?: number;
  exportDestination?: string;
  exportGroups?: {project:string;total:number}[];
  exportProject?: string;
  exportPage?: number;
  exportTasks?: { notes?: string; priority?: number; id: string; title: string; dueDate: string | null; fingerprint: string }[];
  fingerprint?: string;
  tasks?: {
    title: string;
    known?: boolean;
    protected?: boolean;
    externalId: string;
    dueDate?: string;
    notes?: string;
    url?: string;
  }[];
}

// Account management is available to the NavoPath host only. Keep these
// methods out of the generated plugin and theme SDK model declarations.
declare module "./types" {
  interface PlannerApi {
    requestConnection?: (
      payload: ConnectionRequest,
    ) => Promise<ConnectionResponse>;
  }
}
