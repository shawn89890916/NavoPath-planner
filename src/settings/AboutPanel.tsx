import { Suspense, lazy, useRef } from "react";
import { CloseButton } from "../components/UiPrimitives";
import { APP_VERSION } from "../extensions/packages";
import { t } from "../i18n";
import type { Language } from "../types";
import { useModalFocus } from "../useModalFocus";
import { formatVersionLabel } from "../versionLabel";
import { MobileSheetDismissHandle, ProductIcon } from "../WorkspacePresentation";
const DesktopUpdateControl = lazy(() => import("../components/DesktopUpdateSettings").then((module) => ({ default: module.DesktopUpdateControl })));
export function AboutPanel({ lang, onClose }: { lang: Language; onClose: () => void }) {
  const ref = useRef<HTMLElement>(null);
  useModalFocus(true, ref);
  return (
    <aside className="df-utility-panel" role="dialog" aria-label={t(lang, "settings.aboutNavo")} ref={ref} tabIndex={-1}>
      <MobileSheetDismissHandle onDismiss={onClose} lang={lang} />
      <div className="df-utility-head">
        <h2>{t(lang, "settings.aboutNavo")}</h2>
        <CloseButton label={t(lang, "settings.close")} onClick={onClose} />
      </div>
      <div className="df-utility-body">
        <ProductIcon compact />
        <strong>NavoPath {formatVersionLabel(APP_VERSION)}</strong>
        <small>{t(lang, "settings.lastUpdated")}</small>
        <Suspense fallback={null}>
          <DesktopUpdateControl lang={lang} />
        </Suspense>
        <a className="df-settings-row" href="/changelog">
          <strong>{lang === "zh" ? "查看更新日志" : "View changelog"}</strong>
          <span aria-hidden="true">↗</span>
        </a>
      </div>
    </aside>
  );
}
