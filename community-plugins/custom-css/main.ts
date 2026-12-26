import type { PluginContext } from "../../integrations/navopath-plugin-api";
import { CSS_PRESETS, SELECTOR_GROUPS } from "./presets";
import {
  analyzeCustomCss,
  clearInjectedStyles,
  MAX_SNIPPETS,
  mergeScopedSnippets,
  normalizeSnippets,
  syncInjectedStyles,
  type CssSnippet,
  type SnippetScope,
} from "./snippetEngine";

const CLOUD_KEY = "snippets-v1";
const DEVICE_KEY = "device-snippets-v1";
const SUSPENDED_KEY = "suspended-v1";
const TRIAL_SECONDS = 10;

interface TrialState {
  snippetId: string;
  onRevert: () => void;
  remaining: number;
  timer: ReturnType<typeof setInterval>;
  bar: HTMLElement;
}

const makeId = () => `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const n = doc.createElement(tag);
  if (className) n.className = className;
  if (text !== undefined) n.textContent = text;
  return n;
}

function mkBtn(doc: Document, cls: string, label: string, onClick: () => void, disabled = false): HTMLButtonElement {
  const b = el(doc, "button", cls, label);
  b.type = "button";
  b.disabled = disabled;
  b.onclick = onClick;
  return b;
}

export default {
  async onload(ctx: PluginContext) {
    const doc = document;
    const zh = ctx.language === "zh";
    const t = (cn: string, en: string) => (zh ? cn : en);
    let disposed = false;
    let snippets: CssSnippet[] = [];
    let suspended = ctx.localStorage.get<boolean>(SUSPENDED_KEY) === true;
    let selectedId = "";
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let trial: TrialState | null = null;
    const confirmed = new Map<string, string>();
    const lastSafe = new Map<string, CssSnippet>();
    const listeners = new Set<() => void>();
    const notify = () => { for (const fn of listeners) fn(); };

    const updateLauncher = () => {
      const n = snippets.filter((s) => s.enabled && s.css.trim()).length;
      const label = suspended
        ? t(`自定义 CSS · 已暂停（${n}）`, `Custom CSS · Paused (${n})`)
        : n > 0 ? t(`自定义 CSS · ${n} 项生效`, `Custom CSS · ${n} active`) : t("自定义 CSS", "Custom CSS");
      try { ctx.ui.setLauncherStatus({ label, active: n > 0 && !suspended }); } catch { /* unloading */ }
    };

    const apply = () => {
      if (disposed) return;
      syncInjectedStyles(doc, snippets, suspended);
      updateLauncher();
    };

    const saveCloud = () => ctx.storage.set(CLOUD_KEY, snippets.filter((s) => s.scope === "cloud"));
    const saveDevice = () => ctx.localStorage.set(DEVICE_KEY, snippets.filter((s) => s.scope === "device"));
    const saveScope = (scope: SnippetScope) => scope === "device" ? Promise.resolve(saveDevice()) : saveCloud();
    const saveSuspended = () => ctx.localStorage.set(SUSPENDED_KEY, suspended);

    const clearTrial = () => {
      if (!trial) return;
      clearInterval(trial.timer);
      trial.bar.remove();
      trial = null;
    };

    const revertTrial = () => {
      if (!trial) return;
      const { onRevert } = trial;
      clearTrial();
      onRevert();
      apply();
      notify();
      ctx.ui.toast(t("已自动回滚高危 CSS", "Reverted risky CSS"));
    };

    const startTrial = (snippetId: string, onRevert: () => void, onKeep: () => void) => {
      clearTrial();
      const bar = el(doc, "div");
      bar.setAttribute("role", "alertdialog");
      bar.setAttribute("data-navopath-custom-css-trial", "true");
      bar.style.cssText = "position:fixed!important;inset:auto 16px 16px auto!important;z-index:2147483647!important;display:flex!important;visibility:visible!important;opacity:1!important;pointer-events:auto!important;align-items:center!important;gap:10px!important;max-width:min(520px,calc(100vw - 32px))!important;padding:10px 14px!important;border-radius:10px!important;border:1px solid #d4ccc0!important;background:#262626!important;color:#ececec!important;font:500 13px/1.4 system-ui,sans-serif!important;box-shadow:0 14px 36px rgba(0,0,0,.35)!important";
      const msg = el(doc, "span");
      const setMsg = (s: number) => { msg.textContent = t(`高危 CSS，${s} 秒后自动回滚`, `Risky CSS. Reverting in ${s}s`); };
      setMsg(TRIAL_SECONDS);
      const btnStyle = "padding:4px 10px!important;border-radius:6px!important;cursor:pointer!important;";
      const keep = mkBtn(doc, "", t("保留生效", "Keep"), () => {
        onKeep();
        clearTrial();
        ctx.ui.toast(t("已保留该 CSS 规则", "Kept custom CSS"));
      });
      keep.style.cssText = btnStyle + "border:1px solid #888!important;background:#ececec!important;color:#171717!important";
      const rev = mkBtn(doc, "", t("立即回滚", "Revert"), revertTrial);
      rev.style.cssText = btnStyle + "border:1px solid #e08c85!important;background:transparent!important;color:#e08c85!important";
      bar.append(msg, keep, rev);
      doc.documentElement.appendChild(bar);
      const current: TrialState = {
        snippetId,
        onRevert,
        remaining: TRIAL_SECONDS,
        bar,
        timer: setInterval(() => {
          if (disposed || trial !== current) return;
          if (--current.remaining <= 0) revertTrial();
          else setMsg(current.remaining);
        }, 1000),
      };
      trial = current;
    };

    const needsTrial = (s: CssSnippet) =>
      s.enabled && confirmed.get(s.id) !== s.css && analyzeCustomCss(s.css).isLockoutRisk;

    const guardResume = () => {
      clearTrial();
      const risky = snippets.filter(needsTrial).map(s => ({ ...s }));
      if (!risky.length) return saveSuspended();
      // Keep the persisted pause until the user accepts the exact preview.
      startTrial("", () => { suspended = true; saveSuspended(); }, () => {
        for (const s of risky) {
          confirmed.set(s.id, s.css);
          lastSafe.set(s.id, s);
        }
        saveSuspended();
      });
    };

    const applyWithGuard = (next: CssSnippet, previous: CssSnippet) => {
      if (!snippets.includes(next)) return;
      if (suspended) return updateLauncher();
      if (trial && trial.snippetId !== next.id) {
        guardResume();
      } else if (needsTrial(next)) {
        const css = next.css;
        startTrial(next.id, () => {
          next.css = previous.css;
          next.enabled = previous.enabled;
          void saveScope(next.scope);
        }, () => {
          confirmed.set(next.id, css);
          lastSafe.set(next.id, { ...next, css });
        });
      } else {
        clearTrial();
        lastSafe.set(next.id, { ...next });
      }
      apply();
    };

    const disableAll = async () => {
      clearTrial();
      suspended = true;
      saveSuspended();
      let cloud = false, dev = false;
      for (const s of snippets) {
        if (!s.enabled) continue;
        s.enabled = false;
        s.updatedAt = new Date().toISOString();
        if (s.scope === "cloud") cloud = true; else dev = true;
      }
      if (dev) saveDevice();
      if (cloud) await saveCloud();
      apply();
      notify();
      ctx.ui.toast(t("已停用全部自定义 CSS", "All custom CSS disabled"));
    };

    const toggleSuspend = () => {
      suspended = !suspended;
      if (suspended) { clearTrial(); saveSuspended(); }
      else guardResume();
      apply();
      notify();
      ctx.ui.toast(suspended ? t("已暂停自定义 CSS", "Custom CSS paused") : t("已恢复自定义 CSS", "Custom CSS resumed"));
    };

    const createSnippet = (name: string, css: string, enabled = true, scope: SnippetScope = "cloud") => {
      if (snippets.length >= MAX_SNIPPETS) {
        ctx.ui.toast(t(`最多 ${MAX_SNIPPETS} 条片段`, `Max ${MAX_SNIPPETS} snippets`));
        return;
      }
      const next: CssSnippet = { id: makeId(), name: name.slice(0, 80), css, enabled, scope, updatedAt: new Date().toISOString() };
      snippets.push(next);
      selectedId = next.id;
      void saveScope(scope);
      applyWithGuard(next, { ...next, enabled: false });
      notify();
    };

    const clearAll = async () => {
      clearTrial();
      snippets = [];
      selectedId = "";
      confirmed.clear();
      lastSafe.clear();
      saveDevice();
      await saveCloud();
      apply();
      notify();
      ctx.ui.toast(t("已清空全部片段", "Cleared all snippets"));
    };

    const [cloudRaw, deviceRaw] = await Promise.all([
      ctx.storage.get<CssSnippet[]>(CLOUD_KEY).catch(() => null),
      Promise.resolve(ctx.localStorage.get<CssSnippet[]>(DEVICE_KEY)),
    ]);
    if (disposed) return;
    snippets = mergeScopedSnippets(normalizeSnippets(cloudRaw, "cloud"), normalizeSnippets(deviceRaw, "device"));
    for (const s of snippets) if (!analyzeCustomCss(s.css).isLockoutRisk) lastSafe.set(s.id, { ...s });
    selectedId = snippets[0]?.id ?? "";

    ctx.ui.registerPage(t("自定义 CSS", "Custom CSS"), (container) => {
      const root = el(doc, "div", "np-custom-css");
      const bar = el(doc, "div", "np-custom-css-bar");
      const suspendBtn = mkBtn(doc, "ui-button ui-button--secondary", "", toggleSuspend);
      const newBtn = mkBtn(doc, "ui-button ui-button--primary", t("新建", "New"), () => createSnippet(t("新片段", "New snippet"), ""));
      const fileInput = el(doc, "input");
      fileInput.type = "file";
      fileInput.accept = ".css,text/css";
      fileInput.hidden = true;
      fileInput.onchange = async () => {
        const file = fileInput.files?.[0];
        fileInput.value = "";
        if (file) createSnippet(file.name.replace(/\.css$/i, "") || t("导入片段", "Imported"), await file.text(), false);
      };
      const importBtn = mkBtn(doc, "ui-button ui-button--ghost", t("导入 .css", "Import"), () => fileInput.click());
      const exportBtn = mkBtn(doc, "ui-button ui-button--ghost", t("导出 .css", "Export"), () => {
        const active = snippets.find((s) => s.id === selectedId);
        if (!active) return;
        const url = URL.createObjectURL(new Blob([active.css], { type: "text/css;charset=utf-8" }));
        const a = el(doc, "a");
        a.href = url;
        a.download = `${active.name.replace(/[^a-zA-Z0-9_-]+/g, "-") || "snippet"}.css`;
        a.click();
        URL.revokeObjectURL(url);
      });
      const presetSel = el(doc, "select", "ui-input");
      presetSel.setAttribute("aria-label", t("添加预设", "Add preset"));
      presetSel.append(el(doc, "option", undefined, t("从预设添加…", "Presets…")));
      for (const p of CSS_PRESETS) {
        const o = el(doc, "option", undefined, zh ? p.zhName : p.enName);
        o.value = p.id;
        presetSel.append(o);
      }
      presetSel.onchange = () => {
        const p = CSS_PRESETS.find((x) => x.id === presetSel.value);
        presetSel.selectedIndex = 0;
        if (p) createSnippet(zh ? p.zhName : p.enName, p.css);
      };
      bar.append(suspendBtn, newBtn, importBtn, fileInput, exportBtn, presetSel);

      const grid = el(doc, "div", "np-custom-css-grid");
      const listEl = el(doc, "div", "np-custom-css-list");
      const editorWrap = el(doc, "div", "np-custom-css-editor");
      grid.append(listEl, editorWrap);

      const renderDiags = (node: HTMLElement, css: string) => {
        node.replaceChildren();
        const { diagnostics } = analyzeCustomCss(css);
        if (!diagnostics.length) return node.append(el(doc, "p", "np-custom-css-diag", t("语法检查通过", "No issues")));
        for (const d of diagnostics) {
          const p = el(doc, "p", "np-custom-css-diag", d.message);
          p.dataset.level = d.level;
          node.append(p);
        }
      };

      const render = () => {
        suspendBtn.textContent = suspended ? t("恢复全部", "Resume all") : t("暂停全部", "Pause all");
        const current = snippets.find((s) => s.id === selectedId) ?? snippets[0];
        selectedId = current?.id ?? "";
        exportBtn.disabled = !current;
        listEl.replaceChildren();
        if (!snippets.length) listEl.append(el(doc, "p", "np-custom-css-note", t("暂无片段，可新建或添加预设。", "No snippets yet.")));

        snippets.forEach((item, i) => {
          const card = el(doc, "div", "np-custom-css-item");
          card.dataset.selected = String(item.id === selectedId);
          const head = el(doc, "div", "np-custom-css-item-head");
          const cb = el(doc, "input");
          cb.type = "checkbox";
          cb.checked = item.enabled;
          cb.setAttribute("aria-label", item.name);
          cb.onchange = () => {
            const prev = { ...item };
            item.enabled = cb.checked;
            item.updatedAt = new Date().toISOString();
            void saveScope(item.scope);
            applyWithGuard(item, prev);
            notify();
          };
          const title = mkBtn(doc, "np-custom-css-item-title", item.name, () => { selectedId = item.id; render(); });
          const badge = el(doc, "span", "np-custom-css-badge", item.scope === "cloud" ? t("云", "Cloud") : t("本机", "Local"));
          head.append(cb, title, badge);
          const acts = el(doc, "div", "np-custom-css-row");
          const move = (d: -1 | 1) => {
            [snippets[i + d], snippets[i]] = [snippets[i], snippets[i + d]];
            void saveCloud(); saveDevice(); apply(); render();
          };
          acts.append(
            mkBtn(doc, "np-custom-css-chip", "↑", () => move(-1), i === 0),
            mkBtn(doc, "np-custom-css-chip", "↓", () => move(1), i === snippets.length - 1),
            mkBtn(doc, "np-custom-css-chip", t("复制", "Copy"), () => createSnippet(`${item.name} copy`, item.css, false, item.scope)),
            mkBtn(doc, "np-custom-css-chip", t("删", "Del"), () => {
              if (trial?.snippetId === item.id) clearTrial();
              lastSafe.delete(item.id);
              snippets = snippets.filter((s) => s.id !== item.id);
              void saveScope(item.scope);
              apply();
              notify();
            }),
          );
          card.append(head, acts);
          listEl.append(card);
        });

        editorWrap.replaceChildren();
        if (!current) return editorWrap.append(el(doc, "p", "np-custom-css-note", t("选择或创建一个片段。", "Select or create a snippet.")));

        const meta = el(doc, "div", "np-custom-css-row");
        const nameIn = el(doc, "input", "ui-input");
        nameIn.value = current.name;
        nameIn.maxLength = 80;
        nameIn.style.flex = "1 1 160px";
        nameIn.setAttribute("aria-label", t("片段名称", "Snippet name"));
        nameIn.onchange = () => {
          current.name = nameIn.value.trim().slice(0, 80) || t("未命名片段", "Untitled");
          current.updatedAt = new Date().toISOString();
          void saveScope(current.scope);
          render();
        };
        const scopeSel = el(doc, "select", "ui-input");
        scopeSel.setAttribute("aria-label", t("保存范围", "Scope"));
        const oC = el(doc, "option", undefined, t("云同步", "Cloud")); oC.value = "cloud";
        const oD = el(doc, "option", undefined, t("仅本机", "Device")); oD.value = "device";
        scopeSel.append(oC, oD);
        scopeSel.value = current.scope;
        scopeSel.onchange = async () => {
          const nextScope: SnippetScope = scopeSel.value === "device" ? "device" : "cloud";
          if (current.scope === nextScope) return;
          current.scope = nextScope;
          current.updatedAt = new Date().toISOString();
          saveDevice(); await saveCloud(); apply(); notify();
        };
        meta.append(nameIn, scopeSel);

        const ta = el(doc, "textarea", "np-custom-css-textarea");
        ta.value = current.css;
        ta.spellcheck = false;
        ta.placeholder = t("/* 在此输入 CSS */", "/* Custom CSS */");
        ta.setAttribute("aria-label", t("CSS 编辑器", "CSS editor"));
        const diagsEl = el(doc, "div", "np-custom-css-diags");
        renderDiags(diagsEl, current.css);
        ta.onkeydown = (e) => {
          if (e.key !== "Tab") return;
          e.preventDefault();
          const s = ta.selectionStart, end = ta.selectionEnd;
          ta.value = `${ta.value.slice(0, s)}  ${ta.value.slice(end)}`;
          ta.selectionStart = ta.selectionEnd = s + 2;
          ta.dispatchEvent(new Event("input"));
        };
        ta.oninput = () => {
          current.css = ta.value;
          current.updatedAt = new Date().toISOString();
          renderDiags(diagsEl, current.css);
          if (debounceTimer) clearTimeout(debounceTimer);
          const editedWhilePaused = suspended;
          debounceTimer = setTimeout(() => {
            debounceTimer = null;
            if (disposed) return;
            void saveScope(current.scope);
            // Resume already reviewed the latest editor value.
            if (editedWhilePaused && !suspended) return;
            applyWithGuard(current, lastSafe.get(current.id) ?? { ...current, enabled: false });
          }, 150);
        };

        const details = el(doc, "details", "np-custom-css-details");
        details.append(el(doc, "summary", undefined, t("选择器与令牌快捷插入", "Selectors & tokens")));
        for (const g of SELECTOR_GROUPS) {
          const gw = el(doc, "div", "np-custom-css-chips");
          gw.append(el(doc, "span", "np-custom-css-note", `${zh ? g.zhLabel : g.enLabel}:`));
          for (const tok of g.items) {
            gw.append(mkBtn(doc, "np-custom-css-chip", tok, () => {
              const s = ta.selectionStart ?? ta.value.length, e = ta.selectionEnd ?? ta.value.length;
              ta.value = `${ta.value.slice(0, s)}${tok}${ta.value.slice(e)}`;
              ta.selectionStart = ta.selectionEnd = s + tok.length;
              ta.focus();
              ta.dispatchEvent(new Event("input"));
            }));
          }
          details.append(gw);
        }
        const link = el(doc, "a", "np-custom-css-link", t("开发者文档 ↗", "Docs ↗"));
        link.href = "https://developer.navopath.com";
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        details.append(link);
        editorWrap.append(meta, ta, diagsEl, details);
      };

      listeners.add(render);
      render();
      root.append(bar, grid);
      container.append(root);
      return () => { listeners.delete(render); root.remove(); };
    });

    ctx.settings.registerPage(t("自定义 CSS", "Custom CSS"), (container) => {
      const wrap = el(doc, "div", "np-custom-css-settings");
      const summary = el(doc, "p");
      const row = el(doc, "div", "np-custom-css-row");
      const pauseBtn = mkBtn(doc, "ui-button ui-button--secondary", "", toggleSuspend);
      const disBtn = mkBtn(doc, "ui-button ui-button--secondary", t("停用全部", "Disable all"), () => { void disableAll(); });
      const clrBtn = mkBtn(doc, "ui-button ui-button--ghost", t("清空全部", "Clear all"), () => {
        if (window.confirm(t("删除全部 CSS 片段？", "Delete all snippets?"))) void clearAll();
      });
      const renderS = () => {
        const active = snippets.filter((s) => s.enabled).length;
        summary.textContent = suspended
          ? t(`已暂停全部 CSS（共 ${snippets.length} 条）。`, `All CSS paused (${snippets.length} total).`)
          : t(`${active}/${snippets.length} 条已启用。紧急快捷键：Ctrl+Alt+Shift+C / Cmd+Option+Shift+C。`, `${active}/${snippets.length} active. Escape: Ctrl+Alt+Shift+C / Cmd+Option+Shift+C.`);
        pauseBtn.textContent = suspended ? t("恢复 CSS", "Resume CSS") : t("暂停全部", "Pause all");
      };
      listeners.add(renderS);
      renderS();
      row.append(pauseBtn, disBtn, clrBtn);
      wrap.append(summary, row);
      container.append(wrap);
      return () => { listeners.delete(renderS); wrap.remove(); };
    });

    ctx.commands.register("disable-all", t("停用全部自定义 CSS", "Disable all custom CSS"), disableAll, "mod+alt+shift+c", { launcherMenu: true });
    ctx.commands.register("toggle-suspend", t("暂停/恢复自定义 CSS", "Pause/resume custom CSS"), toggleSuspend, undefined, { launcherMenu: true });
    apply();

    return () => {
      disposed = true;
      if (debounceTimer) clearTimeout(debounceTimer);
      clearTrial();
      clearInjectedStyles(doc);
      listeners.clear();
    };
  },
};
