import { createContext, useContext, useState } from "react";
import { UiCopyIcon, UiCheckIcon } from "../components/UiIcons";
export const LanguageContext = createContext<"zh" | "en">("zh");
export function useText() {
  const lang = useContext(LanguageContext);
  return (zh: string, en: string) => (lang === "zh" ? zh : en);
}
export function download(name: string, text: string) {
  const a = document.createElement("a");
  a.download = name;
  a.href = URL.createObjectURL(
    new Blob([text], {
      type: name.endsWith(".css") ? "text/css" : "application/json",
    }),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export function Copy({ value, label }: { value: string; label?: string }) {
  const t = useText(),
    [status, set] = useState("");
  return (
    <button
      type="button"
      className="dv-copy"
      title={value}
      aria-label={t("复制 ", "Copy ") + (label || value)}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          set(t("已复制", "Copied"));
        } catch {
          set(t("剪贴板不可用", "Clipboard unavailable"));
        }
        setTimeout(() => set(""), 1600);
      }}
    >
      <span>{status || label || value}</span>
      {status ? <UiCheckIcon /> : <UiCopyIcon size={15} />}
    </button>
  );
}
