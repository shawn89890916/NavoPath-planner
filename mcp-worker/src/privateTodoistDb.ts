import { Client } from "pg";

export type PrivateTodoistBinding = { connectionString: string };
export type OutboundOp = "preview" | "reserve" | "link";
export type VerifiedLease = Readonly<{ uid: string; generation: string; lease: string }>;
export type PrivateTodoist = (
  binding: PrivateTodoistBinding, verified: VerifiedLease, op: OutboundOp,
  payload: Readonly<Record<string, unknown>>,
) => Promise<any>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATEMENT = "select todoist_worker_private.outbound($1::text, $2::uuid, $3::uuid, $4::uuid, $5::jsonb) as value";
type Pg = {
  connect: () => Promise<unknown>;
  query: (sql: string, params: string[]) => Promise<{ rows: { value: unknown }[] }>;
  end: () => Promise<unknown>;
};
export const makePrivateTodoist = (createClient: (binding: PrivateTodoistBinding) => Pg): PrivateTodoist =>
  async (binding, { uid, generation, lease }, op, payload) => {
    if (!binding?.connectionString || ![uid, generation, lease].every(x => typeof x === "string" && UUID.test(x)))
      throw Error("Invalid private Todoist context");
    if (!["preview", "reserve", "link"].includes(op)) throw Error("Invalid operation");
    // Bind only Worker-picked fields. The three authority claims are separate SQL
    // parameters and are never read from request JSON or HTTP headers.
    const body = op === "preview" ? (Number.isSafeInteger(payload.page) ? {page:payload.page, project:payload.project} : {})
      : op === "reserve" ? { taskId: payload.taskId, expected: payload.expected, snapshot: payload.snapshot }
      : { taskId: payload.taskId, externalId: payload.externalId, snapshot: payload.snapshot };
    const client = createClient(binding);
    try {
      await client.connect();
      const r = await client.query(STATEMENT, [op, uid, generation, lease, JSON.stringify(body)]);
      if (r.rows.length !== 1 || !r.rows[0].value || typeof r.rows[0].value !== "object")
        throw Error("Invalid private Todoist result");
      return r.rows[0].value;
    } finally {
      // Hyperdrive already pools connections. Do not leak credentials or driver errors.
      await client.end().catch(() => {});
    }
  };

export const privateTodoistDb = makePrivateTodoist((binding) => new Client({
  connectionString: binding.connectionString, connectionTimeoutMillis: 5000, query_timeout: 8000,
}));
