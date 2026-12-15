import type { PluginModuleV2, V2Json } from "../../integrations/navopath-plugin-api/v2";
import { defaults, normalize, provider } from "./mode";
import { countdownMode } from "../countdown/mode";
import { flowtimePreset } from "../flowtime/preset";
import styles from "./styles.css?raw";

const labels: Record<keyof typeof defaults, [string, string]> = {
  focusMinutes: ["偏好专注（分钟）", "Preferred focus (minutes)"],
  breakMinutes: ["短休息（分钟）", "Short break (minutes)"],
  minWorkMinutes: ["最短专注", "Minimum focus"],
  maxWorkMinutes: ["最长专注", "Maximum focus"],
  longBreakMinutes: ["长休息（分钟）", "Long break (minutes)"],
  minBreakMinutes: ["最短短休息", "Minimum short break"],
  minLongBreakMinutes: ["最短长休息", "Minimum long break"],
  longBreakEvery: ["长休息周期", "Long break every"],
  autoStartNextPhase: ["自动开始下一阶段", "Start next phase automatically"],
  allowWorkAdjustment: ["允许调整专注时长", "Adjust focus duration"],
  allowBreakShortening: ["允许缩短休息", "Shorten breaks"],
};
const keys = Object.keys(defaults) as (keyof typeof defaults)[];

export default {
  onload(context) {
    const zh = context.language === "zh";
    const title = provider.label[context.language];
    context.timers.registerMode({ ...provider, name: title });
    context.timers.registerMode(countdownMode);
    context.timers.registerFocusPreset(flowtimePreset);
    context.ui.registerSettingsPage({
      id: "pomodoro", name: title,
      async mount(container) {
        const stored = await Promise.all([...keys, "rounds"].map(async key => [key, await context.settings.read(key)] as const));
        if (context.signal.aborted) return;
        const current = normalize(Object.fromEntries(stored.filter(([, value]) => value !== null)));
        const form = document.createElement("form");
        form.className = "navopath-plugin-settings navopath-pomodoro";
        const style = document.createElement("style");
        style.textContent = styles;
        const help = document.createElement("p");
        help.textContent = zh
          ? "点击「番茄钟」后开始或暂停。关联任务时记录专注用时，休息不计入。重置后可重新选择任务。"
          : "Open Pomodoro to start or pause. Focus time is recorded for the linked task. Breaks are excluded. Reset to choose a different task.";
        form.append(style, help);
        const inputs = new Map<keyof typeof defaults, HTMLInputElement>();
        for (const key of keys) {
          const row = document.createElement("label"), label = document.createElement("span"), input = document.createElement("input");
          label.textContent = labels[key][zh ? 0 : 1];
          input.name = key;
          input.type = typeof defaults[key] === "boolean" ? "checkbox" : "number";
          input.min = "1";
          input.max = "240";
          input.value = String(current[key]);
          input.checked = current[key] === true;
          inputs.set(key, input);
          row.append(label, input);
          form.append(row);
        }
        const save = document.createElement("button");
        save.type = "submit";
        save.textContent = zh ? "保存" : "Save";
        form.append(save);
        const submit = async (event: SubmitEvent) => {
          event.preventDefault();
          if (save.disabled) return;
          save.disabled = true;
          try {
            const patch: Record<string, V2Json> = {};
            for (const [key, input] of inputs) patch[key] = input.type === "checkbox" ? input.checked : Number(input.value);
            const config = normalize(patch);
            await context.settings.update(Object.fromEntries(keys.map(key => [key, config[key]])));
            if (form.isConnected && !context.signal.aborted) context.ui.toast(zh ? "番茄钟设置已保存" : "Pomodoro settings saved");
          } catch {
            if (form.isConnected && !context.signal.aborted) context.ui.toast(zh ? "番茄钟设置保存失败" : "Could not save Pomodoro settings");
          } finally { save.disabled = false; }
        };
        form.addEventListener("submit", submit);
        container.append(form);
        return () => { form.removeEventListener("submit", submit); form.remove(); };
      },
    });
  },
} satisfies PluginModuleV2;
