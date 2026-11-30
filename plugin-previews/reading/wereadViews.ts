import type { PluginContextV2 } from "../../integrations/navopath-plugin-api/v2";
import type { ReadingController } from "./main";
import type { ReadingBook } from "./model";
import { createWeReadClient, type WeReadClient, type WeReadItem, type WeReadPeriod } from "./wereadProtocol";
import { applyWeReadProgress, importWeRead, matchingBooks, recentLinkedItems, sourceKey, sourceMatches, sourceUsesProfile, syncWeReadShelf } from "./wereadSync";

type Tr = (zh: string, en: string) => string;

function createView(ctx: PluginContextV2, container: HTMLElement, tr: Tr) {
  const doc = container.ownerDocument, root = doc.createElement("section");
  container.append(root);
  const active = () => !ctx.signal.aborted && root.parentNode !== null;
  function element<K extends keyof HTMLElementTagNameMap>(tag: K, parent: HTMLElement, text?: string) {
    const node = doc.createElement(tag);
    if (text !== undefined) node.textContent = text;
    parent.append(node);
    return node;
  }
  const status = element("p", root);
  status.setAttribute("role", "status");
  const controls = element("div", root);
  const results = element("div", root);
  let pending = false;
  function setStatus(value: string) { if (active()) status.textContent = value; }
  function error(err: unknown) {
    const code = err instanceof Error ? err.message : "";
    const message = code === "auth" ? tr("微信读书密钥不可用。", "The WeRead API key was rejected.")
      : code === "not-connected" ? tr("请先在插件设置中连接微信读书。", "Connect WeRead in the plugin settings first.")
      : code === "account-changed" ? tr("微信读书连接已变化，请刷新后重试。", "The WeRead connection changed. Refresh and try again.")
      : code === "shelf-changed" ? tr("微信读书书架已变化，请重新预览。", "The WeRead shelf changed. Preview it again.")
      : code === "rate-limit" ? tr("请求过于频繁，请稍后再试。", "WeRead is rate-limiting requests. Try again shortly.")
      : tr("微信读书操作未完成，请重试。", "The WeRead operation could not finish. Try again.");
    setStatus(message);
  }
  function run(action: () => Promise<void>) {
    if (pending || !active()) return;
    pending = true;
    const rootFieldsets = [...root.querySelectorAll("fieldset")];
    for (const fields of rootFieldsets) fields.disabled = true;
    setStatus(tr("正在读取微信读书…", "Reading from WeRead…"));
    void action().catch(error).finally(() => {
      pending = false;
      for (const fields of rootFieldsets) fields.disabled = false;
    });
  }
  function button(parent: HTMLElement, label: string, action: () => Promise<void>) {
    const button = element("button", parent, label);
    button.type = "button";
    button.className = "ui-button ui-button--secondary";
    button.onclick = () => run(action);
    return button;
  }
  return { element, active, setStatus, controls, results, button, run, dispose: () => root.remove() };
}

export function mountWeReadSettings(ctx: PluginContextV2, controller: ReadingController, container: HTMLElement, wake?: () => void) {
  const tr = controller.tr;
  const view = createView(ctx, container, tr);
  const { element, active, controls, results, button, setStatus } = view;
  if (!ctx.connections.weread.available) {
    setStatus(tr("请在支持 Runtime 2.0 的桌面客户端连接微信读书。", "Connect WeRead from a desktop client with Runtime 2.0 support."));
    return view.dispose;
  }
  const client = createWeReadClient(ctx.connections.weread);
  const fields = element("fieldset", controls);
  const link = element("a", fields, tr("获取微信读书 API Key", "Get a WeRead API key"));
  link.href = "https://weread.qq.com/r/weread-skills";
  link.target = "_blank";
  link.rel = "noreferrer";
  const label = element("label", fields, tr("微信读书 API Key", "WeRead API key"));
  const input = element("input", label);
  input.type = "password";
  input.className = "ui-input";
  input.autocomplete = "off";
  input.maxLength = 516;
  let connected = false;
  function showConnection(value: boolean) {
    connected = value;
    refreshPreferences();
    setStatus(connected ? tr("已连接微信读书", "WeRead connected") : tr("尚未连接微信读书", "WeRead disconnected"));
  }
  button(fields, tr("连接或更换密钥", "Connect or replace key"), async () => {
    const credential = input.value.trim();
    input.value = "";
    const { counts, upgrade } = await client.connect(credential);
    showConnection(true);
    wake?.();
    if (!active()) return;
    setStatus(tr("已连接 · ", "Connected · ") + counts.books + tr(" 本书 · ", " books · ") +
      counts.audiobooks + tr(" 本有声书", " audiobooks") + (upgrade ? tr(" · 有协议更新可用", " · Protocol update available") : ""));
  });
  button(fields, tr("测试连接", "Test connection"), async () => {
    const result = await client.test();
    showConnection(true);
    if (result.upgrade) setStatus(tr("已连接 · 有协议更新可用", "Connected · Protocol update available"));
  });
  button(fields, tr("断开连接", "Disconnect"), async () => {
    await client.disconnect();
    wake?.();
    if (active()) results.replaceChildren();
    showConnection(false);
  });
  const preferences = element("div", fields);
  function toggle(labelText: string) {
    const label = element("label", preferences, labelText);
    const input = element("input", label);
    input.type = "checkbox";
    return input;
  }
  const autoImport = toggle(tr("自动导入公开新书", "Automatically import new public books"));
  const autoRecord = toggle(tr("自动记录阅读时长", "Automatically record reading time"));
  function refreshPreferences() {
    const settings = controller.library?.wereadPreferences;
    autoImport.checked = settings?.autoImport === true;
    autoRecord.checked = settings?.autoRecord !== false;
    autoImport.disabled = autoRecord.disabled = !connected || !controller.ready();
  }
  const off = controller.subscribe(refreshPreferences);
  refreshPreferences();
  function changeSetting(name: "autoImport" | "autoRecord", checked: boolean) {
    view.run(async () => {
      try {
        const before = controller.library;
        if (!before || !controller.ready()) throw new Error("library");
        const identity = await client.status();
        if (!identity.connectionId || !identity.accountId) throw new Error("not-connected");
        const profile = { connectionId: identity.connectionId, accountId: identity.accountId };
        const shelf = name === "autoImport" && checked ? await client.shelf() : undefined;
        if (shelf && !sourceUsesProfile(shelf, profile)) throw new Error("account-changed");
        if (!active()) return;
        await controller.mutate(value => {
          const previous = value.wereadPreferences;
          const same = previous && sourceUsesProfile(previous, profile);
          const settings = same ? previous : { autoImport: false };
          return {
            ...value,
            wereadPreferences: {
              ...settings,
              ...profile,
              ...(shelf ? { seenKeys: shelf.items.map(sourceKey).sort() } : {}),
              [name]: checked,
            },
          };
        }, before);
        wake?.();
        setStatus(tr("微信读书设置已保存。", "WeRead settings saved."));
      } finally { refreshPreferences(); }
    });
  }
  autoImport.onchange = () => changeSetting("autoImport", autoImport.checked);
  autoRecord.onchange = () => changeSetting("autoRecord", autoRecord.checked);
  const periodLabel = element("label", fields, tr("阅读统计时段", "Reading statistics period"));
  const period = element("select", periodLabel);
  period.className = "ui-input";
  const periods: [WeReadPeriod, string][] = [
    ["weekly", tr("本周", "This week")], ["lastWeek", tr("上周", "Last week")],
    ["monthly", tr("本月", "This month")], ["annually", tr("今年", "This year")],
    ["overall", tr("全部", "All time")],
  ];
  for (const [value, text] of periods) element("option", period, text).value = value;
  button(fields, tr("查看微信读书统计", "View WeRead statistics"), async () => {
    const stats = await client.statistics(period.value as WeReadPeriod);
    if (!active()) return;
    results.replaceChildren();
    element("p", results, tr("微信读书总计 ", "WeRead total ") + Math.round(stats.totalSeconds / 60) + tr(" 分钟", " min"));
    if (stats.readDays !== undefined) element("p", results, stats.readDays + tr(" 个阅读日", " reading days"));
    showConnection(true);
  });
  view.run(async () => showConnection((await client.status()).connected));
  return () => { off(); input.value = ""; view.dispose(); };
}

export async function refreshWeReadBook(c: ReadingController, client: WeReadClient, book: ReadingBook) {
  const before = c.library, source = book.weread;
  if (!before || !source || source.kind !== "book") return;
  const result = await client.progress(source.externalId);
  if (source.accountId ? source.accountId !== result.accountId : source.connectionId !== result.connectionId) throw new Error("account-changed");
  await c.mutate(value => applyWeReadProgress(value, result.connectionId, result.progress, result.now), before);
}

export function mountWeReadShelf(ctx: PluginContextV2, c: ReadingController, client: WeReadClient, container: HTMLElement) {
  const tr = c.tr, view = createView(ctx, container, tr);
  const { element, active, controls, results, button, setStatus } = view;
  const fields = element("fieldset", controls);
  const load = async () => {
    const shelf = await client.shelf();
    if (!active()) return;
    const before = c.library;
    if (!before || !c.ready()) throw new Error("library");
    results.replaceChildren();
    const choices = element("fieldset", results);
    const available = shelf.items.filter(item => !before.books.some(book => sourceMatches(book, shelf.connectionId, item)));
    setStatus(shelf.items.length + tr(" 项微信读书内容", " WeRead items") + (shelf.upgrade ? tr(" · 有协议更新可用", " · Protocol update available") : ""));
    if (!available.length) return;
    const search = element("input", element("label", choices, tr("搜索书名或作者", "Search title or author")));
    search.className = "ui-input";
    search.type = "search";
    const rows = element("div", choices);
    const more = element("button", choices, tr("显示更多", "Show more"));
    more.type = "button";
    more.className = "ui-button ui-button--secondary";
    const selection = new Map<string, { item: WeReadItem; localId?: string }>();
    const pageSize = 60;
    let limit = pageSize;
    function renderChoices() {
      rows.replaceChildren();
      const query = search.value.trim().toLocaleLowerCase();
      const matches = available.filter(item => (item.title + " " + item.author).toLocaleLowerCase().includes(query));
      if (!matches.length) element("p", rows, tr("没有匹配的书籍。", "No matching books."));
      for (const item of matches.slice(0, limit)) {
        const key = sourceKey(item);
        const row = element("div", rows), label = element("label", row);
        const check = element("input", label);
        check.type = "checkbox";
        check.checked = selection.has(key);
        label.append(" " + item.title + (item.author ? " · " + item.author : "") + (item.private ? tr(" · 私密", " · Private") : ""));
        const selectLabel = element("label", row, tr("导入目标", "Import target"));
        const select = element("select", selectLabel);
        select.className = "ui-input";
        element("option", select, tr("新建书籍", "Create book")).value = "";
        for (const book of matchingBooks(before!, item)) element("option", select, book.title + (book.author ? " · " + book.author : "")).value = book.id;
        select.value = selection.get(key)?.localId ?? "";
        const setSelection = () => {
          if (check.checked) selection.set(key, { item, localId: select.value || undefined });
          else selection.delete(key);
        };
        check.onchange = select.onchange = setSelection;
      }
      more.hidden = matches.length <= limit;
    }
    search.oninput = () => { limit = pageSize; renderChoices(); };
    more.onclick = () => { limit += pageSize; renderChoices(); };
    renderChoices();
    button(choices, tr("导入选中的书籍", "Import selected books"), async () => {
      const picked = [...selection.values()];
      if (!picked.length) { setStatus(tr("请先选择书籍。", "Select books to import.")); return; }
      const latest = await client.shelf();
      if (!active()) return;
      if (latest.connectionId !== shelf.connectionId || latest.accountId !== shelf.accountId) throw new Error("account-changed");
      const byKey = new Map(latest.items.map(item => [sourceKey(item), item]));
      const confirmed = picked.map(({ item, localId }) => {
        const fresh = byKey.get(sourceKey(item));
        if (!fresh || fresh.private !== item.private) throw new Error("shelf-changed");
        return { item: fresh, localId };
      });
      await c.mutate(value => importWeRead(value, latest.connectionId, confirmed, latest.now), before);
      if (!active()) return;
      results.replaceChildren();
      setStatus(picked.length + tr(" 本书已导入", " books imported"));
    });
  };
  button(fields, tr("预览微信读书导入", "Preview WeRead import"), load);
  button(fields, tr("同步微信读书进度", "Sync WeRead progress"), async () => {
    const before = c.library;
    if (!before || !c.ready()) throw new Error("library");
    const shelf = await client.shelf();
    const linked = recentLinkedItems(before, shelf.connectionId, shelf.items);
    const samples: Awaited<ReturnType<WeReadClient["progress"]>>[] = [];
    for (const item of linked) {
      if (!active()) return;
      const sample = await client.progress(item.id);
      if (sample.accountId !== shelf.accountId || sample.connectionId !== shelf.connectionId) throw new Error("account-changed");
      samples.push(sample);
    }
    const identity = await client.status();
    if (identity.accountId !== shelf.accountId || identity.connectionId !== shelf.connectionId) throw new Error("account-changed");
    await c.mutate(value => samples.reduce(
      (library, sample) => applyWeReadProgress(library, sample.connectionId, sample.progress, sample.now),
      syncWeReadShelf(value, shelf.connectionId, shelf.accountId, shelf.items, shelf.now),
    ), before);
    if (active()) results.replaceChildren();
    setStatus(samples.length + tr(" 本书的进度已同步", " books updated"));
  });
  return view.dispose;
}
