export interface ConnectionRequest {
  action:
    | "list"
    | "rotate"
    | "disconnect"
    | "authorize"
    | "preview"
    | "confirm"
    | "refresh";
  provider?: string;
  project?: string;
  scope?: string;
  fingerprint?: string;
}
export interface ConnectionLink {
  provider: string;
  account: string;
  project?: string;
  scope?: string;
  lastOk?: string;
  problem?: string;
}
export interface ConnectionResponse {
  links?: ConnectionLink[];
  enabled?: string[];
  projects?: { id: string; title: string }[];
  url?: string;
  secret?: string;
  added?: number;
  fingerprint?: string;
  tasks?: {
    title: string;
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
    requestConnection?: (payload: ConnectionRequest) => Promise<ConnectionResponse>;
  }
}
