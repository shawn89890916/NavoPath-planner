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
