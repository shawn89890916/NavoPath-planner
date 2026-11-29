import { useEffect, useRef } from "react";
import { pollWeReadLibrary, refreshWeReadShelf, SHELF_REFRESH_INTERVAL, startWeReadPoller } from "./wereadPolling";
import { readingWeRead } from "./wereadConnectionService";
import { weReadDesktopAvailable } from "./wereadConnection";
import { decodeWeReadTracking, encodeWeReadTracking, type ReadingSession, type WeReadTrackingState } from "./wereadActivity";
import { useReadingLibrary } from "./useReadingLibrary";

export type ReadingRuntimeSnapshot = ReturnType<typeof useReadingLibrary> & { account: string };
export type ReadingActivityHandler = (session: ReadingSession) => Promise<void>;
const runtimeId = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : "run-" + Date.now();

/** Keep optional storage and polling out of the initial workspace chunk. */
export default function ReadingRuntime({ account, onChange, onActivity, pollOwner = false }: {
  account: string;
  pollOwner?: boolean;
  onChange: (snapshot: ReadingRuntimeSnapshot | null) => void;
  onActivity?: ReadingActivityHandler;
}) {
  const reading = useReadingLibrary(true, account);
  const latest = useRef(reading); latest.current = reading;
  const activity = useRef(onActivity); activity.current = onActivity;
  const hasLinkedBooks = !!reading.library?.books.some(b => b.weread?.kind === "book");
  const autoImport = reading.library?.wereadPreferences?.autoImport === true;
  const autoRecord = reading.library?.wereadPreferences?.autoRecord !== false;
  const shouldRun = hasLinkedBooks && autoRecord || autoImport;
  useEffect(() => {
    if (!pollOwner || !shouldRun || !weReadDesktopAvailable()) return;
    let active = true, generation = 0, lastShelfRefresh = 0;
    const key = "navopath.weread.activity.v1." + encodeURIComponent(account);
    let tracking: WeReadTrackingState;
    try { tracking = decodeWeReadTracking(window.localStorage.getItem(key), runtimeId); }
    catch { tracking = decodeWeReadTracking(null, runtimeId); }
    const current = () => active && generation >= 0;
    const poller = startWeReadPoller(async () => {
      const epoch = generation;
      if (!current() || !latest.current.library) return { status: "idle" } as const;
      if (latest.current.busy) return { status: "busy" } as const;
      const request = (action: Parameters<typeof readingWeRead>[0], arg?: string) => readingWeRead(action, arg, account);
      if (Date.now() - lastShelfRefresh >= SHELF_REFRESH_INTERVAL && (hasLinkedBooks || autoImport)) {
        const shelf = await refreshWeReadShelf({ account, request, getLibrary: () => latest.current.library,
          mutate: update => latest.current.mutate(update), isCurrent: () => current() && generation === epoch });
        if (shelf.status !== "ok") return shelf;
        lastShelfRefresh = Date.now();
      }
      if (!autoRecord || !activity.current) return { status: "idle" } as const;
      return pollWeReadLibrary({ account, request, getLibrary: () => latest.current.library,
        mutate: update => latest.current.mutate(update), isCurrent: () => current() && generation === epoch,
        tracking, persistTracking: next => {
          tracking = next;
          try { window.localStorage.setItem(key, encodeWeReadTracking(next)); } catch { /* local checkpoint is best-effort */ }
        }, onActivity: session => activity.current ? activity.current(session) : Promise.resolve() });
    });
    const changed = () => { generation++; lastShelfRefresh = 0; poller.wake(); };
    const focused = () => poller.wake();
    window.addEventListener("navopath:weread-connection-changed", changed);
    window.addEventListener("focus", focused);
    return () => { active = false; generation++; poller.stop(); window.removeEventListener("navopath:weread-connection-changed", changed); window.removeEventListener("focus", focused); };
  }, [account, pollOwner, shouldRun, hasLinkedBooks, autoImport, autoRecord]);
  useEffect(() => { onChange({ account, ...reading }); }, [account, reading.library, reading.error, reading.busy, onChange]);
  useEffect(() => () => onChange(null), [onChange]);
  return null;
}
