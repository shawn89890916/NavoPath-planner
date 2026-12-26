# Plugin Runtime 2.0 — Weather P1 SDK Capability Design

Status: Design specification ready for implementation (no Weather Runtime 2 package published yet).
Related Linear issue: `XIA-52`.
Baseline source: `community-plugins/weather/main.ts` (`weather` v1.0.4, `apiVersion: 1`).

## 1. Current blockers preventing direct V2 migration

Auditing `community-plugins/weather/main.ts` against the Runtime 2.0 static boundary (`scripts/plugin-v2-boundary.test.mjs`) identifies four gaps:

1. **Direct host import**: `import { weatherGlyphs } from "../../src/extensions/weatherGlyphs"` violates the V2 source boundary (no `src/**` imports).
2. **Unrestricted network calls**: Calls `fetch()` directly for both Open-Meteo geocoding (`https://geocoding-api.open-meteo.com/v1/{search,get}`) and forecast endpoints (`https://api.open-meteo.com/v1/forecast`, or a user-provided custom endpoint).
3. **Device-local API key mixed with plugin settings**: Reads/writes `ctx.localStorage.get("apiKey")` directly alongside synced city/unit/interval preferences (`ctx.settings`).
4. **Implicit launcher status and global listeners**: Calls `ctx.ui.setLauncherStatus({ label, weather })`, `ctx.on(window, "online", ...)`, and `ctx.interval(...)` without a declared V2 capability lease or guaranteed cleanup contract.

## 2. Proposed minimal V2 capabilities

Add additive, least-privilege capabilities to Runtime 2.0 rather than exposing raw `window`, `fetch`, or `localStorage`:

### 2.1 `network.http` (host-brokered allowlisted fetch)

```ts
interface HttpRequestOptions {
  method?: "GET";
  headers?: Readonly<Record<string, string>>;
  timeoutMs?: number; // capped by host at 15_000 ms
  signal?: AbortSignal;
}

interface HttpCapability {
  getJson(url: string | URL, options?: HttpRequestOptions): Promise<unknown>;
}
```

- **Default allowlist (declared in manifest)**:
  - `https://api.open-meteo.com/v1/forecast`
  - `https://geocoding-api.open-meteo.com/v1/search`
  - `https://geocoding-api.open-meteo.com/v1/get`
- **Custom endpoint consent**: If the user configures a custom Open-Meteo-compatible endpoint, the host validates `https:` (or loopback `localhost` / `127.0.0.1` only in local dev), blocks private-network SSRF ranges on remote hosts, and prompts for explicit one-time origin consent before sending requests.
- **Lease revocation**: Host combines the caller `AbortSignal` with `ctx.signal`, automatically aborting in-flight requests on plugin disable, update, or account switch.
- **Rate/cache policy**: `cache: "no-store"`, response size cap (e.g., 512 KB), no cookies or host auth headers forwarded.

### 2.2 `ui.launcherStatus` and shared weather glyph contract

- Extend `ctx.ui` with a narrow status publisher:
  ```ts
  type WeatherGlyph = "sun" | "cloud" | "fog" | "rain" | "snow" | "storm" | "unknown";
  setLauncherStatus(status: { label: string; weather?: WeatherGlyph } | null): Dispose;
  ```
- **Icon ownership**: Remove `../../src/extensions/weatherGlyphs` imports from the plugin. The host owns launcher glyphs by enum name (`WeatherGlyph`), and the plugin panel either renders package-owned inline SVG paths (matching `city-aliases.json` packaging) or requests a host glyph token.
- **Teardown guarantee**: The returned `Dispose` handle (and automatic cleanup on `ctx.signal` abort) clears the launcher status so disabling Weather leaves no stale temperature or icon in the top bar.

### 2.3 Storage & secret boundary

- **Synced preferences / forecast cache** (`storage` capability, versioned):
  - Key `preferences`: `{ city, cityShort, latitude, longitude, unit, intervalMinutes, customEndpoint }`
  - Key `forecast`: `{ latitude, longitude, unit, current, high, low, precipitation, weather_code, timestamp }`
  - Offline fallback continues to display the last valid forecast when coordinates and unit match, explicitly labeled as cached/offline.
- **Device-local secret** (`secrets.local` capability, optional):
  - Scoped to plugin owner on the current device only; never synced to `navopath_extension_values` or exposed to other plugins.
  - Injects `apikey` query param inside the host request handler only when the target matches the user-approved weather endpoint (never sent to geocoding URLs).

### 2.4 Lifecycle & connectivity events

- Replace `ctx.on(window, "online", ...)` with `ctx.events.onOnline(listener): Dispose` (automatically unsubscribed on revoke).
- Replace ad-hoc intervals with `ctx.schedule.every(ms, listener): Dispose` (host clamps minimum interval and cancels on deactivate).

## 3. Location consent & privacy rules

- Weather v2 keeps **explicit city search & selection** as the default path (no automatic IP or OS geolocation).
- Preserve GeoNames / Open-Meteo attribution links in settings and panel views.
- Reject non-finite or out-of-range coordinates (`|lat| > 90`, `|lon| > 180`).

## 4. V1 → V2 migration and rollback contract

- On first V2 activation, read existing V1 `settings` and `storage.get("forecast")` read-only and seed V2 keys without deleting V1 keys.
- Switching back to V1 (`weather@1.0.4`) continues to read the original city, unit, interval, and cached forecast intact.
- Disabling or uninstalling Weather retains user city preferences and clears only the active launcher status and scheduled polling.

## 5. Implementation & verification checklist

1. Implement `network.http` allowlist validator + SSRF guard + lease abort tests in `src/extensions/runtimeV2Host.ts`.
2. Add `ui.setLauncherStatus` enum contract and `secrets.local` device-only store to Runtime 2.0 SDK generator.
3. Port `community-plugins/weather` to `apiVersion: 2`, dropping `src/extensions/weatherGlyphs` import and passing `node --test scripts/plugin-v2-boundary.test.mjs`.
4. Add unit tests for denied origins, aborted requests on unload, offline cache rendering, launcher status cleanup, and V1→V2 rollback.
5. Do not publish a `weather` V2 catalog artifact until `XIA-52` completes live cross-device verification.
