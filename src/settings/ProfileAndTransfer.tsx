import { isImportFileSizeAllowed, parseTasksCsv } from "../dataExport";
import type { Language } from "../types";

import type { UtilityPanelProps } from "../SettingsPanel";
type Feedback = (message: string) => void;
export function importTasksFromCsv({
  lang,
  data,
  onSaveData,
  onSaveOperation,
  setError,
  setNotice,
}: Pick<UtilityPanelProps, "lang" | "data" | "onSaveData" | "onSaveOperation"> & { setError: Feedback; setNotice: Feedback }) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".csv,text/csv";
  input.onchange = (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    if (!isImportFileSizeAllowed(file.size, "tasks")) {
      setError(lang === "zh" ? "CSV 文件超过 10 MB 限制。" : "CSV file exceeds the 10 MB limit.");
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => setError(lang === "zh" ? "无法读取文件。" : "Could not read the file.");
    reader.onload = async (event) => {
      try {
        const content = event.target?.result as string;
        const tasks = parseTasksCsv(content, data.projects);
        if (tasks.length === 0) {
          setError(lang === "zh" ? "数据导入失败，文件为空或格式不正确。" : "Import failed: file is empty or invalid.");
          return;
        }

        // Merge imported tasks with existing tasks
        const existingIds = new Set(data.tasks.map((t) => t.id));
        const newTasks = tasks.filter((t) => !existingIds.has(t.id));
        const next = {
          ...data,
          tasks: [...data.tasks, ...newTasks],
        };
        if (onSaveOperation) {
          await onSaveOperation(next, "create", { titles: newTasks.map((t) => t.title) });
        } else {
          await onSaveData(next);
        }
        setNotice(lang === "zh" ? `成功导入 ${newTasks.length} 个任务！` : `Successfully imported ${newTasks.length} tasks!`);
      } catch {
        setError(
          lang === "zh"
            ? "未能恢复此备份，请检查文件或本地存储后重试。"
            : "Could not restore this backup. Check the file or local storage and retry.",
        );
      }
    };
    reader.readAsText(file);
  };
  input.click();
}
export async function uploadAvatar(
  file: File | undefined,
  lang: Language,
  onSaveProfile: UtilityPanelProps["onSaveProfile"],
  setProfileNameError: Feedback,
) {
  if (!file) return;
  try {
    const { ACCEPTED_RASTER_MIME_TYPES, MAX_AVATAR_FILE_BYTES, assertSafeRasterDimensions } = await import("../imageSafety");
    if (!ACCEPTED_RASTER_MIME_TYPES.has(file.type) || file.size > MAX_AVATAR_FILE_BYTES) {
      setProfileNameError(lang === "zh" ? "请选择不超过 5 MB 的 PNG、JPEG 或 WebP 图片。" : "Choose a PNG, JPEG, or WebP image up to 5 MB.");
      return;
    }
    assertSafeRasterDimensions(await file.arrayBuffer());
    const image = await createImageBitmap(file);
    try {
      const size = 256;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const context = canvas.getContext("2d");
      if (!context) return;
      const scale = Math.max(size / image.width, size / image.height);
      const width = image.width * scale;
      const height = image.height * scale;
      context.drawImage(image, (size - width) / 2, (size - height) / 2, width, height);
      try {
        await onSaveProfile({ avatarDataUrl: canvas.toDataURL("image/jpeg", 0.82) });
        setProfileNameError("");
      } catch {
        setProfileNameError(lang === "zh" ? "头像保存失败，请重试。" : "Could not save your avatar. Please try again.");
      }
    } finally {
      image.close();
    }
  } catch {
    setProfileNameError(lang === "zh" ? "图片无效或像素尺寸过大。" : "The image is invalid or its pixel dimensions are too large.");
  }
}
