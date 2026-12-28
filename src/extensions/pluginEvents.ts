import type { Dispose } from "./types";

const eventBus = new EventTarget();

export function emitPluginEvent(event: string, payload?: unknown, owner?: string): void {
  eventBus.dispatchEvent(Object.assign(new CustomEvent(event, { detail: payload }), { owner }));
}

export function subscribePluginEvent(event: string, listener: (payload: unknown, owner?: string) => void): Dispose {
  const handler = (value: Event) => {
    const customEvent = value as CustomEvent & { owner?: string };
    if (customEvent.owner) listener(customEvent.detail, customEvent.owner);
    else listener(customEvent.detail);
  };
  eventBus.addEventListener(event, handler);
  return () => eventBus.removeEventListener(event, handler);
}
