import { useSyncExternalStore } from "react";
import type { SanitizedSvgPrimitive } from "./svgSanitize";

export type BrandMarkMode = "color" | "monochrome";

export interface ActiveIconPackState {
  owner: string | null;
  brandMarks: BrandMarkMode;
  overrides: ReadonlyMap<string, readonly SanitizedSvgPrimitive[]>;
}

const EMPTY_OVERRIDES: ReadonlyMap<string, readonly SanitizedSvgPrimitive[]> = new Map();
const EMPTY_STATE: ActiveIconPackState = {
  owner: null,
  brandMarks: "color",
  overrides: EMPTY_OVERRIDES,
};

let state: ActiveIconPackState = EMPTY_STATE;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function getActiveIconPack(): ActiveIconPackState {
  return state;
}

export function subscribeIconPack(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setActiveIconPack(next: {
  owner: string | null;
  brandMarks?: BrandMarkMode;
  overrides?: ReadonlyMap<string, readonly SanitizedSvgPrimitive[]> | Record<string, readonly SanitizedSvgPrimitive[]>;
}): void {
  const filtered = new Map<string, readonly SanitizedSvgPrimitive[]>();
  const entries = next.overrides
    ? next.overrides instanceof Map
      ? next.overrides.entries()
      : Object.entries(next.overrides)
    : [];
  for (const [key, primitives] of entries) {
    if (key.toLowerCase().startsWith("brand.")) continue;
    if (!Array.isArray(primitives) || primitives.length === 0) continue;
    filtered.set(key, primitives);
  }
  state = {
    owner: next.owner,
    brandMarks: next.brandMarks === "monochrome" ? "monochrome" : "color",
    overrides: filtered,
  };
  emit();
}

export function clearActiveIconPack(): void {
  if (state === EMPTY_STATE) return;
  state = EMPTY_STATE;
  emit();
}

export function useIconOverride(iconId: string): readonly SanitizedSvgPrimitive[] | undefined {
  return useSyncExternalStore(
    subscribeIconPack,
    () => state.overrides.get(iconId),
    () => undefined,
  );
}

export function useBrandMarkMode(): BrandMarkMode {
  return useSyncExternalStore(
    subscribeIconPack,
    () => state.brandMarks,
    () => "color",
  );
}
