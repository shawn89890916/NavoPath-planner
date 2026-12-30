import { useEffect, useState } from "react";
import type { AiClarification } from "../aiAssistantApi";
import type { Language } from "../types";

type AiClarificationQuestionsProps = {
  clarifications: AiClarification[];
  lang: Language;
  disabled?: boolean;
  onSubmit: (message: string) => void | Promise<unknown>;
  onDismiss?: () => void;
};

export default function AiClarificationQuestions({
  clarifications,
  lang,
  disabled = false,
  onSubmit,
  onDismiss,
}: AiClarificationQuestionsProps) {
  const questions = clarifications.slice(0, 3);
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState("");
  const [highlight, setHighlight] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  const safeStep = Math.min(step, Math.max(0, questions.length - 1));
  const current = questions[safeStep];
  const options = current ? current.options.slice(0, 3) : [];
  const locked = disabled || submitting;
  const zh = lang === "zh";

  useEffect(() => {
    setStep(0);
    setAnswers({});
    setDraft("");
    setHighlight(0);
    setSubmitting(false);
  }, [questions.map((item) => item.id).join("|")]);

  useEffect(() => {
    setHighlight(0);
    if (current) setDraft(answers[current.id] && !options.includes(answers[current.id]) ? answers[current.id] : "");
  }, [safeStep, current?.id]);

  const finishSubmit = async (nextAnswers: Record<string, string>) => {
    if (locked || questions.length === 0) return;
    const message = questions.map((question) => `${question.question}\n${(nextAnswers[question.id] || "").trim()}`).join("\n\n");
    setSubmitting(true);
    try {
      const result = await onSubmit(message);
      if (result === false) setSubmitting(false);
    } catch {
      setSubmitting(false);
    }
  };

  const commitAnswer = (rawValue: string) => {
    if (locked || !current) return;
    const value = rawValue.trim();
    if (!value) return;
    const nextAnswers = { ...answers, [current.id]: value };
    setAnswers(nextAnswers);
    if (safeStep + 1 < questions.length) {
      setStep(safeStep + 1);
      setDraft("");
      return;
    }
    void finishSubmit(nextAnswers);
  };

  useEffect(() => {
    if (locked || !current || typeof window === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (event.key === "Escape" && onDismiss) {
        event.preventDefault();
        event.stopPropagation();
        onDismiss();
        return;
      }
      if (target && (target.tagName === "TEXTAREA" || target.tagName === "INPUT" || target.isContentEditable)) return;
      if (options.length > 0) {
        const digit = Number(event.key);
        if (digit >= 1 && digit <= options.length) {
          event.preventDefault();
          commitAnswer(options[digit - 1]);
          return;
        }
        if (event.key === "ArrowDown") {
          event.preventDefault();
          setHighlight((index) => (index + 1) % options.length);
          return;
        }
        if (event.key === "ArrowUp") {
          event.preventDefault();
          setHighlight((index) => (index - 1 + options.length) % options.length);
          return;
        }
        if (event.key === "Enter") {
          event.preventDefault();
          commitAnswer(options[Math.min(highlight, options.length - 1)]);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [locked, current?.id, options.join("|"), highlight, safeStep, questions.length, onDismiss]);

  if (!current) return null;
  const selectedValue = answers[current.id] || "";

  return (
    <div
      className={`df-ai-clarification-dock${disabled ? " is-disabled" : ""}${submitting ? " is-submitting" : ""}`}
      role="region"
      aria-label={zh ? "补充确认" : "Clarification"}
    >
      <div className="df-ai-clarification-head">
        <div className="df-ai-clarification-title-row">
          {safeStep > 0 && (
            <button
              type="button"
              className="df-ai-clarification-nav"
              aria-label={zh ? "上一题" : "Previous"}
              disabled={locked}
              onClick={() => setStep((value) => Math.max(0, value - 1))}
            >
              ‹
            </button>
          )}
          <strong className="df-ai-clarification-question">{current.question}</strong>
        </div>
        <div className="df-ai-clarification-meta">
          {questions.length > 1 && <span className="df-ai-clarification-step">{safeStep + 1} / {questions.length}</span>}
          {onDismiss && (
            <button
              type="button"
              className="df-ai-clarification-dismiss"
              aria-label={zh ? "关闭" : "Dismiss"}
              disabled={submitting}
              onClick={onDismiss}
            >
              ×
            </button>
          )}
        </div>
      </div>

      {options.length > 0 && (
        <div className="df-ai-clarification-list" role="listbox" aria-label={current.question}>
          {options.map((option, index) => {
            const active = selectedValue === option;
            const focused = highlight === index;
            return (
              <button
                key={option}
                type="button"
                role="option"
                aria-selected={active}
                disabled={locked}
                className={`df-ai-clarification-row${active ? " is-selected" : ""}${focused ? " is-focused" : ""}`}
                onMouseEnter={() => setHighlight(index)}
                onClick={() => commitAnswer(option)}
              >
                <span className="df-ai-clarification-key" aria-hidden="true">{index + 1}</span>
                <span className="df-ai-clarification-label">{option}</span>
                <span className="df-ai-clarification-arrow" aria-hidden="true">{active ? "✓" : "↵"}</span>
              </button>
            );
          })}
        </div>
      )}

      <form
        className="df-ai-clarification-other"
        onSubmit={(event) => {
          event.preventDefault();
          commitAnswer(draft);
        }}
      >
        <input
          type="text"
          value={draft}
          disabled={locked}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={zh ? "其他，直接输入…" : "Or type your own…"}
          aria-label={current.question}
        />
        <button
          type="submit"
          className="df-ai-clarification-send"
          disabled={locked || !draft.trim()}
          aria-label={submitting ? (zh ? "正在发送…" : "Sending…") : (zh ? "发送" : "Send")}
        >
          {submitting ? "…" : "↑"}
        </button>
      </form>
    </div>
  );
}
