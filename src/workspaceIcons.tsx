import type { Language, WorkspaceInfo } from "./types";
import { useIconOverride } from "./icons/iconPackStore";
import { NavoSvgIcon } from "./icons/NavoSvgIcon";
import {
  UiBookOpenIcon,
  UiBriefcaseIcon,
  UiCalendarDaysIcon,
  UiFileTextIcon,
  UiFolderIcon,
  UiHomeIcon,
  UiLeafIcon,
  UiTargetIcon,
} from "./components/UiIcons";

export const WORKSPACE_ICON_KEYS = [
  "home",
  "folder",
  "book",
  "leaf",
  "briefcase",
  "target",
  "calendar",
  "file",
] as const;

export type WorkspaceIconKey = (typeof WORKSPACE_ICON_KEYS)[number];

const LEGACY_EMOJI_TO_ICON_KEY: Record<string, WorkspaceIconKey> = {
  "🏠": "home",
  "🏡": "home",
  "📁": "folder",
  "📂": "folder",
  "🗂️": "folder",
  "📚": "book",
  "📖": "book",
  "🌿": "leaf",
  "🌱": "leaf",
  "🍃": "leaf",
  "💼": "briefcase",
  "🏢": "briefcase",
  "🎯": "target",
  "📅": "calendar",
  "📆": "calendar",
  "📝": "file",
  "📄": "file",
};

export function normalizeWorkspaceIcon(raw?: string | null, isDefault = false): WorkspaceIconKey {
  const value = typeof raw === "string" ? raw.trim() : "";
  if ((WORKSPACE_ICON_KEYS as readonly string[]).includes(value)) {
    return value as WorkspaceIconKey;
  }
  if (value && value in LEGACY_EMOJI_TO_ICON_KEY) {
    return LEGACY_EMOJI_TO_ICON_KEY[value];
  }
  return isDefault ? "home" : "folder";
}

export function workspaceIconLabel(icon: WorkspaceIconKey, lang: Language): string {
  const labels: Record<WorkspaceIconKey, { zh: string; en: string }> = {
    home: { zh: "主页", en: "Home" },
    folder: { zh: "文件夹", en: "Folder" },
    book: { zh: "学习", en: "Study" },
    leaf: { zh: "生活", en: "Personal" },
    briefcase: { zh: "工作", en: "Work" },
    target: { zh: "目标", en: "Goals" },
    calendar: { zh: "日程", en: "Schedule" },
    file: { zh: "笔记", en: "Notes" },
  };
  return labels[icon][lang];
}

export function WorkspaceIcon({
  icon,
  isDefault = false,
  size = 15,
  className,
}: {
  icon?: string | null;
  isDefault?: boolean;
  size?: number;
  className?: string;
}) {
  const key = normalizeWorkspaceIcon(icon, isDefault);
  const iconId = `workspace.${key}`;
  const override = useIconOverride(iconId);
  if (override) {
    return <NavoSvgIcon iconId={iconId} primitives={override} size={size} className={className} />;
  }
  const Icon = {
    home: UiHomeIcon,
    folder: UiFolderIcon,
    book: UiBookOpenIcon,
    leaf: UiLeafIcon,
    briefcase: UiBriefcaseIcon,
    target: UiTargetIcon,
    calendar: UiCalendarDaysIcon,
    file: UiFileTextIcon,
  }[key];
  return <Icon size={size} className={className} data-navo-icon={iconId} />;
}

export function workspaceDisplayTitle(
  space: Pick<WorkspaceInfo, "id" | "title" | "isDefault"> | null | undefined,
  lang: Language,
): string {
  if (!space) return lang === "zh" ? "默认工作空间" : "Default workspace";
  const trimmed = (space.title || "").trim();
  if (trimmed) return trimmed;
  if (space.isDefault || !space.id) {
    return lang === "zh" ? "默认工作空间" : "Default workspace";
  }
  return lang === "zh" ? "未命名工作空间" : "Untitled workspace";
}
