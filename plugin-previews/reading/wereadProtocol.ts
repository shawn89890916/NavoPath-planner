import type { PluginContextV2, V2WeReadReply, V2WeReadRequest } from "../../integrations/navopath-plugin-api/v2";

export type WeReadItem = { id: string; kind: "book" | "audio"; title: string; author: string; accountId?: string; streamId?: string; cover?: string; readerLink?: string; private: boolean; finished: boolean; recent?: number };
export type WeReadProgress = { id: string; accountId?: string; streamId: string; percent: number; seconds?: number; recent?: number; finished: boolean; started: boolean };
export type WeReadPeriod = "weekly" | "lastWeek" | "monthly" | "annually" | "overall";
export type WeReadStatistics = { period: WeReadPeriod; base: number; totalSeconds: number; days: { day: number; seconds: number }[]; readDays?: number };

const VERSION = "1.0.6";
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown) => typeof value === "string" ? value.trim().slice(0, 240) : "";
const seconds = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
const idValue = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 160;

function readerUrl(value: unknown, cover = false) {
  if (typeof value !== "string" || value.length > 2048) return;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return;
    const host = url.hostname;
    const allowed = cover ? [".qq.com", ".qpic.cn", ".myqcloud.com"].some(suffix => host.endsWith(suffix))
      : host === "weread.qq.com" || host === "i.weread.qq.com";
    return allowed ? url.href : undefined;
  } catch { return; }
}

async function streamId(accountId: string, bookId: string) {
  const data = new TextEncoder().encode("navopath-weread-stream-v1:" + accountId + ":" + bookId);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return Array.from(digest.subarray(0, 20), byte => byte.toString(16).padStart(2, "0")).join("");
}

function requireReply(result: V2WeReadReply) {
  if (!result.ok) throw new Error(result.code);
  return result;
}
function payloadOf(reply: ReturnType<typeof requireReply>) {
  const data = reply.payload;
  if (!object(data)) throw new Error("response");
  if (data.errcode !== undefined && data.errcode !== 0) throw new Error("api");
  if (!reply.connected || !reply.connectionId || !reply.accountId || !reply.checkedAt) throw new Error("response");
  return { data, connectionId: reply.connectionId, accountId: reply.accountId, now: reply.checkedAt };
}
function shelfOf(data: Record<string, unknown>) {
  const { books, albums, hasArticles } = data;
  if (!Array.isArray(books) || !Array.isArray(albums) || books.length + albums.length > 5000) throw new Error("response");
  return { books, albums, counts: { books: books.length, audiobooks: albums.length, articles: hasArticles === true ? 1 : 0 } };
}

async function readShelfItems(data: Record<string, unknown>, accountId: string) {
  const { books, albums, counts } = shelfOf(data);
  const seen = new Set<string>();
  const items: Promise<WeReadItem>[] = [];
  function add(raw: unknown, kind: WeReadItem["kind"]) {
    if (!object(raw)) return;
    const source = kind === "book" ? raw : raw.albumInfo;
    const extra = kind === "book" ? raw : raw.albumInfoExtra;
    if (!object(source)) return;
    const id = kind === "book" ? source.bookId : source.albumId;
    const title = text(kind === "book" ? source.title : source.name);
    if (!idValue(id) || !title || seen.has(kind + ":" + id)) return;
    seen.add(kind + ":" + id);
    items.push((async () => ({
      id, kind, title, author: text(kind === "book" ? source.author : source.authorName), accountId,
      ...(kind === "book" ? { streamId: await streamId(accountId, id) } : {}),
      cover: readerUrl(source.cover, true), readerLink: readerUrl(source.readerLink) ?? readerUrl(source.deepLink),
      private: !object(extra) || extra.secret !== 0, finished: kind === "book" && source.finishReading === 1,
      recent: seconds(kind === "book" ? source.readUpdateTime : object(extra) ? extra.lectureReadUpdateTime : undefined),
    }))());
  }
  for (const book of books) add(book, "book");
  for (const album of albums) add(album, "audio");
  return { items: await Promise.all(items), counts };
}

export function createWeReadClient(connection: PluginContextV2["connections"]["weread"]) {
  const request = async (command: V2WeReadRequest) => requireReply(await connection.request(command));
  return {
    status: () => request({ kind: "status" }),
    async disconnect() { await request({ kind: "disconnect" }); },
    async connect(credential: string) {
      const { data } = payloadOf(await request({ kind: "connect", version: VERSION, credential }));
      return { counts: shelfOf(data).counts, upgrade: data.upgrade_info === true };
    },
    async test() {
      const { data } = payloadOf(await request({ kind: "test", version: VERSION }));
      return { counts: shelfOf(data).counts, upgrade: data.upgrade_info === true };
    },
    async shelf() {
      const { data, ...identity } = payloadOf(await request({ kind: "shelf", version: VERSION }));
      return { ...identity, ...(await readShelfItems(data, identity.accountId)), upgrade: data.upgrade_info === true };
    },
    async progress(bookId: string) {
      const { data, ...identity } = payloadOf(await request({ kind: "progress", version: VERSION, bookId }));
      const book = data.book;
      if (data.bookId !== bookId || !object(book)) throw new Error("response");
      const percent = seconds(book.progress);
      if (percent === undefined || percent > 100) throw new Error("response");
      const progress: WeReadProgress = {
        id: bookId, accountId: identity.accountId, streamId: await streamId(identity.accountId, bookId), percent,
        seconds: seconds(book.readingTime), recent: seconds(book.updateTime), finished: percent === 100 && !!seconds(book.finishTime),
        started: book.isStartReading === 1 || book.isStartReading === true || percent > 0,
      };
      return { ...identity, progress };
    },
    async statistics(period: WeReadPeriod) {
      const mode = period === "lastWeek" ? "weekly" : period;
      const baseTime = period === "lastWeek" ? Math.floor(Date.now() / 1000) - 7 * 86400 : 0;
      const { data } = payloadOf(await request({ kind: "statistics", version: VERSION, mode, baseTime }));
      const totalSeconds = seconds(data.totalReadTime), base = mode === "overall" ? 0 : seconds(data.baseTime);
      if (totalSeconds === undefined || base === undefined) throw new Error("response");
      const days = Object.entries(object(data.readTimes) ? data.readTimes : {}).flatMap(([key, raw]) => {
        const day = Number(key), duration = seconds(raw);
        return Number.isSafeInteger(day) && (mode === "overall" || day >= base) && duration !== undefined
          ? [{ day, seconds: duration }] : [];
      }).sort((a, b) => a.day - b.day).slice(0, mode === "weekly" ? 7 : mode === "monthly" ? 31 : mode === "annually" ? 12 : 100);
      return { period, base, totalSeconds, days, readDays: seconds(data.readDays) } satisfies WeReadStatistics;
    },
  };
}

export type WeReadClient = ReturnType<typeof createWeReadClient>;
