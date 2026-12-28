import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { Language, Project } from "../types";
import { t } from "../i18n";
import { projectColorInk } from "../utils/presentationColor";
import { UiChevronDownIcon } from "./UiIcons";
import { PROJECT_COLOR_PRESETS, ProjectChoice, ProjectCreateRow, ProjectColorPicker } from "../WorkspacePresentation";

export type QuickProjectProps = {
  projects: Project[];
  value: string;
  open: boolean;
  newTitle: string;
  newColor: string;
  onOpenChange: (open: boolean) => void;
  onChange: (projectId: string) => void;
  onTitleChange: (title: string) => void;
  onColorChange: (color: string) => void;
  onProjectColorChange: (projectId: string, color: string) => void;
  onCreate: () => void;
  lang: Language;
};

function QuickProjectOptions(props: QuickProjectProps) {
  const [newColorOpen, setNewColorOpen] = useState(false);
  return <div className="df-project-popover df-quick-project-popover up ui-divided-list">
        <button type="button" onClick={() => { props.onChange(""); props.onOpenChange(false); }}>{t(props.lang, "timeBlock.unassigned")}</button>
        {props.projects.filter((project) => !project.archivedAt).map((project) => <ProjectChoice key={project.id} project={project} selected={props.value === project.id} onChoose={() => { props.onChange(project.id); props.onOpenChange(false); }} onColorChange={(color) => props.onProjectColorChange(project.id, color)} />)}
        <ProjectCreateRow lang={props.lang} value={props.newTitle} onValueChange={props.onTitleChange} onCreate={props.onCreate}>
          <span className="df-create-color-wrap" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="df-project-color-dot-button" aria-label="新项目颜色" onClick={() => setNewColorOpen((v) => !v)}>
              <span className="df-project-color-dot" style={{ "--project-color": projectColorInk(props.newColor) } as CSSProperties} />
            </button>
            {newColorOpen && <ProjectColorPicker value={props.newColor} onChange={(c) => { props.onColorChange(c); }} compact />}
          </span>
        </ProjectCreateRow>
      </div>;
}

export default function QuickProjectPicker(props: QuickProjectProps) {
  const selected = props.projects.find((project) => String(project.id) === String(props.value));
  const selectedColor = selected?.color || PROJECT_COLOR_PRESETS[0];
  const pickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!props.open) return;
    const closeOnOutsidePress = (event: MouseEvent) => {
      if (!pickerRef.current?.contains(event.target as Node)) {
        props.onOpenChange(false);
      }
    };
    document.addEventListener("mousedown", closeOnOutsidePress);
    return () => document.removeEventListener("mousedown", closeOnOutsidePress);
  }, [props.open, props.onOpenChange]);

  return (
    <div ref={pickerRef} className="df-quick-project-picker" onMouseDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}>
      <button type="button" className="df-quick-project-trigger" title={selected?.title || t(props.lang, "timeBlock.unassigned")} aria-label={selected ? `# ${selected.title}` : t(props.lang, "timeBlock.unassigned")} aria-expanded={props.open} onClick={() => props.onOpenChange(!props.open)}>
        <span className="df-project-color-dot" style={{ "--project-color": projectColorInk(selectedColor) } as CSSProperties} />
        <span className="df-quick-project-label">{selected ? `# ${selected.title}` : "#"}</span><UiChevronDownIcon size={12} />
      </button>
      {props.open && <QuickProjectOptions {...props} />}
    </div>
  );
}
