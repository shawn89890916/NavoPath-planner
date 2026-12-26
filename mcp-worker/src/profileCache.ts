import type { DbFetch } from "./syncHttp.ts";

export type CachedProfile<TData = Record<string, any>, TSettings = Record<string, any>> = {
  data: TData;
  settings: TSettings;
  revision: number;
  updated_at?: string;
};

export type ProfileMeta = {
  revision: number;
  updated_at: string;
};

export type LoadCachedProfileOptions = {
  notFoundMessage?: string;
  knownMeta?: ProfileMeta;
  waitUntil?: (promise: Promise<unknown>) => void;
};

type EdgeCacheLike = {
  match(request: Request | string): Promise<Response | undefined>;
  put(request: Request | string, response: Response): Promise<void>;
};

const MAX_L1_ENTRIES = 16;
const EDGE_CACHE_TTL_SECONDS = 86_400;

const l1Cache = new Map<string, string>();
const inFlightFetches = new Map<string, Promise<string>>();

export function resetProfileCacheForTests(): void {
  l1Cache.clear();
  inFlightFetches.clear();
}

function getCacheScope(supabaseUrl: string): string {
  try {
    return new URL(supabaseUrl).host || supabaseUrl;
  } catch {
    return supabaseUrl;
  }
}

function buildCacheKey(scope: string, userId: string, meta: ProfileMeta): string {
  return `${scope}:${userId}:${meta.revision}:${meta.updated_at}`;
}

function buildEdgeCacheUrl(scope: string, userId: string, meta: ProfileMeta): string {
  return `https://profile-cache.navopath.internal/v1/${encodeURIComponent(scope)}/${encodeURIComponent(userId)}/${meta.revision}/${encodeURIComponent(meta.updated_at || "none")}`;
}

function getDefaultEdgeCache(): EdgeCacheLike | null {
  try {
    const cacheStorage = (globalThis as { caches?: { default?: EdgeCacheLike } }).caches;
    return cacheStorage?.default ?? null;
  } catch {
    return null;
  }
}

function writeL1(scope: string, userId: string, key: string, serialized: string): void {
  const userPrefix = `${scope}:${userId}:`;
  for (const existingKey of Array.from(l1Cache.keys())) {
    if (existingKey.startsWith(userPrefix) && existingKey !== key) {
      l1Cache.delete(existingKey);
    }
  }
  l1Cache.delete(key);
  l1Cache.set(key, serialized);
  while (l1Cache.size > MAX_L1_ENTRIES) {
    const oldestKey = l1Cache.keys().next().value;
    if (oldestKey === undefined) break;
    l1Cache.delete(oldestKey);
  }
}

function readL1(key: string): string | null {
  const hit = l1Cache.get(key);
  if (hit === undefined) return null;
  l1Cache.delete(key);
  l1Cache.set(key, hit);
  return hit;
}

export async function loadProfileMeta(
  db: DbFetch,
  userId: string,
  notFoundMessage = "Workspace not found",
): Promise<ProfileMeta> {
  const response = await db(
    `dayflow_profiles?select=revision,updated_at&user_id=eq.${encodeURIComponent(userId)}&limit=1`,
  );
  if (!response.ok) throw new Error(notFoundMessage);
  const rows = (await response.json()) as Array<{ revision?: unknown; updated_at?: unknown }>;
  const row = rows?.[0];
  if (!row) throw new Error(notFoundMessage);
  const revision = Number(row.revision);
  if (!Number.isSafeInteger(revision)) throw new Error(notFoundMessage);
  return {
    revision,
    updated_at: typeof row.updated_at === "string" ? row.updated_at : "",
  };
}

export async function loadCachedProfile<
  TData = Record<string, any>,
  TSettings = Record<string, any>,
>(
  supabaseUrl: string,
  db: DbFetch,
  userId: string,
  options?: LoadCachedProfileOptions,
): Promise<CachedProfile<TData, TSettings>> {
  const notFoundMessage = options?.notFoundMessage ?? "Workspace not found";
  const meta = options?.knownMeta ?? (await loadProfileMeta(db, userId, notFoundMessage));
  const scope = getCacheScope(supabaseUrl);
  const cacheKey = buildCacheKey(scope, userId, meta);
  const edgeCacheUrl = buildEdgeCacheUrl(scope, userId, meta);

  const l1Hit = readL1(cacheKey);
  if (l1Hit !== null) {
    return JSON.parse(l1Hit) as CachedProfile<TData, TSettings>;
  }

  const edgeCache = getDefaultEdgeCache();
  if (edgeCache) {
    try {
      const cachedResponse = await edgeCache.match(edgeCacheUrl);
      if (cachedResponse) {
        const serialized = await cachedResponse.text();
        writeL1(scope, userId, cacheKey, serialized);
        return JSON.parse(serialized) as CachedProfile<TData, TSettings>;
      }
    } catch {
      // Ignore Edge Cache read failures and fall through to origin fetch.
    }
  }

  let fetchPromise = inFlightFetches.get(cacheKey);
  if (!fetchPromise) {
    fetchPromise = (async () => {
      const response = await db(
        `dayflow_profiles?select=data,settings,revision,updated_at&user_id=eq.${encodeURIComponent(userId)}&limit=1`,
      );
      if (!response.ok) throw new Error(notFoundMessage);
      const rows = (await response.json()) as Array<{
        data?: TData;
        settings?: TSettings;
        revision?: unknown;
        updated_at?: unknown;
      }>;
      const row = rows?.[0];
      if (!row) throw new Error(notFoundMessage);
      const fetchedRevision = Number(row.revision);
      if (!Number.isSafeInteger(fetchedRevision)) throw new Error(notFoundMessage);
      const normalized: CachedProfile<TData, TSettings> = {
        data: row.data as TData,
        settings: row.settings as TSettings,
        revision: fetchedRevision,
        ...(typeof row.updated_at === "string" && row.updated_at
          ? { updated_at: row.updated_at }
          : {}),
      };
      const finalMeta: ProfileMeta = {
        revision: fetchedRevision,
        updated_at: normalized.updated_at ?? "",
      };
      const finalKey = buildCacheKey(scope, userId, finalMeta);
      const finalEdgeUrl = buildEdgeCacheUrl(scope, userId, finalMeta);
      const serialized = JSON.stringify(normalized);
      writeL1(scope, userId, finalKey, serialized);

      if (edgeCache) {
        const putPromise = Promise.resolve()
          .then(() =>
            edgeCache.put(
              finalEdgeUrl,
              new Response(serialized, {
                headers: {
                  "content-type": "application/json; charset=utf-8",
                  "cache-control": `public, max-age=${EDGE_CACHE_TTL_SECONDS}`,
                },
              }),
            ),
          )
          .catch(() => {});
        if (options?.waitUntil) {
          options.waitUntil(putPromise);
        } else {
          await putPromise;
        }
      }
      return serialized;
    })().finally(() => {
      inFlightFetches.delete(cacheKey);
    });
    inFlightFetches.set(cacheKey, fetchPromise);
  }

  const serialized = await fetchPromise;
  return JSON.parse(serialized) as CachedProfile<TData, TSettings>;
}
