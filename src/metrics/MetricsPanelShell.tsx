import { createContext, useContext, useState, type ComponentProps, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { RightUtilityPanel } from "../components/RightUtilityPanel";

type Slots = Record<"views" | "filters", HTMLDivElement | null>;
const HeaderSlots = createContext<Slots | null>(null);

export function MetricsPanelShell(props: ComponentProps<typeof RightUtilityPanel>) {
  const [views, setViews] = useState<HTMLDivElement | null>(null);
  const [filters, setFilters] = useState<HTMLDivElement | null>(null);
  return <HeaderSlots.Provider value={{views, filters}}>
    <RightUtilityPanel {...props} headerContent={<>
      <div className="df-metric-head-views" ref={setViews} />
      <div className="df-metric-head-filters" ref={setFilters} />
    </>}/>
  </HeaderSlots.Provider>;
}

/** Standalone/plugin renderers have no surrounding utility panel, so keep their controls inline. */
export function MetricsHeaderSlot({slot, children}: {slot:keyof Slots; children:ReactNode}) {
  const slots = useContext(HeaderSlots);
  return slots === null ? children : slots[slot] ? createPortal(children, slots[slot]) : null;
}
