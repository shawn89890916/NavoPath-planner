import { it, expect } from "vitest";
import {
  NAVO_BRAND_ICON_IDS,
  NAVO_UI_ICON_IDS,
  NAVO_CONNECTION_ICON_IDS,
  NAVO_WEATHER_ICON_IDS,
  NAVO_WORKSPACE_ICON_IDS,
} from "../icons/registry";
import { iconCatalogMeta } from "./iconCatalogMeta";
import { renderToStaticMarkup } from "react-dom/server";
it("covers every registered ID exactly once with searchable metadata and a real renderer", () => {
  const ids = [
    ...NAVO_BRAND_ICON_IDS,
    ...NAVO_UI_ICON_IDS,
    ...NAVO_WORKSPACE_ICON_IDS,
    ...NAVO_WEATHER_ICON_IDS,
    ...NAVO_CONNECTION_ICON_IDS,
  ];
  expect(iconCatalogMeta.map((x) => x.id).sort()).toEqual(ids.sort());
  expect(new Set(ids).size).toEqual(ids.length);
  for (const x of iconCatalogMeta) {
    expect(x.en && x.zh && x.component && x.jsx && x.keywords).toBeTruthy();
    expect(renderToStaticMarkup(x.render(24))).toContain(
      'data-navo-icon="' + x.id + '"',
    );
  }
});
