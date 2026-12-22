declare module "pg" {
  export interface ClientConfig {
    connectionString?: string;
    connectionTimeoutMillis?: number;
    query_timeout?: number;
  }

  export interface QueryResult<R = Record<string, unknown>> {
    rows: R[];
  }

  export class Client {
    constructor(config?: ClientConfig);
    connect(): Promise<void>;
    query<R = Record<string, unknown>>(text: string, values?: unknown[]): Promise<QueryResult<R>>;
    end(): Promise<void>;
  }
}
