export type RetryableLoader<T> = {
  load: () => Promise<T>;
  current: () => T | null;
};

/**
 * Memoizes a dynamic module import while clearing rejected promises so
 * transient network or chunk-load failures can recover on a later retry.
 */
export function createRetryableLoader<T>(importer: () => Promise<T>): RetryableLoader<T> {
  let resolved: T | null = null;
  let pending: Promise<T> | null = null;

  return {
    current: () => resolved,
    load: () => {
      if (resolved !== null) return Promise.resolve(resolved);
      pending ??= importer().then(
        (mod) => {
          resolved = mod;
          return mod;
        },
        (error) => {
          pending = null;
          throw error;
        },
      );
      return pending;
    },
  };
}
