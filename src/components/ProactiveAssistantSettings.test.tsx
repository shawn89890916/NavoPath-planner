import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { describe, expect, it } from "vitest";
import { ProactiveAssistantSettings } from "./ProactiveAssistantSettings";
import type { PlannerData, Settings } from "../types";

const reactActEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };

describe("ProactiveAssistantSettings", () => {
  it("shows a signed-out notice and disables dependent controls when cloudReady is false", async () => {
    reactActEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
    let renderer!: ReactTestRenderer;
    try {
      await act(async () => {
        renderer = create(
          <ProactiveAssistantSettings
            settings={{ proactiveAssistantEnabled: true, proactiveAssistantAutoAdjust: true, proactiveAssistantGapChecks: true } as Settings}
            data={{ tasks: [] } as unknown as PlannerData}
            lang="zh"
            cloudReady={false}
            onSave={() => {}}
            onSaveData={() => {}}
            onRequestLocation={() => {}}
          />,
        );
      });
      const json = JSON.stringify(renderer.toJSON());
      expect(json).toContain("登录云端账户后可使用主动日程助理、邮件和系统通知。");
      const thresholdSelect = renderer.root.findByProps({ "aria-label": "空档阈值" });
      expect(thresholdSelect.props.disabled).toBe(true);
      const locationBtn = renderer.root.findAllByType("button").find((btn) => btn.children.includes("更新定位"));
      expect(locationBtn?.props.disabled).toBe(true);
    } finally {
      await act(async () => {
        renderer?.unmount();
      });
    }
  });
});
