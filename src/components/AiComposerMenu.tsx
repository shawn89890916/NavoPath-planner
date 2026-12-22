import { useMemo } from "react";
import { ContextMenu, type Menu } from "./ContextMenu";
import { buildModelMenuItems, buildSafetyMenuItems } from "../aiAdaptiveSuggestions";
import { reasoningModesForModel } from "../utils/aiModels";
import type { Language, Settings } from "../types";
import { effortLabel, type AiReasoningMode } from "../utils/aiModels";

function AiEffortControl({ zh, modes, effort, onEffort }: {
  zh: boolean;
  modes: AiReasoningMode[];
  effort: AiReasoningMode;
  onEffort: (mode: AiReasoningMode) => void;
}) {
  const effortText = effortLabel(effort, zh ? "zh" : "en");
  return (<label className="df-ai-effort">
    <span>{zh ? "思考强度" : "Reasoning effort"}<strong>{effortText}</strong></span>
    <input type="range" min={0} max={modes.length - 1} step={1} value={modes.indexOf(effort)}
      aria-label={zh ? "思考强度" : "Reasoning effort"} aria-valuetext={effortText}
      onKeyDown={event => { if (event.key !== "Escape" && event.key !== "Tab") event.stopPropagation(); }}
      onChange={event => onEffort(modes[Number(event.currentTarget.value)])} />
  </label>);
}

export default function AiComposerMenu({ composerMenu, safetyLevel, lang, onSafetyLevelChange, safeModels, effectiveModel, onModelChange, modelLabels, onEffort, effort, onClose }: {
  composerMenu: Omit<Menu, "items"> & {kind: "model" | "safety"};
  safetyLevel: Settings["aiSafetyLevel"];
  lang: Language;
  onSafetyLevelChange: (level: Settings["aiSafetyLevel"]) => void;
  safeModels: string[];
  effectiveModel: string;
  onModelChange: (model: string) => void;
  modelLabels?: Record<string, string>;
  onEffort?: (mode: AiReasoningMode) => void;
  effort: AiReasoningMode;
  onClose: () => void;
}) {
  const zh = lang === "zh";
  const modes = reasoningModesForModel(effectiveModel);
  const activeContextMenu = useMemo(() => ({
    x: composerMenu.x,
    y: composerMenu.y,
    trigger: composerMenu.trigger,
    items: composerMenu.kind === "safety"
      ? buildSafetyMenuItems(safetyLevel, lang, onSafetyLevelChange)
      : [
          ...(onEffort && modes.length > 1 ? [{
            type: "header" as const,
            accessory: <AiEffortControl zh={zh} modes={modes} effort={effort} onEffort={onEffort} />,
          }, { type: "separator" as const }] : []),
          ...buildModelMenuItems(safeModels, effectiveModel, lang, onModelChange, modelLabels),
        ],
  }), [composerMenu, safetyLevel, lang, onSafetyLevelChange, safeModels, effectiveModel, onModelChange, modelLabels, onEffort, effort]);
  return <ContextMenu menu={activeContextMenu} onClose={onClose} />;
}
