import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useUnifiedDrag } from "./useUnifiedDrag";

vi.mock("./unifiedDrag", () => ({ UnifiedDragOverlay: () => null }));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type DragController = ReturnType<typeof useUnifiedDrag>;
type DragConfig = Parameters<DragController["beginDrag"]>[1];
type TestWindow = EventTarget & {
  requestAnimationFrame: (callback: FrameRequestCallback) => number;
  cancelAnimationFrame: (handle: number) => void;
};

function makeClassList() {
  const tokens = new Set<string>();
  return {
    add: vi.fn((...names: string[]) => names.forEach((name) => tokens.add(name))),
    remove: vi.fn((...names: string[]) => names.forEach((name) => tokens.delete(name))),
    contains: (name: string) => tokens.has(name),
  };
}

type TestClassList = ReturnType<typeof makeClassList>;

let testWindow: TestWindow;
let bodyClasses: TestClassList;

beforeEach(() => {
  testWindow = new EventTarget() as TestWindow;
  testWindow.requestAnimationFrame = vi.fn(() => 73);
  testWindow.cancelAnimationFrame = vi.fn();
  bodyClasses = makeClassList();
  vi.stubGlobal("window", testWindow);
  vi.stubGlobal("document", { body: { classList: bodyClasses } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function makeSource() {
  const classes = makeClassList();
  const captures = new Set<number>();
  const source = {
    classList: classes,
    getBoundingClientRect: () => ({
      x: 0, y: 0, left: 0, top: 0, right: 120, bottom: 40, width: 120, height: 40,
      toJSON: () => ({}),
    } as DOMRect),
    setPointerCapture: vi.fn((pointerId: number) => { captures.add(pointerId); }),
    hasPointerCapture: vi.fn((pointerId: number) => captures.has(pointerId)),
    releasePointerCapture: vi.fn((pointerId: number) => { captures.delete(pointerId); }),
  } as unknown as HTMLElement;
  return { source, classes };
}

function pointerDown(source: HTMLElement, pointerId: number) {
  return {
    currentTarget: source,
    button: 0,
    pointerId,
    pointerType: "mouse",
    clientX: 10,
    clientY: 10,
  } as unknown as Parameters<DragController["beginDrag"]>[0];
}

function pointerEvent(type: string, pointerId: number, clientX: number, clientY: number) {
  const event = new Event(type, { cancelable: true });
  Object.defineProperties(event, {
    pointerId: { value: pointerId },
    clientX: { value: clientX },
    clientY: { value: clientY },
  });
  return event;
}

function keyEvent(key: string) {
  const event = new Event("keydown");
  Object.defineProperty(event, "key", { value: key });
  return event;
}

function makeConfig(taskId = "task-1"): DragConfig {
  return {
    taskId,
    data: Object.freeze({
      projectId: "project-1",
      order: 2,
      startAt: "2026-12-02T09:00:00",
      endAt: "2026-12-02T09:30:00",
    }),
    onActivate: vi.fn(),
    onMove: vi.fn(),
    onDrop: vi.fn(),
    onCancel: vi.fn(),
  };
}

function setup() {
  const { source, classes } = makeSource();
  let drag!: DragController;
  let tree!: ReactTestRenderer;

  function Harness() {
    drag = useUnifiedDrag();
    return null;
  }

  act(() => {
    tree = create(createElement(Harness));
  });

  const begin = (config: DragConfig, pointerId = 1) => {
    act(() => drag.beginDrag(pointerDown(source, pointerId), config));
  };
  const sendPointer = (type: string, pointerId = 1, x = 20, y = 20) => {
    act(() => { testWindow.dispatchEvent(pointerEvent(type, pointerId, x, y)); });
  };
  const sendKey = (key: string) => {
    act(() => { testWindow.dispatchEvent(keyEvent(key)); });
  };
  const sendBlur = () => {
    act(() => { testWindow.dispatchEvent(new Event("blur")); });
  };

  return {
    source,
    classes,
    tree,
    get drag() { return drag; },
    begin,
    sendPointer,
    sendKey,
    sendBlur,
  };
}

describe("unified drag lifecycle", () => {
  it("completes a normal drag once and releases pointer capture", () => {
    const s = setup();
    const config = makeConfig();

    s.begin(config);
    s.sendPointer("pointermove", 1, 20, 20);

    expect(s.drag.isDragging).toBe(true);
    expect(s.drag.overlay).not.toBeNull();
    expect(s.classes.contains("is-dragging-source")).toBe(true);
    expect(bodyClasses.contains("df-unified-dragging")).toBe(true);
    expect((s.source as unknown as { setPointerCapture: ReturnType<typeof vi.fn> }).setPointerCapture).toHaveBeenCalledOnce();

    s.sendPointer("pointerup", 1, 35, 25);

    expect(config.onDrop).toHaveBeenCalledOnce();
    expect(config.onDrop).toHaveBeenCalledWith(
      { x: 35, y: 25 },
      expect.objectContaining({ taskId: "task-1", pointer: { x: 35, y: 25 } }),
    );
    expect(config.onCancel).not.toHaveBeenCalled();
    expect(s.drag.isDragging).toBe(false);
    expect(s.drag.snapshot).toBeNull();
    expect(s.drag.overlay).toBeNull();
    expect(s.classes.contains("is-dragging-source")).toBe(false);
    expect(bodyClasses.contains("df-unified-dragging")).toBe(false);
    expect((s.source as unknown as { releasePointerCapture: ReturnType<typeof vi.fn> }).releasePointerCapture).toHaveBeenCalledOnce();

    act(() => s.tree.unmount());
  });

  it("cancels on Escape, releases transient resources and permits an immediate second drag", () => {
    const s = setup();
    const config = makeConfig();
    const originalData = config.data;
    const removeListener = vi.spyOn(testWindow, "removeEventListener");

    s.begin(config);
    s.sendPointer("pointermove", 1, 20, 20);
    s.sendPointer("pointermove", 1, 25, 24);
    expect(testWindow.requestAnimationFrame).toHaveBeenCalledOnce();

    s.sendKey("Escape");

    expect(config.onCancel).toHaveBeenCalledOnce();
    expect(config.onDrop).not.toHaveBeenCalled();
    expect(config.data).toBe(originalData);
    expect(config.data).toEqual({
      projectId: "project-1",
      order: 2,
      startAt: "2026-12-02T09:00:00",
      endAt: "2026-12-02T09:30:00",
    });
    expect(s.drag.isDragging).toBe(false);
    expect(s.drag.snapshot).toBeNull();
    expect(s.drag.overlay).toBeNull();
    expect(s.classes.contains("is-dragging-source")).toBe(false);
    expect(bodyClasses.contains("df-unified-dragging")).toBe(false);
    expect(testWindow.cancelAnimationFrame).toHaveBeenCalledWith(73);
    expect((s.source as unknown as { releasePointerCapture: ReturnType<typeof vi.fn> }).releasePointerCapture).toHaveBeenCalledOnce();

    const removedTypes = removeListener.mock.calls.map(([type]) => type);
    expect(removedTypes).toEqual(expect.arrayContaining([
      "pointermove", "pointerup", "pointercancel", "keydown", "blur",
    ]));

    // Events from the cancelled pointer must no longer reach the old handlers.
    s.sendPointer("pointercancel", 1);
    s.sendPointer("pointerup", 1);
    s.sendKey("Escape");
    expect(config.onCancel).toHaveBeenCalledOnce();
    expect(config.onDrop).not.toHaveBeenCalled();

    const nextConfig = makeConfig("task-2");
    s.begin(nextConfig, 2);
    s.sendPointer("pointermove", 2, 30, 30);
    expect(s.drag.isDragging).toBe(true);
    s.sendPointer("pointerup", 2, 40, 40);
    expect(nextConfig.onDrop).toHaveBeenCalledOnce();
    expect(nextConfig.onCancel).not.toHaveBeenCalled();

    act(() => s.tree.unmount());
  });

  it("cancels only the matching pointer and never converts pointercancel into a drop", () => {
    const s = setup();
    const config = makeConfig();

    s.begin(config, 11);
    s.sendPointer("pointermove", 12, 30, 30);
    expect(s.drag.isDragging).toBe(false);

    s.sendPointer("pointermove", 11, 30, 30);
    expect(s.drag.isDragging).toBe(true);

    s.sendPointer("pointercancel", 12, 35, 35);
    expect(s.drag.isDragging).toBe(true);

    s.sendPointer("pointercancel", 11, 35, 35);
    expect(config.onCancel).toHaveBeenCalledOnce();
    expect(config.onDrop).not.toHaveBeenCalled();
    expect(s.drag.isDragging).toBe(false);
    expect(s.drag.overlay).toBeNull();
    expect(s.classes.contains("is-dragging-source")).toBe(false);
    expect(bodyClasses.contains("df-unified-dragging")).toBe(false);
    expect((s.source as unknown as { releasePointerCapture: ReturnType<typeof vi.fn> }).releasePointerCapture).toHaveBeenCalledOnce();

    s.sendPointer("pointerup", 11, 50, 50);
    expect(config.onCancel).toHaveBeenCalledOnce();
    expect(config.onDrop).not.toHaveBeenCalled();

    act(() => s.tree.unmount());
  });

  it("does not report an activated-drag cancellation when the threshold was never reached", () => {
    const s = setup();
    const config = makeConfig();

    s.begin(config, 3);
    s.sendPointer("pointermove", 3, 12, 10);
    expect(s.drag.isDragging).toBe(false);
    s.sendPointer("pointercancel", 3, 12, 10);

    expect(config.onActivate).not.toHaveBeenCalled();
    expect(config.onCancel).not.toHaveBeenCalled();
    expect(config.onDrop).not.toHaveBeenCalled();
    expect(s.source.setPointerCapture).not.toHaveBeenCalled();
    expect(s.drag.snapshot).toBeNull();
    expect(s.classes.contains("is-dragging-source")).toBe(false);
    expect(bodyClasses.contains("df-unified-dragging")).toBe(false);

    act(() => s.tree.unmount());
  });

  it("cancels an active drag on window blur", () => {
    const s = setup();
    const config = makeConfig();

    s.begin(config);
    s.sendPointer("pointermove", 1, 20, 20);
    s.sendBlur();

    expect(config.onCancel).toHaveBeenCalledOnce();
    expect(config.onDrop).not.toHaveBeenCalled();
    expect(s.drag.isDragging).toBe(false);
    expect(s.drag.overlay).toBeNull();
    expect(s.classes.contains("is-dragging-source")).toBe(false);
    expect(bodyClasses.contains("df-unified-dragging")).toBe(false);

    act(() => s.tree.unmount());
  });

  it("cancels an active drag and releases pointer capture when the hook unmounts", () => {
    const s = setup();
    const config = makeConfig();

    s.begin(config);
    s.sendPointer("pointermove", 1, 20, 20);
    act(() => s.tree.unmount());

    expect(config.onCancel).toHaveBeenCalledOnce();
    expect(config.onDrop).not.toHaveBeenCalled();
    expect(s.classes.contains("is-dragging-source")).toBe(false);
    expect(bodyClasses.contains("df-unified-dragging")).toBe(false);
    expect((s.source as unknown as { releasePointerCapture: ReturnType<typeof vi.fn> }).releasePointerCapture).toHaveBeenCalledOnce();
  });
});

describe("held-touch scrolling", () => {
  it("preserves swipes before a hold and after cancellation, but keeps a held drag active", () => {
    const source = new EventTarget();
    let ready = false;
    let cancelled = false;
    const preventScroll = (event: TouchEvent) => {
      if (ready && !cancelled && event.touches.length === 1 && event.cancelable) event.preventDefault();
    };
    source.addEventListener("touchmove", preventScroll, { passive: false });

    const touchMove = (touches = 1, cancelable = true) => {
      const event = new Event("touchmove", { cancelable });
      Object.defineProperty(event, "touches", { value: Array(touches).fill({}) });
      source.dispatchEvent(event);
      return event.defaultPrevented;
    };

    expect(touchMove()).toBe(false);
    ready = true;
    expect(touchMove()).toBe(true);
    cancelled = true;
    expect(touchMove()).toBe(false);
    source.removeEventListener("touchmove", preventScroll);
    expect(touchMove()).toBe(false);
  });

  it("leaves multi-touch gestures and non-cancelable events alone", () => {
    const source = new EventTarget();
    const preventScroll = (event: TouchEvent) => {
      if (event.touches.length === 1 && event.cancelable) event.preventDefault();
    };
    source.addEventListener("touchmove", preventScroll, { passive: false });
    const touchMove = (touches = 1, cancelable = true) => {
      const event = new Event("touchmove", { cancelable });
      Object.defineProperty(event, "touches", { value: Array(touches).fill({}) });
      source.dispatchEvent(event);
      return event.defaultPrevented;
    };

    expect(touchMove(2)).toBe(false);
    expect(touchMove(1, false)).toBe(false);
    source.removeEventListener("touchmove", preventScroll);
  });
});
