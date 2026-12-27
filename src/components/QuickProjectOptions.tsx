import { useState, type CSSProperties } from "react";
import type { Language, Project } from "../types";
import { t } from "../i18n";
import { projectColorInk } from "../utils/presentationColor";
import { ProjectChoice, ProjectCreateRow, ProjectColorPicker } from "../WorkspacePresentation";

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

export default function QuickProjectOptions(props: QuickProjectProps) {
  const [newColorOpen, setNewColorOpen] = useState(false);
  return <div className="df-project-popover df-quick-project-popover up ui-divided-list">
        <button type="button" onClick={() => { props.onChange(""); props.onOpenChange(false); }}>{t(props.lang, "timeBlock.unassigned")}</button>
        {props.projects.map((project) => <ProjectChoice key={project.id} project={project} selected={props.value === project.id} onChoose={() => { props.onChange(project.id); props.onOpenChange(false); }} onColorChange={(color) => props.onProjectColorChange(project.id, color)} />)}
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
