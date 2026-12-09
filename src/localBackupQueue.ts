export const MAX_AUTOMATIC_LOCAL_BACKUPS = 50;
const QUIET_MS = 10_000;
const MAX_WAIT_MS = 5 * 60_000;

/** Stage each edit, but touch backup storage only once per burst or maximum wait. */
export function createLocalBackupQueue<T>(write: (entries: Array<T & { exportedAt: string }>) => Promise<boolean>) {
  type Entry = T & { exportedAt: string };
  let pending: Entry[] = [];
  let quiet: ReturnType<typeof setTimeout> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let lastCapture = 0;
  let writing: Promise<void> | undefined;
  let generation = 0;

  const cancelTimers = () => {
    clearTimeout(quiet);
    clearTimeout(deadline);
    quiet = deadline = undefined;
  };

  const schedule = () => {
    clearTimeout(quiet);
    quiet = setTimeout(() => void flush(), QUIET_MS);
    deadline ??= setTimeout(() => void flush(), MAX_WAIT_MS);
  };

  function flush(): Promise<void> {
    cancelTimers();
    if (writing) return writing.then(() => pending.length ? flush() : undefined);
    if (!pending.length) return Promise.resolve();
    const batch = pending;
    const writingGeneration = generation;
    pending = [];
    writing = Promise.resolve(write(batch)).then((ok) => {
      if (!ok && generation === writingGeneration) {
        pending = [...batch, ...pending].slice(-MAX_AUTOMATIC_LOCAL_BACKUPS);
      }
    }, () => {
      if (generation === writingGeneration) pending = [...batch, ...pending].slice(-MAX_AUTOMATIC_LOCAL_BACKUPS);
    }).finally(() => {
      writing = undefined;
      if (pending.length && quiet === undefined) schedule();
    });
    return writing;
  }

  return {
    capture(value: T) {
      lastCapture = Math.max(Date.now(), lastCapture + 1);
      pending.push({ ...value, exportedAt: new Date(lastCapture).toISOString() });
      if (pending.length > MAX_AUTOMATIC_LOCAL_BACKUPS) pending.shift();
      schedule();
    },
    flush,
    clear() {
      generation += 1;
      pending = [];
      cancelTimers();
    },
  };
}
