import { remote, type ExternalTask } from "./connectorTasks.ts";
type Data = Record<string, any>;
export const keyProviders = ["github", "linear", "notion"];
const github = "https://api.github.com";
const linear = "https://api.linear.app/graphql";
const notion = "https://api.notion.com/v1/data_sources/";
function query(access: string, query: string, cursor?: string) {
  return remote(linear, {
    method: "POST",
    headers: { authorization: access, "content-type": "application/json" },
    body: JSON.stringify({ query, variables: { cursor } }),
  }).then((r) => {
    if (r.errors?.length || !r.data?.viewer?.id)
      throw Error("Linear unavailable");
    return r.data.viewer;
  });
}
function headers(access: string) {
  return {
    authorization: "Bearer " + access,
    "content-type": "application/json",
    "Notion-Version": "2026-03-11",
    "user-agent": "NavoPath-Connections",
  };
}
export async function identify(provider: string, access: string, id: string) {
  if (typeof access !== "string" || !/^\S{8,2048}$/.test(access))
    throw Error("Invalid key");
  if (provider === "linear")
    return (await query(access, "query { viewer { id } }")).id;
  if (provider === "github")
    return (await remote(github + "/user", { headers: headers(access) })).id;
  if (provider !== "notion" || !/^[a-f\d]{32}$/i.test(id))
    throw Error("Invalid data source");
  return (await remote(notion + id, { headers: headers(access) })).id;
}
export async function readIssues(
  provider: string,
  access: string,
  account: string,
) {
  const tasks: ExternalTask[] = [];
  let cursor: string | undefined;
  function add(
    source: string,
    item: Data,
    title: string,
    notes?: string,
    date?: string,
    url = item.url,
  ) {
    if (!title?.trim()) return;
    tasks.push({
      source,
      externalId: String(item.id),
      title: title.slice(0, 300),
      url,
      notes: notes?.slice(0, 3000),
      dueDate: date?.slice(0, 10),
    });
  }
  for (let page = 1; page <= 10; page++) {
    if (provider === "github") {
      const rows = await remote(
        github + "/issues?filter=assigned&state=open&per_page=100&page=" + page,
        { headers: headers(access) },
      );
      if (!Array.isArray(rows)) throw Error("Invalid issues");
      for (const row of rows)
        if (!row.pull_request)
          add(
            "GitHub",
            row,
            row.title,
            row.body,
            row.milestone?.due_on,
            row.html_url,
          );
      if (rows.length < 100) return tasks;
    } else if (provider === "linear") {
      const user = await query(
        access,
        `query($cursor:String){viewer{id assignedIssues(first:50,after:$cursor,filter:{state:{type:{nin:["completed","canceled"]}}}){nodes{id title description dueDate url} pageInfo{hasNextPage endCursor}}}}`,
        cursor,
      );
      if (String(user.id) !== account) throw Error("Account changed");
      const { nodes, pageInfo } = user.assignedIssues;
      for (const row of nodes)
        add("Linear", row, row.title, row.description, row.dueDate);
      if (!pageInfo.hasNextPage) return tasks;
      cursor = pageInfo.endCursor;
    } else if (provider === "notion") {
      const result = await remote(
        notion + encodeURIComponent(account) + "/query",
        {
          headers: headers(access),
          method: "POST",
          body: JSON.stringify({ start_cursor: cursor, page_size: 100 }),
        },
      );
      for (const row of result.results) {
        const fields = Object.values(row.properties) as Data[];
        if (
          row.archived ||
          row.in_trash ||
          fields.some((x) =>
            /^(done|completed?|已完成|完成)$/i.test(x.status?.name),
          )
        )
          continue;
        const title = fields
          .find((x) => x.type === "title")
          ?.title.map((x: Data) => x.plain_text)
          .join("");
        const date = fields.filter((x) => x.type === "date");
        add(
          "Notion",
          row,
          title,
          undefined,
          date.length === 1 ? date[0].date?.start : undefined,
        );
      }
      if (!result.has_more) return tasks;
      cursor = result.next_cursor;
    } else throw Error("Unknown provider");
  }
  throw Error("Too many records");
}
