import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { MOTION, scheduleMotionCommit } from "../motion";
import { useMotionPresence } from "../useMotionPresence";

type PanelContent = { key: string; children: ReactNode };

export function WorkspaceOverlay({ panel, avoidingDrag }: { panel: PanelContent | null; avoidingDrag: boolean }) {
  const { present, closing } = useMotionPresence(Boolean(panel), MOTION.panelClose, 32);
  const lastPanel = useRef<PanelContent | null>(null);
  const [panelKey, setPanelKey] = useState(panel?.key);
  const [outgoing, setOutgoing] = useState<PanelContent | null>(null);
  if (panelKey !== panel?.key) {
    setPanelKey(panel?.key);
    setOutgoing(panel && lastPanel.current?.key !== panel.key ? lastPanel.current : null);
  }

  useLayoutEffect(() => {
    if (panel) lastPanel.current = panel;
    else if (!present) lastPanel.current = null;
  }, [panel, present]);
  useEffect(() => {
    if (!outgoing) return;
    return scheduleMotionCommit(() => setOutgoing(null), MOTION.panelSwitch).cancel;
  }, [outgoing]);

  const visiblePanel = panel ?? lastPanel.current;
  if (!present || !visiblePanel) return null;

  return <div className="df-workspace-overlay" data-navo-region="workspace-overlay" data-state={closing ? "closing" : "open"} data-avoiding-drag={avoidingDrag || undefined}>
    <div className="df-workspace-overlay-card" inert={closing || avoidingDrag}>
      {outgoing && <div key={outgoing.key} className="df-workspace-overlay-content" data-outgoing inert>{outgoing.children}</div>}
      <div key={visiblePanel.key} className="df-workspace-overlay-content">
        {visiblePanel.children}
      </div>
    </div>
  </div>;
}
