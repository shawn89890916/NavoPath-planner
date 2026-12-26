import type { PluginContextV2, PluginModuleV2, V2Json, V2WeatherGlyph } from "../../integrations/navopath-plugin-api/v2";
import cityAliases from "./city-aliases.json";
import { weatherGlyphs } from "./glyphs";

type WeatherSettings = {
  city: string;
  cityShort: string;
  latitude: number | null;
  longitude: number | null;
  unit: "celsius" | "fahrenheit";
  intervalMinutes: number;
  endpoint: string;
};

type WeatherCache = {
  latitude: number;
  longitude: number;
  unit: string;
  current: number;
  high: number;
  low: number;
  precipitation: number;
  weather_code: number | null;
  timestamp: number;
};

type WeatherPlace = {
  city: string;
  cityShort: string;
  latitude: number;
  longitude: number;
  population: number;
  id?: number;
};

const DEFAULT_ENDPOINT = "https://api.open-meteo.com/v1/forecast";
const DEFAULT_SETTINGS: WeatherSettings = {
  city: "",
  cityShort: "",
  latitude: null,
  longitude: null,
  unit: "celsius",
  intervalMinutes: 30,
  endpoint: DEFAULT_ENDPOINT,
};

const WEATHER_CSS = `
.navopath-weather-settings { display: grid; gap: 12px; margin-top: 20px; padding-top: 16px; border-top: 1px solid var(--border-soft); color: var(--text-main); }
.navopath-weather-settings label { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.navopath-weather-settings input, .navopath-weather-settings select, .navopath-weather-settings button { font: inherit; color: inherit; background: var(--surface-main); border: 1px solid var(--border-soft); border-radius: 4px; padding: 8px; min-height: 34px; }
.navopath-weather-details { min-width: 0; color: var(--text-main); white-space: normal; font: 13px/1.5 var(--font-sans, sans-serif); }
.navopath-weather-settings h3, .navopath-weather-details h3 { margin: 0 0 12px; font-size: 14px; font-weight: 600; overflow-wrap: anywhere; }
.navopath-weather-current { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.navopath-weather-current strong { font-size: 24px; font-weight: 500; }
.navopath-weather-current svg { flex: 0 0 20px; width: 20px; height: 20px; }
.navopath-weather-details dl { display: grid; gap: 8px; margin: 0 0 12px; }
.navopath-weather-details dl div, .navopath-weather-actions { display: flex; justify-content: space-between; gap: 12px; align-items: center; }
.navopath-weather-details dd { margin: 0; }
.navopath-weather-details time { display: block; color: var(--text-muted); }
.navopath-weather-error { color: var(--danger-ink); overflow-wrap: anywhere; }
.navopath-weather-results { display: grid; gap: 8px; }
.navopath-weather-results button { text-align: start; overflow-wrap: anywhere; }
.navopath-weather-settings label > input:not([type="checkbox"]), .navopath-weather-settings label > select { width: min(220px, 55%); }
`;

export function weatherCondition(code: unknown, zh: boolean): { label: string; icon: V2WeatherGlyph } {
  const conditions: Record<number, [string, string, V2WeatherGlyph]> = {
    0: ["晴", "Clear sky", "sun"], 1: ["大部晴朗", "Mainly clear", "sun"], 2: ["局部多云", "Partly cloudy", "cloud"], 3: ["阴", "Overcast", "cloud"],
    45: ["雾", "Fog", "fog"], 48: ["雾凇", "Rime fog", "fog"],
    51: ["小毛毛雨", "Light drizzle", "rain"], 53: ["中毛毛雨", "Moderate drizzle", "rain"], 55: ["浓毛毛雨", "Dense drizzle", "rain"], 56: ["小冻毛毛雨", "Light freezing drizzle", "rain"], 57: ["浓冻毛毛雨", "Dense freezing drizzle", "rain"],
    61: ["小雨", "Light rain", "rain"], 63: ["中雨", "Moderate rain", "rain"], 65: ["大雨", "Heavy rain", "rain"], 66: ["小冻雨", "Light freezing rain", "rain"], 67: ["大冻雨", "Heavy freezing rain", "rain"],
    71: ["小雪", "Light snow", "snow"], 73: ["中雪", "Moderate snow", "snow"], 75: ["大雪", "Heavy snow", "snow"], 77: ["米雪", "Snow grains", "snow"],
    80: ["小阵雨", "Light showers", "rain"], 81: ["中阵雨", "Moderate showers", "rain"], 82: ["强阵雨", "Heavy showers", "rain"], 85: ["小阵雪", "Light snow showers", "snow"], 86: ["强阵雪", "Heavy snow showers", "snow"],
    95: ["雷暴", "Thunderstorm", "storm"], 96: ["雷暴伴小冰雹", "Thunderstorm with hail", "storm"], 97: ["强雷暴", "Heavy thunderstorm", "storm"], 99: ["雷暴伴强冰雹", "Thunderstorm with heavy hail", "storm"],
  };
  const value = typeof code === "number" ? conditions[code] : undefined;
  return { label: value?.[zh ? 0 : 1] ?? (zh ? "天气状况暂无数据" : "Conditions unavailable"), icon: value?.[2] ?? "unknown" };
}

export function weatherCityName(settings: { city?: string; cityShort?: string }) {
  return (settings.cityShort || settings.city?.split(/[,，]/)[0] || "").trim();
}

export function weatherSearchQueries(query: string) {
  const name = query.trim().replace(/，/g, ",");
  const [city, ...qualifier] = name.split(",").map(part => part.trim());
  const short = city.replace(/[市县縣区區]$/, "");
  const alternate = short !== city ? short : `${city}市`;
  return [...new Set([name, ...(/^[\p{Script=Han}]+$/u.test(city) ? [[alternate, ...qualifier].join(",")] : [])])];
}

function validCoordinates(latitude: unknown, longitude: unknown): latitude is number {
  return typeof latitude === "number" && Number.isFinite(latitude) && Math.abs(latitude) <= 90 &&
    typeof longitude === "number" && Number.isFinite(longitude) && Math.abs(longitude) <= 180;
}

function isCache(value: unknown): value is WeatherCache {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const c = value as Record<string, unknown>;
  return validCoordinates(c.latitude, c.longitude) && typeof c.unit === "string" &&
    [c.current, c.high, c.low, c.precipitation, c.timestamp].every(v => typeof v === "number" && Number.isFinite(v));
}

export async function searchWeatherCities(query: string, language: string, request: (url: URL) => Promise<V2Json>): Promise<WeatherPlace[]> {
  const aliasKey = query.trim().replace(/[市县縣区區]$/, "");
  const aliases = query.includes(",") || query.includes("，") ? [] : (cityAliases as Record<string, Array<{ id: number; name: string; country: string }>>)[aliasKey] || [];
  const aliasIds = new Set(aliases.map(alias => alias.id));
  const searches = weatherSearchQueries(query).map(name => {
    const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
    url.searchParams.set("name", name);
    url.searchParams.set("count", "30");
    url.searchParams.set("language", language);
    return request(url);
  });
  for (const alias of aliases) {
    const url = new URL("https://geocoding-api.open-meteo.com/v1/get");
    url.searchParams.set("id", String(alias.id));
    url.searchParams.set("language", language);
    searches.push(request(url).then(place => ({ results: [place] })));
  }
  const responses = await Promise.allSettled(searches);
  if (responses.every(response => response.status === "rejected")) throw (responses[0] as PromiseRejectedResult).reason;
  const places = new Map<string, WeatherPlace>();
  for (const response of responses) {
    const payload = response.status === "fulfilled" && response.value && typeof response.value === "object" && !Array.isArray(response.value)
      ? response.value as Record<string, unknown>
      : null;
    if (!payload || !Array.isArray(payload.results)) continue;
    for (const raw of payload.results) {
      const place = raw as Record<string, unknown>;
      if (!place || typeof place.name !== "string" || !place.name.trim() || !validCoordinates(place.latitude, place.longitude)) continue;
      const key = String(place.id ?? `${place.latitude},${place.longitude}`);
      const cityShort = place.name.trim();
      places.set(key, {
        city: [...new Set([cityShort, place.admin1, place.country].filter(Boolean))].join(", "),
        cityShort,
        latitude: place.latitude,
        longitude: place.longitude as number,
        population: Number(place.population) || 0,
        id: typeof place.id === "number" ? place.id : undefined,
      });
    }
  }
  const normalized = (name: string) => name.toLocaleLowerCase().replace(/[市县縣区區]$/, "").trim();
  const city = normalized(query.split(/[,，]/)[0]);
  return [...places.values()]
    .sort((a, b) => Number(aliasIds.has(b.id!)) - Number(aliasIds.has(a.id!)) || Number(normalized(b.cityShort) === city) - Number(normalized(a.cityShort) === city) || b.population - a.population)
    .slice(0, 12);
}

function weatherIcon(doc: Document, kind: V2WeatherGlyph) {
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const [name, value] of Object.entries({ viewBox: "0 0 24 24", width: "20", height: "20", fill: "none", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", focusable: "false" })) {
    svg.setAttribute(name, value);
  }
  const path = doc.createElementNS(svg.namespaceURI, "path");
  path.setAttribute("d", weatherGlyphs[kind] ?? weatherGlyphs.unknown);
  svg.append(path);
  return svg;
}

const plugin: PluginModuleV2 = {
  async onload(ctx: PluginContextV2) {
    const zh = ctx.language === "zh";
    const title = zh ? "天气" : "Weather";
    const nodes = new Set<{ panel: HTMLElement; dispose: () => void }>();
    let stopped = false;
    let busy = false;
    let error = "";
    let forecastVersion = 0;
    let pending: Promise<void> | null = null;
    let cache: WeatherCache | null = null;
    let cacheRevision: string | null = null;
    let apiKey = "";
    let settings: WeatherSettings = { ...DEFAULT_SETTINGS };

    const loadSettings = async () => {
      const [city, cityShort, latitude, longitude, unit, intervalMinutes, endpoint] = await Promise.all([
        ctx.settings.read("city"),
        ctx.settings.read("cityShort"),
        ctx.settings.read("latitude"),
        ctx.settings.read("longitude"),
        ctx.settings.read("unit"),
        ctx.settings.read("intervalMinutes"),
        ctx.settings.read("endpoint"),
      ]);
      if (stopped || ctx.signal.aborted) return;
      settings = {
        city: typeof city === "string" ? city : "",
        cityShort: typeof cityShort === "string" ? cityShort : "",
        latitude: typeof latitude === "number" && Number.isFinite(latitude) ? latitude : null,
        longitude: typeof longitude === "number" && Number.isFinite(longitude) ? longitude : null,
        unit: unit === "fahrenheit" ? "fahrenheit" : "celsius",
        intervalMinutes: typeof intervalMinutes === "number" && Number.isFinite(intervalMinutes) ? Math.max(5, Math.min(1440, intervalMinutes)) : 30,
        endpoint: typeof endpoint === "string" && endpoint.trim() ? endpoint.trim() : DEFAULT_ENDPOINT,
      };
    };

    const loadCache = async () => {
      const current = await ctx.storage.read("forecast");
      if (stopped || ctx.signal.aborted) return;
      if (current.status === "value") {
        cacheRevision = current.revision;
        if (isCache(current.value)) cache = current.value;
      } else if (current.status === "absent") {
        cacheRevision = current.revision;
        const legacy = await ctx.storage.readLegacy("forecast").catch(() => null);
        if (!stopped && !ctx.signal.aborted && isCache(legacy)) cache = legacy;
      } else if (current.status === "pending") {
        cacheRevision = current.revision;
        if (isCache(current.value)) cache = current.value;
      } else if (current.status === "conflict") {
        cacheRevision = current.current.revision;
        if (current.current.status === "value" && isCache(current.current.value)) cache = current.current.value;
      }
      const deviceKey = await ctx.storage.readDevice("apiKey").catch(() => null);
      if (!stopped && !ctx.signal.aborted && typeof deviceKey === "string") apiKey = deviceKey;
    };

    const sameForecast = () => Boolean(
      cache && cache.latitude === settings.latitude && cache.longitude === settings.longitude && cache.unit === settings.unit,
    );

    const render = () => {
      if (stopped || ctx.signal.aborted) return;
      const same = sameForecast();
      const condition = weatherCondition(same ? cache!.weather_code : undefined, zh);
      const temperature = same
        ? `${Math.round(cache!.current)}°${settings.unit === "fahrenheit" ? "F" : "C"}`
        : (zh ? "天气暂无数据" : "Weather unavailable");
      const label = [weatherCityName(settings) || title, temperature, condition.label].join(" · ");
      ctx.ui.setLauncherStatus({ label, weather: condition.icon });

      for (const { panel } of nodes) {
        const doc = panel.ownerDocument;
        const restoreRefreshFocus = panel.contains(doc.activeElement);
        panel.replaceChildren();
        const heading = doc.createElement("h3");
        heading.textContent = settings.city || title;
        panel.append(heading);
        const description = doc.createElement("p");
        description.className = !same && !error && !busy ? "df-empty-state" : "navopath-weather-current";
        description.dataset.compact = "true";
        if (same) {
          description.append(weatherIcon(doc, condition.icon));
          const tempEl = doc.createElement("strong");
          tempEl.textContent = `${Math.round(cache!.current)}°${settings.unit === "fahrenheit" ? "F" : "C"}`;
          description.append(tempEl);
        }
        const summary = doc.createElement("span");
        summary.textContent = same
          ? condition.label
          : busy ? (zh ? "正在获取天气…" : "Loading weather…")
          : settings.city ? (zh ? "天气暂不可用，可重试刷新。" : "Weather is unavailable. Try refreshing.")
          : (zh ? "还未选择城市。请在下方搜索城市。" : "Choose a city using the search below.");
        description.append(summary);
        panel.append(description);
        panel.setAttribute("aria-label", zh ? `${weatherCityName(settings)}天气` : `${weatherCityName(settings)} weather`);
        panel.setAttribute("aria-busy", String(busy));
        if (same) {
          const values = doc.createElement("dl");
          for (const [termText, readingText] of [
            [zh ? "最高 / 最低" : "High / low", `${Math.round(cache!.high)}° / ${Math.round(cache!.low)}°`],
            [zh ? "降水概率" : "Precipitation chance", `${cache!.precipitation}%`],
          ]) {
            const row = doc.createElement("div");
            const term = doc.createElement("dt");
            const reading = doc.createElement("dd");
            term.textContent = termText;
            reading.textContent = readingText;
            row.append(term, reading);
            values.append(row);
          }
          panel.append(values);
          const time = doc.createElement("time");
          time.dateTime = new Date(cache!.timestamp).toISOString();
          time.textContent = `${zh ? "更新于" : "Updated"} ${new Date(cache!.timestamp).toLocaleString(ctx.language)}`;
          panel.append(time);
        }
        if (error) {
          const warning = doc.createElement("p");
          warning.className = "navopath-weather-error";
          warning.setAttribute("role", "alert");
          warning.textContent = `${same ? (zh ? "离线缓存" : "Cached / offline") : (zh ? "获取失败" : "Request failed")}: ${error}`;
          panel.append(warning);
        }
        const refreshButton = doc.createElement("button");
        refreshButton.type = "button";
        refreshButton.className = "ui-button ui-button--secondary";
        refreshButton.textContent = busy ? (zh ? "正在更新…" : "Refreshing…") : (zh ? "刷新" : "Refresh");
        refreshButton.disabled = busy || !validCoordinates(settings.latitude, settings.longitude);
        refreshButton.onclick = () => { void refresh(true); };
        const attribution = doc.createElement("a");
        attribution.href = "https://open-meteo.com/";
        attribution.target = "_blank";
        attribution.rel = "noopener noreferrer";
        attribution.textContent = "Open-Meteo";
        const actions = doc.createElement("div");
        actions.className = "navopath-weather-actions";
        actions.append(refreshButton, attribution);
        panel.append(actions);
        if (restoreRefreshFocus) {
          if (refreshButton.disabled) { panel.tabIndex = -1; panel.focus({ preventScroll: true }); }
          else refreshButton.focus({ preventScroll: true });
        }
      }
    };

    const persistCache = async (next: WeatherCache) => {
      const result = await ctx.storage.write("forecast", {
        kind: "set",
        value: next,
        expectedRevision: cacheRevision,
        operationId: crypto.randomUUID(),
      });
      if (result.status === "committed") cacheRevision = result.revision;
      else if (result.status === "conflict" && result.current.status !== "unavailable") {
        cacheRevision = result.current.status === "conflict" ? result.current.current.revision : result.current.revision;
      }
    };

    function refresh(force = false): Promise<void> {
      if (stopped || ctx.signal.aborted) return Promise.resolve();
      if (force) { forecastVersion++; busy = false; }
      if (!validCoordinates(settings.latitude, settings.longitude)) { render(); return Promise.resolve(); }
      if (busy) return pending ?? Promise.resolve();
      const version = ++forecastVersion;
      busy = true;
      render();
      pending = (async () => {
        try {
          const url = new URL(settings.endpoint || DEFAULT_ENDPOINT);
          for (const [key, value] of Object.entries({
            latitude: settings.latitude,
            longitude: settings.longitude,
            current: "temperature_2m,weather_code",
            daily: "temperature_2m_max,temperature_2m_min,precipitation_probability_max",
            temperature_unit: settings.unit,
            timezone: "auto",
            forecast_days: 1,
          })) url.searchParams.set(key, String(value));
          if (apiKey) url.searchParams.set("apikey", apiKey);
          const raw = await ctx.network.fetchWeatherJson(url.href, { timeoutMs: 15_000 });
          if (stopped || ctx.signal.aborted || version !== forecastVersion) return;
          const result = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, any> : {};
          const current = result.current?.temperature_2m;
          const high = result.daily?.temperature_2m_max?.[0];
          const low = result.daily?.temperature_2m_min?.[0];
          const precipitation = result.daily?.precipitation_probability_max?.[0];
          if (![current, high, low, precipitation].every(value => typeof value === "number" && Number.isFinite(value))) {
            throw new Error(zh ? "天气响应缺少有效数据" : "Weather response is missing valid data");
          }
          const weather_code = typeof result.current?.weather_code === "number" && Number.isFinite(result.current.weather_code)
            ? result.current.weather_code
            : null;
          cache = {
            latitude: settings.latitude!,
            longitude: settings.longitude!,
            unit: settings.unit,
            current,
            high,
            low,
            precipitation,
            weather_code,
            timestamp: Date.now(),
          };
          await persistCache(cache);
          error = "";
        } catch (cause: unknown) {
          if (!stopped && !ctx.signal.aborted && version === forecastVersion) {
            error = cause instanceof Error ? cause.message : String(cause);
          }
        } finally {
          if (version === forecastVersion) {
            busy = false;
            if (!stopped && !ctx.signal.aborted) render();
          }
        }
      })();
      return pending;
    }

    await loadSettings();
    await loadCache();
    if (stopped || ctx.signal.aborted) return;

    ctx.ui.registerWorkspacePage({
      id: "weather",
      name: title,
      mount(container: HTMLElement) {
        const doc = container.ownerDocument;
        const style = doc.createElement("style");
        style.textContent = WEATHER_CSS;
        const panel = doc.createElement("section");
        panel.className = "navopath-weather-details";
        const form = doc.createElement("form");
        form.className = "navopath-weather-settings";
        const heading = doc.createElement("h3");
        heading.textContent = zh ? "天气设置" : "Weather settings";
        form.append(heading);
        const city = doc.createElement("input");
        city.placeholder = zh ? "搜索城市" : "Search city";
        city.value = settings.city;
        city.setAttribute("aria-label", city.placeholder);
        const search = doc.createElement("button");
        search.type = "button";
        search.textContent = zh ? "搜索" : "Search";
        const results = doc.createElement("div");
        results.className = "navopath-weather-results";
        results.setAttribute("aria-live", "polite");
        let selected: WeatherPlace | null = null;
        let searchVersion = 0;

        city.oninput = () => { selected = null; searchVersion++; results.replaceChildren(); };
        search.onclick = async () => {
          const query = city.value.trim();
          if (!query) return;
          const version = ++searchVersion;
          results.textContent = zh ? "正在搜索…" : "Searching…";
          try {
            const places = await searchWeatherCities(query, ctx.language, url => ctx.network.fetchWeatherJson(url.href, { timeoutMs: 15_000 }));
            if (version !== searchVersion || stopped || ctx.signal.aborted) return;
            results.replaceChildren();
            if (!places.length) results.textContent = zh ? "未找到城市，请尝试城市全名、当地名称或英文名称。" : "No cities found. Try the full, local or English city name.";
            for (const place of places) {
              const option = doc.createElement("button");
              option.type = "button";
              option.textContent = place.city;
              option.onclick = () => {
                selected = place;
                city.value = place.city;
                results.textContent = zh ? "已选择城市" : "City selected";
              };
              results.append(option);
            }
          } catch (cause: unknown) {
            if (version === searchVersion && !stopped && !ctx.signal.aborted) {
              results.textContent = cause instanceof Error ? cause.message : String(cause);
            }
          }
        };
        city.onkeydown = event => { if (event.key === "Enter") { event.preventDefault(); search.click(); } };
        form.append(city, search, results);
        const geocodingAttribution = doc.createElement("a");
        geocodingAttribution.href = "https://www.geonames.org/";
        geocodingAttribution.target = "_blank";
        geocodingAttribution.rel = "noopener noreferrer";
        geocodingAttribution.textContent = zh ? "城市数据：GeoNames · Open-Meteo" : "City data: GeoNames · Open-Meteo";
        form.append(geocodingAttribution);

        const field = (labelText: string, input: HTMLElement) => {
          const row = doc.createElement("label");
          const span = doc.createElement("span");
          span.textContent = labelText;
          row.append(span, input);
          form.append(row);
        };
        const unit = doc.createElement("select");
        for (const [value, text] of [["celsius", "°C"], ["fahrenheit", "°F"]]) {
          const option = doc.createElement("option");
          option.value = value;
          option.textContent = text;
          unit.append(option);
        }
        unit.value = settings.unit;
        field(zh ? "温度单位" : "Temperature unit", unit);
        const interval = doc.createElement("input");
        interval.type = "number";
        interval.min = "5";
        interval.max = "1440";
        interval.value = String(settings.intervalMinutes);
        field(zh ? "更新间隔（分钟）" : "Refresh interval (minutes)", interval);
        const endpoint = doc.createElement("input");
        endpoint.type = "url";
        endpoint.value = settings.endpoint;
        field(zh ? "自定义地址（Open-Meteo 格式）" : "Custom endpoint (Open-Meteo format)", endpoint);
        const keyInput = doc.createElement("input");
        keyInput.type = "password";
        keyInput.autocomplete = "off";
        keyInput.value = apiKey;
        field(zh ? "API 密钥（仅保存到此设备）" : "API key (stored on this device only)", keyInput);
        const status = doc.createElement("p");
        status.setAttribute("aria-live", "polite");
        const save = doc.createElement("button");
        save.type = "submit";
        save.textContent = zh ? "保存并更新" : "Save and refresh";
        form.append(save, status);
        form.onsubmit = async event => {
          event.preventDefault();
          if ((!selected && city.value !== settings.city) || (selected && city.value !== selected.city)) {
            status.textContent = zh ? "请先搜索并选择城市" : "Search and select a city first";
            return;
          }
          try {
            const nextEndpoint = endpoint.value.trim() || DEFAULT_ENDPOINT;
            new URL(nextEndpoint);
            apiKey = keyInput.value;
            await ctx.storage.writeDevice("apiKey", apiKey);
            const patch: Record<string, V2Json> = selected
              ? { city: selected.city, cityShort: selected.cityShort, latitude: selected.latitude, longitude: selected.longitude }
              : { cityShort: weatherCityName(settings) };
            const nextUnit = unit.value === "fahrenheit" ? "fahrenheit" : "celsius";
            const nextInterval = Math.max(5, Math.min(1440, Number(interval.value) || 30));
            settings = { ...settings, ...patch, unit: nextUnit, intervalMinutes: nextInterval, endpoint: nextEndpoint };
            patch.unit = nextUnit;
            patch.intervalMinutes = nextInterval;
            patch.endpoint = nextEndpoint;
            await ctx.settings.update(patch);
            await refresh(true);
            status.textContent = error || (zh ? "已更新" : "Updated");
          } catch (cause: unknown) {
            status.textContent = cause instanceof Error ? cause.message : String(cause);
          }
        };

        const entry = {
          panel,
          dispose: () => {
            searchVersion++;
            nodes.delete(entry);
            style.remove();
            panel.remove();
            form.remove();
          },
        };
        nodes.add(entry);
        container.append(style, panel, form);
        render();
        return entry.dispose;
      },
    });

    const intervalId = setInterval(() => {
      if (!cache || cache.unit !== settings.unit || cache.latitude !== settings.latitude || cache.longitude !== settings.longitude ||
          Date.now() - cache.timestamp >= Math.max(5, settings.intervalMinutes) * 60_000) {
        void refresh();
      }
    }, 60_000);
    const onOnline = () => { void refresh(); };
    if (typeof window !== "undefined") window.addEventListener("online", onOnline);
    ctx.register(() => {
      stopped = true;
      clearInterval(intervalId);
      if (typeof window !== "undefined") window.removeEventListener("online", onOnline);
      for (const entry of nodes) entry.dispose();
      nodes.clear();
    });

    await refresh();
  },
};

export default plugin;
