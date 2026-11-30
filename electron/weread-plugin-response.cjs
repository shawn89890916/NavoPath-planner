const methods = new Map([
  ["connect", "/shelf/sync"], ["test", "/shelf/sync"], ["shelf", "/shelf/sync"],
  ["progress", "/book/getprogress"], ["statistics", "/readdata/detail"],
]);

const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const maxShelfItems = 5000;
const shelfShape = data => Array.isArray(data.books) && Array.isArray(data.albums) &&
  data.books.length + data.albums.length <= maxShelfItems;

function allowFields(raw, fields, secret) {
  if (!object(raw)) return {};
  const result = {};
  for (const field of fields) {
    const value = raw[field];
    if (typeof value === "number" && Number.isFinite(value) || typeof value === "boolean" ||
        typeof value === "string" && value.length <= 2048 && !value.includes(secret)) result[field] = value;
  }
  return result;
}

const bookFields = ["bookId", "title", "author", "secret", "cover", "readerLink", "deepLink", "finishReading", "readUpdateTime"];
const albumFields = ["albumId", "name", "authorName", "cover", "readerLink", "deepLink"];
const progressFields = ["progress", "readingTime", "updateTime", "finishTime", "isStartReading"];

// Transfer only read fields used by the connector. Protocol interpretation stays in the plugin.
function projectPayload(data, kind, secret) {
  const payload = { upgrade_info: Boolean(data.upgrade_info) };
  if (data.errcode !== undefined) payload.errcode = Number.isFinite(data.errcode) ? data.errcode : -1;
  if (payload.errcode !== undefined && payload.errcode !== 0) return payload;

  if (kind === "connect" || kind === "test" || kind === "shelf") {
    if (!shelfShape(data)) return payload;
    payload.books = data.books.map(book => kind !== "shelf" ? {} : allowFields(book, bookFields, secret));
    payload.albums = data.albums.map(album => kind !== "shelf" ? {} : ({
      albumInfo: allowFields(album?.albumInfo, albumFields, secret),
      albumInfoExtra: allowFields(album?.albumInfoExtra, ["secret", "lectureReadUpdateTime"], secret),
    }));
    payload.hasArticles = object(data.mp) && Object.keys(data.mp).length > 0;
  } else if (kind === "progress") {
    Object.assign(payload, allowFields(data, ["bookId"], secret));
    if (object(data.book)) payload.book = allowFields(data.book, progressFields, secret);
  } else {
    Object.assign(payload, allowFields(data, ["baseTime", "totalReadTime", "readDays"], secret));
    if (object(data.readTimes)) payload.readTimes = Object.fromEntries(Object.entries(data.readTimes)
      .filter(([day, seconds]) => /^\d{1,15}$/.test(day) && Number.isSafeInteger(seconds))
      .slice(0, 1000));
  }
  return payload;
}

module.exports = { methods, projectPayload, shelfShape };
