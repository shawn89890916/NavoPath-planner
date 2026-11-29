import { useEffect, useRef } from "react";
import { pollWeReadLibrary, startWeReadPoller } from "./wereadPolling";
import { readingWeRead } from "./wereadConnectionService";
import { weReadDesktopAvailable } from "./wereadConnection";
import { useReadingLibrary } from "./useReadingLibrary";

export type ReadingRuntimeSnapshot = ReturnType<typeof useReadingLibrary> & { account: string };

/** Keep the optional storage runtime out of the initial workspace chunk. */
export default function ReadingRuntime({ account, onChange, pollOwner = false }: {
  account: string;
  pollOwner?: boolean;
  onChange: (snapshot: ReadingRuntimeSnapshot | null) => void;
}) {
  const reading = useReadingLibrary(true, account);
  const latest = useRef(reading); latest.current = reading;
  const hasSources = !!reading.library && (reading.library.books.some(b => b.weread?.kind === "book") || !!reading.library.wereadPreferences?.autoImport);
  useEffect(() => {
    if (!pollOwner || !hasSources || !weReadDesktopAvailable()) return;
    let active = true, generation = 0;
    const poller = startWeReadPoller(async () => {
      const epoch = generation;
      if (latest.current.busy) return { status: "busy" };
      return pollWeReadLibrary({ account, request: (action, arg) => readingWeRead(action, arg, account),
        getLibrary: () => latest.current.library, mutate: update => latest.current.mutate(update),
        isCurrent: () => active && generation === epoch });
    });
    const changed = () => { generation++; poller.wake(); };
    window.addEventListener("navopath:weread-connection-changed", changed);
    return () => { active = false; generation++; poller.stop(); window.removeEventListener("navopath:weread-connection-changed", changed); };
  }, [account, pollOwner, hasSources]);
  useEffect(() => {
    onChange({ account, ...reading });
  }, [account, reading.library, reading.error, reading.busy, onChange]);
  useEffect(() => () => onChange(null), [onChange]);
  return null;
}
