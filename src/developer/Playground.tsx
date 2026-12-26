import {
  useState,
  useContext,
  type CSSProperties,
  type MouseEvent,
} from "react";
import {
  Button,
  IconButton,
  CloseButton,
  UndoButton,
  Input,
  ActionDisclosure,
  Popover,
  Modal,
} from "../components/UiPrimitives";
import {
  TaskBlock,
  TaskBlockContent,
  TaskBlockRow,
  TaskCheckbox,
  type TaskBlockPriority,
} from "../components/TaskBlock";
import {
  SettingSection,
  SettingRow,
  SettingToggle,
  SettingSlider,
  SettingSelect,
  SettingColorInput,
  SettingTextInput,
  SettingSegments,
} from "../components/SettingsControls";
import { SegmentedControl } from "../components/SegmentedControl";
import { EmptyState } from "../components/EmptyState";
import { NotificationBadge } from "../components/NotificationBadge";
import { UiBellIcon, UiSettingsIcon, UiPlusIcon } from "../components/UiIcons";
import {
  createDefaultToolbarLayout,
  createUtilityItemId,
  insertToolbarItem,
  moveToolbarItem,
  toolbarItemLabel,
  TOOLBAR_DND_MIME,
} from "../toolbar/toolbarModel";
import { iconCatalogMeta } from "./iconCatalogMeta";
import { useText, LanguageContext } from "./shared";
import { appearanceVars, type Appearance } from "./AppearanceControlBar";
type Variant = "candidate" | "scheduled" | "allDay";
function Task({
  variant = "candidate",
  priority = "medium",
  color = "#588172",
  title,
}: {
  variant?: Variant;
  priority?: TaskBlockPriority;
  color?: string;
  title: string;
}) {
  const [checked, check] = useState(false),
    [selected, select] = useState(false),
    t = useText();
  return (
    <TaskBlock
      variant={variant}
      checked={checked}
      selected={selected}
      projectColor={color}
      priority={priority}
      className={
        variant === "candidate"
          ? "df-task-card"
          : variant === "scheduled"
            ? "df-time-block"
            : "df-all-day-task"
      }
      style={{
        position: "relative",
        inset: "auto",
        width: "100%",
        height: variant === "scheduled" ? "52px" : "auto",
      }}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target === e.currentTarget)
          select(!selected);
      }}
      onClick={() => select(!selected)}
    >
      <TaskBlockRow>
        <TaskCheckbox
          ariaLabel={t("完成任务", "Complete task")}
          checked={checked}
          priority={priority === "normal" ? null : priority}
          onClick={(e) => {
            e.stopPropagation();
            check(!checked);
          }}
        />
        <TaskBlockContent title={title} />
      </TaskBlockRow>
    </TaskBlock>
  );
}
const icons: Record<string, string> = {
  "workspace-switcher": "workspace.home",
  brand: "brand.navopath-mark",
  "activity-history": "ui.history",
  "task-pane-side": "ui.arrow-right-left",
  "save-status": "ui.check",
  "update-cta": "ui.download",
  search: "ui.search",
  notifications: "ui.bell",
  "desktop-widget": "ui.app-window",
  "add-plugins": "ui.puzzle",
  settings: "ui.settings",
};
const initial = () => createDefaultToolbarLayout([]);
const attrs = ["data-navo-icon", "data-navo-toolbar-item", "data-navo-region"];
function inspectTarget(e: MouseEvent) {
  const node = (e.target as Element).closest(
    attrs.map((a) => "[" + a + "]").join(","),
  );
  if (!node || !e.currentTarget.contains(node)) return;
  const key = attrs.find((a) => node.hasAttribute(a))!;
  return { node, selector: `[${key}="${node.getAttribute(key)}"]` };
}
export function MiniShell({ a }: { a: Appearance }) {
  const t = useText(),
    lang = useContext(LanguageContext),
    [side, swap] = useState("left"),
    [layout, set] = useState(initial),
    [index, pick] = useState(0),
    [inspect, toggle] = useState(false),
    [hint, show] = useState("");
  function move(from: number, to: number) {
    if (to < 0 || to >= layout.items.length || from < 0) return;
    set(moveToolbarItem(layout, from, to));
    pick(to);
  }
  function insert(kind: "divider" | "flex") {
    set(
      insertToolbarItem(
        layout,
        createUtilityItemId(kind, layout.items),
        index + 1,
      ),
    );
  }
  const clear = (el: Element) =>
    el.querySelector("[data-inspected]")?.removeAttribute("data-inspected");
  return (
    <section className="dv-sandbox">
      <div className="dv-heading">
        <h2>{t("迷你工作区", "Mini workspace")}</h2>
        <Button
          aria-pressed={inspect}
          onClick={() => {
            toggle(!inspect);
            show("");
          }}
        >
          {t("选择器检视", "Inspector")}
        </Button>
      </div>
      <div className="dv-line dv-tools">
        <SegmentedControl
          label={t("任务区", "Task pane")}
          value={side}
          onChange={swap}
          items={[
            { value: "left", label: t("任务区在左", "Tasks left") },
            { value: "right", label: t("任务区在右", "Tasks right") },
          ]}
        />
        <Button
          disabled={!index}
          aria-label="Move left"
          onClick={() => move(index, index - 1)}
        >
          ←
        </Button>
        <Button
          disabled={index === layout.items.length - 1}
          aria-label="Move right"
          onClick={() => move(index, index + 1)}
        >
          →
        </Button>
        <Button onClick={() => insert("flex")}>
          + {t("弹性空白", "Space")}
        </Button>
        <Button onClick={() => insert("divider")}>
          + {t("分隔线", "Divider")}
        </Button>
        <Button
          variant="text"
          onClick={() => {
            set(initial());
            pick(0);
          }}
        >
          {t("恢复默认", "Restore")}
        </Button>
      </div>
      <p className="dv-hint" aria-live="polite">
        {inspect
          ? hint ||
            t("悬停查看选择器，点击复制。", "Hover to inspect. Click to copy.")
          : t(
              "拖动工具栏图标，或选中后用箭头移动。",
              "Drag an item or select it and use the arrows.",
            )}
      </p>
      <div
        className="dv-shell-frame"
        onMouseMove={(e) => {
          if (!inspect) return;
          clear(e.currentTarget);
          const hit = inspectTarget(e);
          hit?.node.setAttribute("data-inspected", "");
          show(hit?.selector || "");
        }}
        onMouseLeave={(e) => {
          clear(e.currentTarget);
          show("");
        }}
        onClickCapture={(e) => {
          if (!inspect) return;
          e.preventDefault();
          e.stopPropagation();
          const hit = inspectTarget(e);
          if (hit)
            navigator.clipboard.writeText(hit.selector).then(
              () => show(t("已复制 ", "Copied ") + hit.selector),
              () => show(hit.selector),
            );
        }}
      >
        <div
          className={`df-app mode-execute theme-${a.mode} type-${a.font} dv-mini`}
          style={
            {
              ...appearanceVars(a),
              "--df-candidate-width": "clamp(168px, 40%, 470px)",
            } as CSSProperties
          }
          data-navo-region="workspace"
        >
          <header className="df-header dv-toolbar" data-navo-region="toolbar">
            <div className="dv-items">
              {layout.items.map((id, i) => {
                const icon = iconCatalogMeta.find(
                  (x) => x.id === icons[id.slice(8)],
                );
                const label = toolbarItemLabel(id, lang);
                return (
                  <button
                    className="dv-toolbar-item"
                    key={id}
                    data-navo-toolbar-item={id}
                    title={label}
                    aria-label={label}
                    aria-pressed={i === index}
                    draggable={!inspect}
                    onDragStart={(e) =>
                      e.dataTransfer.setData(TOOLBAR_DND_MIME, id)
                    }
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      move(
                        layout.items.findIndex(
                          (x) => x === e.dataTransfer.getData(TOOLBAR_DND_MIME),
                        ),
                        i,
                      );
                    }}
                    onClick={() => pick(i)}
                  >
                    {icon?.render(17) ??
                      (id.startsWith("divider") ? "│" : "↔")}
                  </button>
                );
              })}
            </div>
          </header>
          <div
            className="df-execute"
            style={{ height: 300 }}
            data-task-pane-side={side}
          >
            <div className="df-candidate-panel" data-navo-region="task-pane">
              <strong>{t("任务", "Tasks")}</strong>
              <div className="df-candidate-list">
                <Task title={t("整理图标", "Review icons")} />
                <Task
                  title={t("检查深色模式", "Check dark mode")}
                  priority="high"
                  color="#AC775A"
                />
              </div>
            </div>
            <div className="df-timeline-panel" data-navo-region="timeline-pane">
              <strong>{t("今天", "Today")}</strong>
              {["09:00", "10:00", "11:00"].map((time, i) => (
                <div className="dv-hour" key={time}>
                  <div className="df-slot hour major">
                    <small>{time}</small>
                  </div>
                  {i === 1 && (
                    <Task
                      title={t("设计评审", "Design review")}
                      variant="scheduled"
                    />
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
export function Primitives() {
  const t = useText(),
    [pending, wait] = useState(false),
    [disabled, disable] = useState(false),
    [modal, open] = useState(false),
    [pop, toggle] = useState(false),
    [count, change] = useState(2),
    [value, set] = useState("day");
  return (
    <section className="dv-lab">
      <div className="dv-heading">
        <h2>{t("基础控件", "Primitives")}</h2>
        <label>
          <input
            type="checkbox"
            checked={pending}
            onChange={() => wait(!pending)}
          />
          pending
        </label>
        <label>
          <input
            type="checkbox"
            checked={disabled}
            onChange={() => disable(!disabled)}
          />
          disabled
        </label>
      </div>
      <div className="dv-line">
        {(["primary", "secondary", "ghost", "danger", "text"] as const).map(
          (v) => (
            <Button
              key={v}
              variant={v}
              pending={pending}
              disabled={disabled}
              onClick={() => change(v === "danger" ? 0 : count + 1)}
            >
              {v}
            </Button>
          ),
        )}
        <span className="dv-bell">
          <IconButton
            label="Notifications"
            icon={<UiBellIcon />}
            onClick={() => change(0)}
          />
          <NotificationBadge count={count} />
        </span>
        <IconButton
          label="Settings"
          icon={<UiSettingsIcon />}
          onClick={() => open(true)}
        />
        <CloseButton label="Clear" onClick={() => change(0)} />
        <UndoButton onClick={() => change(Math.max(0, count - 1))}>
          {t("撤销", "Undo")}
        </UndoButton>
      </div>
      <div className="dv-line">
        <Input
          aria-label="Input"
          placeholder={t("输入任务标题", "Enter task title")}
        />
        <SegmentedControl
          label="View"
          value={value}
          onChange={set}
          items={[
            { value: "day", label: t("日", "Day") },
            { value: "week", label: t("周", "Week") },
          ]}
        />
        <ActionDisclosure label="Actions">
          <Button onClick={() => change(count + 1)}>
            <UiPlusIcon />
            {t("添加", "Add")}
          </Button>
        </ActionDisclosure>
        <div className="dv-anchor">
          <Button onClick={() => toggle(!pop)}>Popover</Button>
          {pop && (
            <Popover>
              <Button onClick={() => toggle(false)}>
                {t("关闭", "Dismiss")}
              </Button>
            </Popover>
          )}
        </div>
        <Button onClick={() => open(true)}>Modal</Button>
      </div>
      <EmptyState
        compact
        title={
          value === "day"
            ? t("今天没有安排", "No events today")
            : t("这周没有安排", "No events this week")
        }
        description={t(
          "在时间轴上添加第一个安排。",
          "Add an event on the timeline.",
        )}
      />
      <Modal
        open={modal}
        label="Modal"
        onClose={() => open(false)}
        onKeyDown={(e) => {
          if (e.key === "Escape") open(false);
        }}
      >
        <h2>{t("预览通知", "Notification preview")}</h2>
        <p>
          {t("未读消息", "Unread messages")} · {count}
        </p>
        <Button variant="primary" onClick={() => open(false)}>
          {t("完成", "Done")}
        </Button>
      </Modal>
    </section>
  );
}
export function Playground({ a }: { a: Appearance }) {
  const t = useText(),
    [variant, set] = useState<Variant>("candidate"),
    [priority, rank] = useState<TaskBlockPriority>("high"),
    [fill, toggle] = useState(false),
    [color, paint] = useState("#537E72"),
    [title, rename] = useState(t("准备设计稿", "Prepare mockups")),
    [width, resize] = useState(80);
  return (
    <>
      <h1>{t("控件演练场", "Component playground")}</h1>
      <Primitives />
      <section className="dv-lab">
        <h2>{t("任务块与设置控件", "Task blocks & settings")}</h2>
        <div className="dv-split">
          <SettingSection title="TaskBlock">
            <SettingRow
              title={t("类型", "Variant")}
              control={
                <SettingSegments<Variant>
                  ariaLabel="Variant"
                  value={variant}
                  onChange={set}
                  options={[
                    { value: "candidate", label: t("候选", "Candidate") },
                    { value: "scheduled", label: t("排程", "Scheduled") },
                    { value: "allDay", label: t("全天", "All day") },
                  ]}
                />
              }
            />
            <SettingRow
              title={t("优先级", "Priority")}
              control={
                <SettingSelect<TaskBlockPriority>
                  ariaLabel="Priority"
                  value={priority}
                  onChange={rank}
                  options={(["high", "medium", "low", "normal"] as const).map(
                    (value) => ({ value, label: value }),
                  )}
                />
              }
            />
            <SettingRow
              title={t("任务填色", "Fill")}
              control={
                <SettingToggle
                  ariaLabel="Fill"
                  checked={fill}
                  onChange={toggle}
                />
              }
            />
            <SettingRow
              title={t("项目色", "Project color")}
              control={
                <SettingColorInput
                  value={color}
                  onChange={paint}
                  ariaLabel="Project color"
                />
              }
            />
            <SettingRow
              title={t("标题", "Title")}
              control={
                <SettingTextInput
                  value={title}
                  onChange={rename}
                  ariaLabel="Title"
                />
              }
            />
            <SettingRow
              title={t("宽度", "Width")}
              control={
                <SettingSlider
                  value={width}
                  min={50}
                  max={100}
                  onChange={resize}
                  ariaLabel="Width"
                  displayValue={width + "%"}
                />
              }
            />
          </SettingSection>
          <div
            className={`dv-task-preview df-app mode-execute theme-${a.mode} type-${a.font}${fill ? " task-block-fill" : ""}`}
            data-task-block-fill={fill || undefined}
            style={appearanceVars(a)}
          >
            <div style={{ width: width + "%" }}>
              <Task
                variant={variant}
                priority={priority}
                title={title}
                color={color}
              />
            </div>
            <small>
              {t(
                "点击任务切换选中状态，勾选以完成。",
                "Select the block or check it off.",
              )}
            </small>
          </div>
        </div>
      </section>
      <MiniShell a={a} />
    </>
  );
}
