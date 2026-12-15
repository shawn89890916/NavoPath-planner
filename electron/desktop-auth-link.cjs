// Only an opaque, short-lived PKCE code may cross the OS protocol boundary.
const CALLBACK = "navopath://auth/confirm";
const OPAQUE_CODE = /^[A-Za-z0-9_-]{20,200}$/;

function readDesktopAuthLink(candidate) {
  if (typeof candidate !== "string" || candidate.length > 1024 || !candidate.startsWith(CALLBACK + "?")) return null;
  let url;
  try { url = new URL(candidate); } catch { return null; }
  if (url.protocol !== "navopath:" || url.host !== "auth" || url.pathname !== "/confirm"
    || url.username || url.password || url.hash || url.searchParams.size !== 1) return null;
  const code = url.searchParams.get("code");
  return code && OPAQUE_CODE.test(code) ? code : null;
}

function createDesktopAuthInbox(ttlMs = 5 * 60_000, clock = Date.now) {
  let queued = null;
  return {
    receive(args) {
      for (const candidate of args) {
        const code = readDesktopAuthLink(candidate);
        if (code) {
          queued = { code, expires: clock() + ttlMs };
          return true;
        }
      }
      return false;
    },
    hasPending() { return Boolean(queued && queued.expires > clock()); },
    take() {
      const current = queued;
      queued = null;
      return current && current.expires > clock() ? current.code : null;
    },
  };
}

module.exports = { readDesktopAuthLink, createDesktopAuthInbox };
