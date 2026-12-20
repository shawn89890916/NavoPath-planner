import React, { createContext, lazy, Suspense, useContext, useEffect, useRef, useState } from "react";
import type { Task, Language, Project, PlannerData } from "../types";
import type { Menu, ContextMenuItem } from "./ContextMenu";
import { contextSelection, emptySelection, nativeMenu, selectTask, type Scope } from "../utils/taskSelection";
import { Button } from "./UiPrimitives";

const Popup = lazy(() => import("./ContextMenu").then((m) => ({ default: m.ContextMenu })));
type Trigger = React.MouseEvent<HTMLElement> | React.KeyboardEvent<HTMLElement>;
type Builders = typeof import("../utils/contextMenuBuilders");
type Build = (builders: Builders) => ContextMenuItem[];
type TaskMenu = (ids: Set<string>) => Build;

export async function copyMenuText(text: string, lang: Language, notify: (message: string) => void) {
  try {
    if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
    await navigator.clipboard.writeText(text);
  } catch {
    notify(lang === "zh" ? "复制失败" : "Copy failed");
    return;
  }
  notify(lang === "zh" ? "已复制" : "Copied");
}

export function useCompactMenu(compact: boolean) {
  const [noHover, setNoHover] = useState(() => !!window.matchMedia?.("(hover: none)").matches);
  useEffect(() => {
    const query = window.matchMedia?.("(hover: none)");
    if (!query) return;
    const sync = () => setNoHover(query.matches);
    sync();
    query.addEventListener?.("change", sync);
    return () => query.removeEventListener?.("change", sync);
  }, []);
  return compact || noHover;
}

export function useWorkspaceMenus(resetKey: string, blocked: boolean) {
  const [selection, set] = useState(emptySelection);
  const [loaded, setLoaded] = useState(false);
  const [menu, show] = useState<Menu | null>(null);
  const epoch = useRef(0);
  const close = () => {
    epoch.current++;
    show(null);
  };
  const clear = () => set(emptySelection);
  useEffect(() => {
    close();
    clear();
  }, [resetKey]);
  useEffect(() => {
    if (blocked) close();
  }, [blocked]);
  useEffect(() => {
    const outside = (e: Event) => {
      if (!(e.target instanceof Element) || e.target.closest(".ui-context-root")) return;
      epoch.current++;
      if (e instanceof MouseEvent && e.button === 0 && !e.target.closest("[data-select-scope],.ui-selection-note"))
        clear();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !menu) {
        epoch.current++;
        clear();
      }
    };
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("keydown", key);
    };
  }, [menu]);
  function open(event: Trigger, build: Build, keep = emptySelection) {
    if (blocked || nativeMenu(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
    set(keep);
    const trigger = event.currentTarget,
      r = trigger.getBoundingClientRect();
    const [x, y] =
      "clientX" in event && (event.clientX || event.clientY)
        ? [event.clientX, event.clientY]
        : [r.left + r.width / 2, r.top + r.height / 2];
    const token = ++epoch.current;
    void Promise.all([import("../utils/contextMenuBuilders"), import("./ContextMenu")]).then(([builders]) => {
      if (token === epoch.current && trigger.isConnected) {
        setLoaded(true);
        show({ x, y, trigger, items: build(builders) });
      }
    });
  }
  function bind(build: Build, keep = emptySelection, { focusable = true }: { focusable?: boolean } = {}) {
    const launch = (event: Trigger) => open(event, build, keep);
    return {
      tabIndex: focusable ? 0 : undefined,
      onContextMenu: launch,
      onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
        if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) launch(e);
      },
    };
  }
  function taskProps(scope: Scope, id: string, build: TaskMenu) {
    const keep = contextSelection(selection, scope, id);
    const modified = (e: React.MouseEvent) =>
      !!id &&
      (e.target as Element).closest("[data-select-scope]") === e.currentTarget &&
      e.button === 0 &&
      (e.ctrlKey || e.metaKey || e.shiftKey) &&
      !(e.target as Element).closest('input,textarea,select,[contenteditable="true"]');
    return {
      ...bind((b) => build(keep.selectedTaskIds)(b), keep),
      "data-select-scope": scope,
      "data-select-id": id || undefined,
      selected: !!id && keep.selectedTaskIds.has(id),
      onPointerDownCapture: (e: React.PointerEvent) => {
        if (modified(e)) e.stopPropagation();
      },
      onMouseDownCapture: (e: React.MouseEvent) => {
        if (modified(e)) e.preventDefault();
      },
      onClickCapture: (e: React.MouseEvent) => {
        if (!modified(e)) return;
        e.stopPropagation();
        e.preventDefault();
        const ordered = Array.from(
          document.querySelectorAll<HTMLElement>('[data-select-scope="' + scope + '"][data-select-id]'),
        )
          .filter((el) => el.getClientRects().length)
          .map((el) => el.dataset.selectId!);
        set(selectTask(selection, scope, id, ordered, e.shiftKey));
      },
    };
  }
  return { loaded, taskProps, bind, open, menu, close, selection, clear };
}
type Menus = ReturnType<typeof useWorkspaceMenus>;
export type CandidateActions = { schedule: () => void; duration: (minutes: number) => void; label: string; options: number[] };

export const WorkspaceMenus = createContext<{
  bind: Menus["bind"];
  selectable: Menus["taskProps"];
  editSubtasks: (prepare: (data: PlannerData) => ReturnType<Builders["prepareSubtasks"]>) => void;
  copyText: (text: string) => Promise<void>;
  project: (project: Project) => ReturnType<Menus["bind"]>;
  projectProgress?: (task: Task) => ReturnType<Menus["bind"]>;
  clear: () => void;
  portrait?: boolean;
  task: (task: Task, scope: Exclude<Scope, "subtasks">, candidate?: CandidateActions) => ReturnType<Menus["taskProps"]>;
  compact: boolean;
} | null>(null);
export const useMenuBindings = () => useContext(WorkspaceMenus);

export function MenuLayer({ menus, lang }: { menus: Menus; lang: Language }) {
  const n = menus.selection.selectedTaskIds.size;
  return (
    <>
      {n >= 2 && (
        <div role="status" className="ui-popover ui-selection-note">
          {lang === "zh" ? "已选 " + n + " 项 · 右键批量操作" : n + " selected · Right-click for actions"}
          <Button onClick={menus.clear}>{lang === "zh" ? "取消选择" : "Clear"} (Esc)</Button>
        </div>
      )}
      {menus.loaded && (
        <Suspense fallback={null}>
          <Popup menu={menus.menu} onClose={menus.close} />
        </Suspense>
      )}
    </>
  );
}
