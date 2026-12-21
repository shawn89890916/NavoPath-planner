import test from "node:test";
import assert from "node:assert/strict";
import { loadCachedProfile, resetProfileCacheForTests } from "./profileCache.ts";

const SUPABASE_URL = "https://qbfqiruwgyaxbzdyshdf.supabase.co";
const USER_ID = "5e0a5c61-342d-4c5e-a0fc-007e89635474";

function makeProfile(overrides: Partial<{ data: any; settings: any; revision: number; updated_at?: string }> = {}) {
  return {
    data: { tasks: [{ id: "t1", title: "Original" }] },
    settings: { theme: "light" },
    revision: 402,
    updated_at: "2026-12-21T13:26:26.082411+00:00",
    ...overrides,
  };
}

function makeMockDb(getProfile: () => ReturnType<typeof makeProfile>, delayFullMs = 0) {
  let metaCalls = 0;
  let fullCalls = 0;
  const db = async (path: string) => {
    const url = new URL(`https://mock.local/rest/v1/${path}`);
    const select = url.searchParams.get("select") || "";
    const row = getProfile();
    if (select === "revision,updated_at") {
      metaCalls++;
      return Response.json([{ revision: row.revision, ...(row.updated_at !== undefined ? { updated_at: row.updated_at } : {}) }]);
    }
    if (select.includes("data")) {
      fullCalls++;
      if (delayFullMs > 0) await new Promise((resolve) => setTimeout(resolve, delayFullMs));
      return Response.json([row]);
    }
    return new Response(null, { status: 404 });
  };
  return { db, counts: () => ({ metaCalls, fullCalls }) };
}

test("caches full profile across repeated reads at same revision and updated_at", async () => {
  resetProfileCacheForTests();
  const profile = makeProfile();
  const mock = makeMockDb(() => profile);

  const first = await loadCachedProfile(SUPABASE_URL, mock.db, USER_ID);
  const second = await loadCachedProfile(SUPABASE_URL, mock.db, USER_ID);

  assert.deepEqual(first, profile);
  assert.deepEqual(second, profile);
  assert.deepEqual(mock.counts(), { metaCalls: 2, fullCalls: 1 });
});

test("deduplicates concurrent cold fetches for the same revision", async () => {
  resetProfileCacheForTests();
  const profile = makeProfile();
  const mock = makeMockDb(() => profile, 25);

  const [a, b] = await Promise.all([
    loadCachedProfile(SUPABASE_URL, mock.db, USER_ID),
    loadCachedProfile(SUPABASE_URL, mock.db, USER_ID),
  ]);

  assert.deepEqual(a, profile);
  assert.deepEqual(b, profile);
  assert.deepEqual(mock.counts(), { metaCalls: 2, fullCalls: 1 });
});

test("isolates mutations on returned cached objects", async () => {
  resetProfileCacheForTests();
  const profile = makeProfile();
  const mock = makeMockDb(() => profile);

  const first = await loadCachedProfile(SUPABASE_URL, mock.db, USER_ID);
  first.data.tasks[0].title = "Mutated";
  first.settings.theme = "dark";

  const second = await loadCachedProfile(SUPABASE_URL, mock.db, USER_ID);
  assert.equal(second.data.tasks[0].title, "Original");
  assert.equal(second.settings.theme, "light");
  assert.deepEqual(mock.counts(), { metaCalls: 2, fullCalls: 1 });
});

test("refetches when revision or updated_at changes", async () => {
  resetProfileCacheForTests();
  let current = makeProfile({ revision: 10, updated_at: "2026-12-21T10:00:00Z" });
  const mock = makeMockDb(() => current);

  const v1 = await loadCachedProfile(SUPABASE_URL, mock.db, USER_ID);
  assert.equal(v1.revision, 10);

  current = makeProfile({ revision: 11, updated_at: "2026-12-21T10:00:00Z", data: { tasks: [{ id: "t2" }] } });
  const v2 = await loadCachedProfile(SUPABASE_URL, mock.db, USER_ID);
  assert.equal(v2.revision, 11);
  assert.equal(v2.data.tasks[0].id, "t2");

  current = makeProfile({ revision: 11, updated_at: "2026-12-21T10:05:00Z", data: { tasks: [{ id: "t3" }] } });
  const v3 = await loadCachedProfile(SUPABASE_URL, mock.db, USER_ID);
  assert.equal(v3.data.tasks[0].id, "t3");

  assert.deepEqual(mock.counts(), { metaCalls: 3, fullCalls: 3 });
});

test("reads from Cloudflare Edge Cache (caches.default) when L1 is cold", async () => {
  resetProfileCacheForTests();
  const originalCaches = (globalThis as { caches?: unknown }).caches;
  const edgeStore = new Map<string, Response>();
  (globalThis as { caches?: unknown }).caches = {
    default: {
      async match(key: string) {
        return edgeStore.get(key)?.clone();
      },
      async put(key: string, response: Response) {
        edgeStore.set(key, response.clone());
      },
    },
  };
  try {
    const profile = makeProfile();
    const mock = makeMockDb(() => profile);

    await loadCachedProfile(SUPABASE_URL, mock.db, USER_ID);
    resetProfileCacheForTests();

    const fromEdge = await loadCachedProfile(SUPABASE_URL, mock.db, USER_ID);
    assert.deepEqual(fromEdge, profile);
    assert.deepEqual(mock.counts(), { metaCalls: 2, fullCalls: 1 });
  } finally {
    if (originalCaches === undefined) {
      delete (globalThis as { caches?: unknown }).caches;
    } else {
      (globalThis as { caches?: unknown }).caches = originalCaches;
    }
  }
});

test("handles missing updated_at and propagates notFoundMessage on missing row or non-200", async () => {
  resetProfileCacheForTests();
  const noUpdatedAt = makeProfile({ updated_at: undefined });
  const mock = makeMockDb(() => noUpdatedAt);
  const loaded = await loadCachedProfile(SUPABASE_URL, mock.db, USER_ID);
  assert.equal(loaded.revision, 402);
  assert.equal(loaded.updated_at, undefined);

  const emptyDb = async () => Response.json([]);
  await assert.rejects(
    () => loadCachedProfile(SUPABASE_URL, emptyDb, USER_ID, { notFoundMessage: "Custom missing" }),
    /Custom missing/,
  );

  const errorDb = async () => new Response(null, { status: 503 });
  await assert.rejects(
    () => loadCachedProfile(SUPABASE_URL, errorDb, USER_ID, { notFoundMessage: "Workspace unavailable" }),
    /Workspace unavailable/,
  );
});

test("does not share cache entries across different supabaseUrl hosts", async () => {
  resetProfileCacheForTests();
  const profileA = makeProfile({ data: { tasks: [{ id: "from-a" }] } });
  const profileB = makeProfile({ data: { tasks: [{ id: "from-b" }] } });
  const mockA = makeMockDb(() => profileA);
  const mockB = makeMockDb(() => profileB);

  const loadedA = await loadCachedProfile("https://proj-a.supabase.co", mockA.db, USER_ID);
  const loadedB = await loadCachedProfile("https://proj-b.supabase.co", mockB.db, USER_ID);

  assert.equal(loadedA.data.tasks[0].id, "from-a");
  assert.equal(loadedB.data.tasks[0].id, "from-b");
  assert.deepEqual(mockA.counts(), { metaCalls: 1, fullCalls: 1 });
  assert.deepEqual(mockB.counts(), { metaCalls: 1, fullCalls: 1 });
});
