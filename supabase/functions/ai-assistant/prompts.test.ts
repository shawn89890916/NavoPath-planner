import test from "node:test";
import assert from "node:assert/strict";
import { chatPrompt, globalAgentPrompt, type PromptContext } from "./prompts.ts";

const context: PromptContext = {
  language: "zh",
  currentDate: "2026-08-28",
  timezone: "Asia/Shanghai",
  tomorrow: "2026-08-29",
  dayAfterTomorrow: "2026-08-30",
  projectsInfo: "",
  scheduledTodayInfo: "",
  activeTasksInfo: "",
  eventsInfo: "",
  notesInfo: "",
  focusTaskInfo: "",
  memoryInfo: "Long-term user memory: none supplied.",
};

test("global agent describes the deployed cloud automation instead of legacy brief settings", () => {
  const prompt = globalAgentPrompt(context);
  assert.match(prompt, /always-online cloud worker/);
  assert.match(prompt, /08:30 and 20:30 Asia\/Shanghai/);
  assert.match(prompt, /activeMode and aiBriefsEnabled/);
  assert.match(prompt, /Never claim NavoPath lacks scheduled triggers/);
});

test("regular chat receives the same authoritative automation capability inventory", () => {
  const prompt = chatPrompt(context);
  assert.match(prompt, /Signed incremental workspace events/);
  assert.match(prompt, /audited, idempotent, and undoable/);
  assert.match(prompt, /Do not claim that the current account is enabled/);
});

test("global agent final responses declare Markdown format", () => {
  const prompt = globalAgentPrompt(context);
  assert.match(prompt, /"format":"markdown"/);
  assert.match(prompt, /Never include raw HTML/);
});

test("chat prompt computes yesterday using UTC across month and year boundaries", () => {
  const jan1 = chatPrompt({ ...context, currentDate: "2027-01-01", tomorrow: "2027-01-02", dayAfterTomorrow: "2027-01-03" });
  assert.match(jan1, /"昨天" → 2026-12-31/);
  const mar1 = chatPrompt({ ...context, currentDate: "2027-03-01", tomorrow: "2027-03-02", dayAfterTomorrow: "2027-03-03" });
  assert.match(mar1, /"昨天" → 2027-02-28/);
});

test("global agent prompt enforces RIGHT NOW grounding and in-place reschedule", () => {
  const prompt = globalAgentPrompt(context);
  assert.match(prompt, /RIGHT NOW/);
  assert.match(prompt, /currentActiveTask/);
  assert.match(prompt, /operation":"reschedule"/);
  assert.match(prompt, /NEVER use `operation:"create"`/);
});

test("global agent prompt enforces truthfulness, ASR fuzzy matching, and no reckless deletes", () => {
  const prompt = globalAgentPrompt({ ...context, fastVoice: true });
  assert.match(prompt, /TRUTHFULNESS & ANTI-HALLUCINATION/);
  assert.match(prompt, /NEVER return `kind:"final"` saying "我先查一下…"/);
  assert.match(prompt, /VOICE ASR FUZZY MATCHING & ATOMIC CORRECTION/);
  assert.match(prompt, /NO RECKLESS DELETES/);
  assert.match(prompt, /call read tools via `kind:"tool_calls"` first/);
  assert.match(prompt, /ALL-DAY TASKS \("全天任务"\)/);
  assert.match(prompt, /UNLIMITED tasks per day/);
  assert.match(prompt, /NEVER refuse a second all-day task/);
  assert.match(prompt, /"allDay":true/);
  assert.match(prompt, /不是这个定，是订个酒店的/);
});
