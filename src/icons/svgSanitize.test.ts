import { describe, expect, it } from "vitest";
import connectionMarks from "../components/connectionMarks.json";
import {
  MAX_MONOCHROME_SVG_BYTES,
  parseSanitizedSvgPrimitives,
  validateMonochromeSvgIcon,
} from "./svgSanitize";
import {
  NAVO_BRAND_ICON_IDS,
  NAVO_CONNECTION_ICON_IDS,
  isProtectedBrandIconId,
  isValidNavoIconId,
} from "./registry";

describe("svgSanitize", () => {
  it("accepts and parses safe square monochrome SVGs with whitelisted attributes", () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" stroke="none">
      <path d="M4 12h16" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill-rule="evenodd" />
      <circle cx="12" cy="12" r="4" opacity=".5" />
      <rect x="2" y="3" width="20" height="18" rx="2" ry="2" />
      <line x1="1" y1="2" x2="23" y2="22" />
      <polyline points="2,4 6,8 10,4" />
      <polygon points="12,2 20,20 4,20" />
    </svg>`;
    expect(validateMonochromeSvgIcon(svg)).toBe(true);
    const primitives = parseSanitizedSvgPrimitives(svg);
    expect(primitives).toHaveLength(6);
    expect(primitives?.[0]).toEqual({
      tag: "path",
      attrs: { d: "M4 12h16", stroke: "currentColor", "stroke-width": "2", "fill-rule": "evenodd", fill: "currentColor" },
    });
    expect(primitives?.[0].attrs["stroke-linecap"]).toBeUndefined();
    expect(primitives?.[1].attrs.stroke).toBe("none");
    expect(primitives?.[1].attrs.fill).toBe("currentColor");
  });

  it("rejects oversized, malformed, non-24x24, or empty SVGs", () => {
    expect(validateMonochromeSvgIcon("")).toBe(false);
    expect(validateMonochromeSvgIcon(`<svg viewBox="0 0 24 24"></svg>`)).toBe(false);
    expect(validateMonochromeSvgIcon(`<svg viewBox="0 0 16 16"><path d="M0 0h16"/></svg>`)).toBe(false);
    expect(validateMonochromeSvgIcon(`<svg viewBox="1 0 24 24"><path d="M0 0h24"/></svg>`)).toBe(false);
    expect(validateMonochromeSvgIcon(`<svg viewBox="0 0 24 24"><svg viewBox="0 0 24 24"><path d="M0 0h24"/></svg></svg>`)).toBe(false);
    expect(validateMonochromeSvgIcon(`<svg viewBox="0 0 24 24"><g><path d="M0 0h24"/></g></svg>`)).toBe(false);
    expect(validateMonochromeSvgIcon(`<svg viewBox="0 0 24 24"><text>x</text></svg>`)).toBe(false);
    expect(validateMonochromeSvgIcon(`<!DOCTYPE svg><svg viewBox="0 0 24 24"><path d="M0 0h24"/></svg>`)).toBe(false);
    const huge = `<svg viewBox="0 0 24 24"><path d="${"M0 0".repeat(MAX_MONOCHROME_SVG_BYTES)}"/></svg>`;
    expect(validateMonochromeSvgIcon(huge)).toBe(false);
  });

  it("rejects active content, external references, inline styles, and non-monochrome colors", () => {
    const badSvgs = [
      `<svg viewBox="0 0 24 24"><script>alert(1)</script><path d="M0 0h24"/></svg>`,
      `<svg viewBox="0 0 24 24"><foreignObject><div/></foreignObject><path d="M0 0h24"/></svg>`,
      `<svg viewBox="0 0 24 24"><image href="x.png"/></svg>`,
      `<svg viewBox="0 0 24 24"><iframe src="x"/></svg>`,
      `<svg viewBox="0 0 24 24"><style>path{fill:red}</style><path d="M0 0h24"/></svg>`,
      `<svg viewBox="0 0 24 24"><path d="M0 0h24" onload="alert(1)"/></svg>`,
      `<svg viewBox="0 0 24 24"><path d="M0 0h24" href="https://example.com"/></svg>`,
      `<svg viewBox="0 0 24 24"><path d="M0 0h24" xlink:href="#a"/></svg>`,
      `<svg viewBox="0 0 24 24"><path d="M0 0h24" fill="url(#g)"/></svg>`,
      `<svg viewBox="0 0 24 24"><path d="M0 0h24" style="color:red"/></svg>`,
      `<svg viewBox="0 0 24 24"><path d="M0 0h24" fill="#ff0000"/></svg>`,
      `<svg viewBox="0 0 24 24"><path d="M0 0h24" stroke="red"/></svg>`,
      `<svg viewBox="0 0 24 24" fill="black"><path d="M0 0h24"/></svg>`,
    ];
    for (const svg of badSvgs) {
      expect(validateMonochromeSvgIcon(svg)).toBe(false);
      expect(parseSanitizedSvgPrimitives(svg)).toBeNull();
    }
  });

  it("keeps registry connection IDs in 1:1 parity with connectionMarks.json and protects brand IDs", () => {
    const jsonIds = Object.keys(connectionMarks).map((key) => `connection.${key}`).sort();
    expect([...NAVO_CONNECTION_ICON_IDS].sort()).toEqual(jsonIds);
    for (const id of NAVO_BRAND_ICON_IDS) {
      expect(isProtectedBrandIconId(id)).toBe(true);
      expect(isValidNavoIconId(id)).toBe(true);
    }
    expect(isProtectedBrandIconId("brand.custom")).toBe(true);
    expect(isProtectedBrandIconId("ui.settings")).toBe(false);
    expect(isValidNavoIconId("ui.panel-right-close")).toBe(true);
    expect(isValidNavoIconId("ui.panel-right-open")).toBe(true);
    expect(isValidNavoIconId("ui.grip-vertical")).toBe(true);
    expect(isValidNavoIconId("ui.code")).toBe(true);
    expect(isValidNavoIconId("ui.sliders")).toBe(true);
    expect(isValidNavoIconId("unknown.icon")).toBe(false);
  });
});
