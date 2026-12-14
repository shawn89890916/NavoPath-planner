import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { FullscreenErrorBoundary } from "./FullscreenErrorBoundary";
import { ModuleErrorBoundary } from "./ModuleErrorBoundary";

const reactActEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };

function Thrower({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) throw new Error("Boom in module");
  return <div>Healthy content</div>;
}

describe("ModuleErrorBoundary", () => {
  it("isolates inline errors and recovers on Retry", async () => {
    reactActEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    let shouldThrow = true;
    const DynamicThrower = () => {
      if (shouldThrow) throw new Error("Boom in module");
      return <div>Healthy content</div>;
    };
    let renderer!: ReactTestRenderer;
    try {
      await act(async () => {
        renderer = create(
          <ModuleErrorBoundary lang="zh" moduleLabel="月视图">
            <DynamicThrower />
          </ModuleErrorBoundary>,
        );
      });
      expect(JSON.stringify(renderer.toJSON())).toContain("月视图暂时无法显示");
      shouldThrow = false;
      const retryBtn = renderer.root.findByType("button");
      await act(async () => {
        retryBtn.props.onClick();
      });
      expect(JSON.stringify(renderer.toJSON())).toContain("Healthy content");
    } finally {
      await act(async () => {
        renderer?.unmount();
      });
      spy.mockRestore();
    }
  });

  it("renders bilingual recovery controls in fullscreen mode", async () => {
    reactActEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const onReport = vi.fn();
    let renderer!: ReactTestRenderer;
    try {
      await act(async () => {
        renderer = create(
          <FullscreenErrorBoundary lang="en" onReport={onReport}>
            <Thrower shouldThrow />
          </FullscreenErrorBoundary>,
        );
      });
      const json = JSON.stringify(renderer.toJSON());
      expect(json).toContain("NavoPath ran into an unexpected problem");
      expect(json).toContain("Reload");
      expect(json).toContain("Restart without plugins");
      expect(onReport).toHaveBeenCalledTimes(1);
    } finally {
      await act(async () => {
        renderer?.unmount();
      });
      spy.mockRestore();
    }
  });
});
