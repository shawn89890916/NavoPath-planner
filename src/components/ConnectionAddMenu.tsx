import { ActionDisclosure, Button } from "./UiPrimitives";
import { UiPlusIcon } from "./UiIcons";

export const CONNECTION_ADD_DESTINATIONS = [
  ["external-calendar", "外部日历", "External calendars"],
  ["calendar-feed", "共享日历", "Shared calendar"],
  ["connection-webhook", "Webhook", "Webhook"],
  ["mcp", "MCP", "MCP"],
] as const;

export function ConnectionAddMenu({ zh, bridge, onChoose }: {
  zh: boolean; bridge: boolean; onChoose: (target: string) => void;
}) {
  const label = zh ? "添加" : "Add";
  return <div className="df-connection-add-menu">
    <ActionDisclosure label={label} trigger={<><UiPlusIcon size={15} /><span>{label}</span></>}>
      {CONNECTION_ADD_DESTINATIONS.map(([target, cn, en]) =>
        <Button key={target} variant="text" onClick={() => onChoose(target)}>{zh ? cn : en}</Button>)}
      {bridge && <Button variant="text" onClick={() => onChoose("sync-bridge")}>{zh ? "云盘桥接" : "Cloud folder bridge"}</Button>}
    </ActionDisclosure>
  </div>;
}
