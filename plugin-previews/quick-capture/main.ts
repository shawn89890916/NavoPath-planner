import type { PluginContextV2, PluginModuleV2, V2ProjectOption } from "../../integrations/navopath-plugin-api/v2";

const defaultProjectKey = "defaultProjectId";

function mountQuickCapture(ctx: PluginContextV2, container: HTMLElement, settings: boolean) {
  const doc = container.ownerDocument;
  const t = (zh: string, en: string) => ctx.language === "zh" ? zh : en;
  const root = settings ? doc.createElement("div") : doc.createElement("form");
  root.style.display = "grid";
  root.style.gap = "var(--space-3)";
  const projectLabel = doc.createElement("label");
  projectLabel.style.display = "grid";
  projectLabel.style.gap = "var(--space-2)";
  projectLabel.textContent = settings ? t("默认项目", "Default project") : t("项目", "Project");
  const select = doc.createElement("select");
  select.className = "ui-input";
  select.disabled = true;
  projectLabel.append(select);
  const status = doc.createElement("div");
  status.setAttribute("role", "status");
  const input = doc.createElement("input");
  const submit = doc.createElement("button");
  const controller = new AbortController();
  const current = () => !controller.signal.aborted && !ctx.signal.aborted;
  let projects: readonly V2ProjectOption[] = [];
  let selected = "";
  let ready = false;
  let busy = false;
  let revision = 0;
  let retry: { title: string; projectId: string; operationId: string } | undefined;

  function drawOptions() {
    const options = [["", t("不关联项目", "No project")], ...projects.map(({ id, title }) => [id, title])];
    select.replaceChildren(...options.map(([id, title]) => {
      const item = doc.createElement("option");
      item.value = id;
      item.textContent = title;
      return item;
    }));
    select.value = projects.some(project => project.id === selected) ? selected : "";
  }

  function setControls() {
    select.disabled = busy || !ready;
    submit.disabled = busy || !ready;
    root.setAttribute("aria-busy", String(busy));
  }

  async function refreshProjects() {
    const run = ++revision;
    try {
      const next = await ctx.projects.listActive();
      if (!current() || run !== revision) return;
      projects = next;
      drawOptions();
    } catch {
      if (current() && run === revision) status.textContent = t("暂时无法读取项目。", "Could not load projects.");
    }
  }

  async function initialize() {
    try {
      const value = await ctx.settings.read(defaultProjectKey);
      if (!current()) return;
      selected = typeof value === "string" ? value : "";
    } catch {
      if (current()) status.textContent = t("暂时无法读取默认项目。", "Could not load the default project.");
    }
    await refreshProjects();
    if (!current()) return;
    ready = true;
    setControls();
  }

  async function saveDefault() {
    if (!current() || busy || !ready) return;
    const value = select.value;
    busy = true;
    setControls();
    status.textContent = "";
    try {
      await ctx.settings.write(defaultProjectKey, value);
      selected = value;
    } catch {
      if (current()) status.textContent = t("默认项目保存失败。", "Could not save the default project.");
    } finally {
      if (current()) { drawOptions(); busy = false; setControls(); }
    }
  }

  async function capture(event: Event) {
    event.preventDefault();
    if (!current() || busy || !ready) return;
    const now = new Date();
    const todayLabel = `${now.getMonth() + 1}/${now.getDate()}`;
    const title = input.value.trim();
    if (!title || title.length > 500) {
      status.setAttribute("role", "alert");
      input.setAttribute("aria-invalid", "true");
      input.focus();
      status.textContent = t("请输入 1–500 个非空白字符的任务名称。", "Enter a task title (1–500 non-whitespace characters).");
      return;
    }
    const projectId = select.value;
    if (!retry || retry.title !== title || retry.projectId !== projectId) {
      retry = { title, projectId, operationId: crypto.randomUUID() };
    }
    busy = true;
    setControls();
    status.setAttribute("role", "status");
    status.textContent = "";
    try {
      const result = await ctx.tasks.execute({
        kind: "create", placement: "today-candidate", title,
        ...(projectId ? { projectId } : {}), operationId: retry.operationId,
      });
      if (!current()) return;
      if ("message" in result) {
        if (result.status === "conflict") retry = undefined;
        if (projectId && !(await ctx.projects.listActive()).some(project => project.id === projectId)) {
          await refreshProjects();
          if (current()) status.textContent = t("项目已归档或删除，请重新选择。", "This project was archived or removed. Choose another project.");
          return;
        }
        throw Error(result.message);
      }
      retry = undefined;
      if (input.value.trim() === title) input.value = "";
      status.textContent = t(`已加入今日任务（${todayLabel}）。`, `Added to today's tasks (${todayLabel}).`);
      input.focus();
    } catch {
      if (current()) status.textContent = t("保存失败，请重试。", "Could not save. Please try again.");
    } finally {
      if (current()) { busy = false; setControls(); }
    }
  }

  const options = { signal: controller.signal };
  const now = new Date();
  const todayLabel = `${now.getMonth() + 1}/${now.getDate()}`;
  const clearStatus = () => { if (status.textContent) { status.textContent = ""; status.setAttribute("role", "status"); input.removeAttribute("aria-invalid"); } };
  if (settings) {
    select.addEventListener("change", () => { void saveDefault(); }, options);
  } else {
    root.noValidate = true;
    const label = doc.createElement("label");
    label.style.display = "grid";
    label.style.gap = "var(--space-2)";
    label.textContent = t("任务名称", "Task title");
    input.className = "ui-input";
    input.setAttribute("aria-required", "true");
    input.maxLength = 500;
    input.autocomplete = "off";
    label.append(input);
    submit.type = "submit";
    submit.className = "ui-button ui-button--primary";
    submit.style.justifySelf = "start";
    submit.textContent = t(`加入今日任务（${todayLabel}）`, `Add to today's tasks (${todayLabel})`);
    root.append(label, projectLabel, submit);
    root.addEventListener("submit", event => { void capture(event); }, options);
    input.addEventListener("input", clearStatus, options);
    select.addEventListener("change", () => { selected = select.value; clearStatus(); }, options);
  }
  if (settings) root.append(projectLabel);
  root.append(status);
  container.append(root);
  setControls();
  const unsubscribe = ctx.projects.subscribe(() => { void refreshProjects(); });
  void initialize();
  if (!settings) input.focus();
  return async () => { controller.abort(); root.remove(); await unsubscribe(); };
}

const plugin: PluginModuleV2 = {
  onload(ctx) {
    const name = ctx.language === "zh" ? "快速收集" : "Quick Capture";
    ctx.ui.registerWorkspacePage({ id: "capture", name, mount: root => mountQuickCapture(ctx, root, false) });
    ctx.ui.registerSettingsPage({ id: "settings", name, mount: root => mountQuickCapture(ctx, root, true) });
  },
};
export default plugin;
