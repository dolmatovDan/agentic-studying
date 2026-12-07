import { type RefObject, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api.ts";
import { useAgentJob, useAgentStatus } from "@/lib/use-agent-job.ts";
import { useFetch } from "@/lib/use-fetch.ts";
import { lecturesHref } from "@/lib/use-hash-route.ts";
import { cn } from "@/lib/utils.ts";
import type { ReviewCard } from "../../lib/api.ts";
import type { Confidence, Grade } from "../../schema/index.ts";
import { useTitle } from "../lib/use-title.ts";
import { CardChat } from "./CardChat.tsx";
import { Markdown } from "./content/Markdown.tsx";
import { ErrorBox } from "./ErrorBox.tsx";
import { plural } from "./player/logic.ts";

const REASON: Record<string, string> = {
  sure_wrong: "уверенно ошибся",
  wrong: "была ошибка",
  partial: "было частично",
  scheduled: "по графику",
  question: "из твоего вопроса",
  explanation: "пробел в объяснении",
  new: "новый",
};

const GRADES: { grade: Grade; label: string; key: string; className: string }[] = [
  { grade: "wrong", label: "Не помнил", key: "1", className: "border-bad/50 hover:bg-bad-soft" },
  { grade: "partial", label: "Частично", key: "2", className: "border-warn/50 hover:bg-warn-soft" },
  { grade: "correct", label: "Помнил", key: "3", className: "border-ok/50 hover:bg-ok-soft" },
];

/** Уверенность выбирается до ответа (как в квизе) — для калибровки на странице статистики. */
const CONFIDENCE: { value: Confidence; label: string; key: string }[] = [
  { value: "sure", label: "Уверен", key: "1" },
  { value: "unsure", label: "Не уверен", key: "2" },
  { value: "guess", label: "Угадал", key: "3" },
];
const LETTERS = "ABCDEF";

const obsidianHref = (path: string) => `obsidian://open?path=${encodeURIComponent(path)}`;

/** Вердикт агента: первая строка `ВЕРДИКТ: …`, дальше разбор. */
function parseCheck(text: string): { grade?: Grade; feedback: string } {
  const m = text.match(/ВЕРДИКТ:\s*(correct|partial|wrong)/i);
  const feedback = text.replace(/^[\s\S]*?ВЕРДИКТ:[^\n]*\n?/i, "").trim();
  return { grade: m?.[1]?.toLowerCase() as Grade | undefined, feedback: feedback || text.trim() };
}

/** Сессия повторения: просроченные вопросы курсов и вопросы по лекциям — по одной карточке. */
export function ReviewPage() {
  const [state, reload] = useFetch(api.review, []);
  const [index, setIndex] = useState(0);
  const [done, setDone] = useState<{ grade: Grade; days: number }[]>([]);
  const left = state.status === "ok" ? Math.max(0, state.data.cards.length - index) : 0;
  useTitle(left > 0 && `(${left})`, "Повторение");

  if (state.status === "loading") return <p className="text-muted">Загрузка…</p>;
  if (state.status === "error") return <ErrorBox error={state.error} />;
  const { cards, total } = state.data;

  const restart = () => {
    setIndex(0);
    setDone([]);
    reload();
  };

  if (cards.length === 0) {
    return (
      <div className="max-w-[760px]">
        <h1 className="text-[1.9rem] leading-tight font-[650]">Повторение</h1>
        <p className="mt-4 text-muted">
          На сегодня всё — ничего не просрочено. Вопросы по лекциям появляются на странице{" "}
          <a href={lecturesHref()} className="text-accent">
            «Лекции»
          </a>
          .
        </p>
      </div>
    );
  }

  if (index >= cards.length) {
    const count = (g: Grade) => done.filter((d) => d.grade === g).length;
    return (
      <div className="max-w-[760px]">
        <h1 className="text-[1.9rem] leading-tight font-[650]">Сессия закончена</h1>
        <p className="mt-3 text-[15px]">
          <span className="text-ok">помнил {count("correct")}</span> ·{" "}
          <span className="text-warn">частично {count("partial")}</span> ·{" "}
          <span className="text-bad">не помнил {count("wrong")}</span>
          {done.length < cards.length && <span className="text-muted"> · пропущено {cards.length - done.length}</span>}
        </p>
        <p className="mt-2 text-sm text-muted">
          Ошибки вернутся завтра, остальное — позже: интервал растёт с каждым верным ответом.
        </p>
        {total > cards.length && (
          <button
            type="button"
            onClick={restart}
            className="mt-5 rounded-lg bg-accent px-4 py-2 font-semibold text-white"
          >
            Ещё {total - cards.length}
          </button>
        )}
      </div>
    );
  }

  const card = cards[index] as ReviewCard;
  const last = done.at(-1);
  return (
    <div className="max-w-[760px]">
      <div className="mb-4 flex items-center gap-3 text-sm text-muted">
        <span className="font-semibold text-text">Повторение</span>
        <span>
          {index + 1} из {cards.length}
          {total > cards.length && ` (всего на сегодня ${total})`}
        </span>
        <span className="flex-1" />
        {last && (
          <span title="Интервал повторения: верный ответ отодвигает вопрос дальше, ошибка — возвращает завтра">
            Предыдущий вопрос спрошу снова{" "}
            {last.days <= 1 ? "завтра" : `через ${last.days} ${plural(last.days, ["день", "дня", "дней"])}`}
          </span>
        )}
      </div>
      <div className="mb-5 h-1 overflow-hidden rounded bg-line">
        <div className="h-full bg-accent transition-all" style={{ width: `${(index / cards.length) * 100}%` }} />
      </div>
      <CardView
        key={card.id}
        card={card}
        onAnswered={(grade, days) => {
          setDone((d) => [...d, { grade, days }]);
          setIndex((i) => i + 1);
        }}
        onSkip={() => setIndex((i) => i + 1)}
      />
    </div>
  );
}

function SourceLine({ card }: { card: ReviewCard }) {
  const s = card.source;
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted">
      {s.kind === "course" ? (
        <a href={s.href} className="hover:text-text">
          {s.courseTitle} · {s.stepTitle}
        </a>
      ) : (
        <>
          <span>Лекция: {s.lectureTitle}</span>
          {s.section && <span>· {s.section}</span>}
          <a href={obsidianHref(s.path)} className="text-accent hover:underline">
            открыть конспект
          </a>
        </>
      )}
      <span
        className={cn(
          "ml-auto rounded-full px-2 py-0.5 text-xs",
          card.reason === "sure_wrong" ? "bg-bad-soft text-bad" : "bg-surface-2",
        )}
      >
        {REASON[card.reason] ?? card.reason}
      </span>
    </div>
  );
}

function CardView({
  card,
  onAnswered,
  onSkip,
}: {
  card: ReviewCard;
  onAnswered: (g: Grade, days: number) => void;
  onSkip: () => void;
}) {
  const q = card.question;
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState(false);

  const submit: Submit = async (answer, grade, confidence) => {
    setSending(true);
    setError(undefined);
    try {
      return await api.answerReview({ card: card.id, answer, grade, confidence });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="rounded-xl bg-surface px-8 py-7 shadow-studio">
      <SourceLine card={card} />
      <Markdown className="text-[1.1em] font-medium">{q.prompt}</Markdown>
      {q.type === "mcq" ? (
        <McqCard card={card} submit={submit} sending={sending} onNext={onAnswered} />
      ) : (
        <OpenCard card={card} submit={submit} sending={sending} onNext={onAnswered} />
      )}
      <div className="mt-5 flex items-center gap-3 text-sm">
        {error && <span className="text-bad">{error}</span>}
        <span className="flex-1" />
        <button type="button" onClick={onSkip} className="text-muted hover:text-text">
          Пропустить
        </button>
      </div>
    </section>
  );
}

type Submit = (
  answer: number | string,
  grade?: Grade,
  confidence?: Confidence,
) => Promise<{ result: Grade; days: number } | undefined>;

/**
 * Клавиши вне полей ввода и без модификаторов. Обработчик получает `e.code` (буквы работают
 * и в русской раскладке) и возвращает true, если клавиша обработана.
 */
function useKeys(enabled: boolean, onKey: (code: string) => boolean) {
  const handler = useRef(onKey);
  handler.current = onKey;
  useEffect(() => {
    if (!enabled) return;
    const listener = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (handler.current(e.code)) e.preventDefault();
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [enabled]);
}

const confidenceByCode = (code: string) => CONFIDENCE.find((c) => code === `Digit${c.key}`)?.value;

/** Выбор уверенности до ответа: кнопки с клавишами 1–3. */
function ConfidencePicker({
  value,
  onPick,
  disabled,
  label = "Уверенность:",
  firstRef,
}: {
  value?: Confidence;
  onPick: (c: Confidence) => void;
  disabled?: boolean;
  label?: string;
  firstRef?: RefObject<HTMLButtonElement | null>;
}) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-muted">
      {label}
      {CONFIDENCE.map((c, i) => (
        <button
          key={c.value}
          ref={i === 0 ? firstRef : undefined}
          type="button"
          disabled={disabled}
          aria-pressed={value === c.value}
          onClick={() => onPick(c.value)}
          className={cn(
            "rounded-full border border-line bg-surface px-3 py-1 text-[13px] text-text transition-colors hover:border-muted focus-visible:border-accent focus-visible:outline-none disabled:opacity-50",
            value === c.value && "border-text bg-text text-surface hover:border-text",
          )}
        >
          {c.label}{" "}
          <span className={cn("ml-0.5 text-xs", value === c.value ? "opacity-70" : "text-muted")}>{c.key}</span>
        </button>
      ))}
    </div>
  );
}

function McqCard({
  card,
  submit,
  sending,
  onNext,
}: {
  card: ReviewCard;
  submit: Submit;
  sending: boolean;
  onNext: (g: Grade, days: number) => void;
}) {
  const q = card.question as Extract<ReviewCard["question"], { type: "mcq" }>;
  const [chosen, setChosen] = useState<number>();
  const [confidence, setConfidence] = useState<Confidence>();
  const [res, setRes] = useState<{ result: Grade; days: number }>();
  const next = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (res) next.current?.focus();
  }, [res]);

  // Ответ уходит, когда выбраны и вариант, и уверенность — в любом порядке.
  const pick = async (option?: number, conf?: Confidence) => {
    if (res || sending) return;
    if (option !== undefined) setChosen(option);
    if (conf) setConfidence(conf);
    const o = option ?? chosen;
    const c = conf ?? confidence;
    if (o === undefined || !c) return;
    const r = await submit(o, undefined, c);
    if (r) setRes(r);
  };

  useKeys(!res, (code) => {
    const conf = confidenceByCode(code);
    if (conf) {
      pick(undefined, conf);
      return true;
    }
    const i = code.startsWith("Key") ? LETTERS.indexOf(code.slice(3)) : -1;
    if (i < 0 || i >= q.options.length) return false;
    pick(i);
    return true;
  });

  return (
    <>
      <div className="mt-4 grid gap-2">
        {q.options.map((o, i) => (
          <button
            // biome-ignore lint/suspicious/noArrayIndexKey: варианты не переупорядочиваются
            key={i}
            type="button"
            disabled={sending || res !== undefined}
            onClick={() => pick(i)}
            className={cn(
              "flex items-start gap-3 rounded-lg border border-line px-4 py-2.5 text-left text-[15px] hover:border-accent disabled:hover:border-line",
              !res && i === chosen && "border-accent bg-accent-soft",
              res && i === q.answer && "border-ok bg-ok-soft disabled:hover:border-ok",
              res && i === chosen && i !== q.answer && "border-bad bg-bad-soft disabled:hover:border-bad",
            )}
          >
            <span className="mt-[3px] text-xs font-semibold text-muted">{LETTERS[i] ?? i + 1}</span>
            <Markdown className="min-w-0 flex-1">{o}</Markdown>
          </button>
        ))}
      </div>
      {!res ? (
        <>
          <ConfidencePicker value={confidence} onPick={(c) => pick(undefined, c)} disabled={sending} />
          <p className="mt-2 text-xs text-muted">
            Вариант (A–{LETTERS[q.options.length - 1]}) и уверенность (1–3) — в любом порядке.
          </p>
        </>
      ) : (
        <>
          <div className="mt-4 rounded-lg bg-surface-2 px-4 py-3 text-[15px]">
            <Markdown>{q.explain}</Markdown>
          </div>
          <button
            ref={next}
            type="button"
            onClick={() => onNext(res.result, res.days)}
            className="mt-4 rounded-lg bg-accent px-4 py-2 font-semibold text-white"
          >
            Дальше
          </button>
          {chosen !== undefined && <CardChat card={card} answer={chosen} result={res.result} />}
        </>
      )}
    </>
  );
}

function OpenCard({
  card,
  submit,
  sending,
  onNext,
}: {
  card: ReviewCard;
  submit: Submit;
  sending: boolean;
  onNext: (g: Grade, days: number) => void;
}) {
  const q = card.question as Extract<ReviewCard["question"], { type: "open" }>;
  const status = useAgentStatus();
  const [text, setText] = useState("");
  // Выбор уверенности и открывает эталон.
  const [confidence, setConfidence] = useState<Confidence>();
  const shown = confidence !== undefined;
  const check = useAgentJob({ kinds: ["check"] });
  const verdict = check.job?.status === "done" && check.job.result ? parseCheck(check.job.result) : undefined;
  const input = useRef<HTMLTextAreaElement>(null);
  const firstConfidence = useRef<HTMLButtonElement>(null);
  useEffect(() => input.current?.focus(), []);

  const answer = text.trim() || "(без ответа)";
  const grade = async (g: Grade) => {
    const r = await submit(answer, g, confidence);
    if (r) onNext(r.result, r.days);
  };

  // До эталона 1/2/3 — уверенность, после — самооценка.
  useKeys(true, (code) => {
    if (!shown) {
      const c = confidenceByCode(code);
      if (c) setConfidence(c);
      return c !== undefined;
    }
    const g = GRADES.find((x) => code === `Digit${x.key}`);
    if (g && !sending) grade(g.grade);
    return g !== undefined;
  });

  return (
    <>
      <textarea
        ref={input}
        value={text}
        onChange={(e) => setText(e.target.value)}
        disabled={shown}
        placeholder="Ответь по памяти, своими словами"
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            // Дальше — уверенность клавишами 1–3 (фокус уходит из поля).
            firstConfidence.current?.focus();
          }
        }}
        className="mt-4 block min-h-[96px] w-full resize-y rounded-lg border-[1.5px] border-line bg-surface px-3.5 py-2.5 text-[15px] focus:border-accent focus:outline-none disabled:opacity-80"
      />
      {!shown ? (
        <>
          <ConfidencePicker
            label="Показать ответ — насколько уверен?"
            onPick={setConfidence}
            firstRef={firstConfidence}
          />
          <p className="mt-2 text-xs text-muted">⌘+Enter, затем 1–3</p>
        </>
      ) : (
        <>
          <div className="mt-2 text-xs text-muted">
            Ты отметил: {CONFIDENCE.find((c) => c.value === confidence)?.label.toLowerCase()}
          </div>
          <div className="mt-3 rounded-r-lg border-l-[3px] border-ok bg-ok-soft px-4 py-3 text-[15px]">
            <div className="mb-1 text-xs font-semibold tracking-wider text-ok uppercase">Эталон</div>
            <Markdown>{q.reference}</Markdown>
            <ul className="mt-2 list-disc pl-5 text-sm text-muted">
              {q.rubric.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </div>

          {status?.configured && text.trim() && (
            <div className="mt-3 text-sm">
              {!check.job && (
                <button
                  type="button"
                  onClick={() => check.start({ kind: "check", card: card.id, answer: text.trim() })}
                  className="text-accent hover:underline"
                >
                  Проверить агентом (~$0.03)
                </button>
              )}
              {check.job?.status === "running" && (
                <span className="flex items-center gap-2 text-muted">
                  <span className="size-2 animate-pulse rounded-full bg-accent" /> Агент проверяет…
                </span>
              )}
              {check.job?.status === "error" && <span className="text-bad">Не получилось: {check.job.error}</span>}
              {check.error && <span className="text-bad">{check.error}</span>}
              {verdict && (
                <div className="rounded-lg bg-surface-2 px-4 py-3 text-[15px]">
                  <div className="mb-1 text-xs font-semibold tracking-wider text-accent uppercase">
                    Агент: {GRADES.find((g) => g.grade === verdict.grade)?.label ?? "без вердикта"}
                  </div>
                  <Markdown>{verdict.feedback}</Markdown>
                </div>
              )}
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2">
            {GRADES.map((g) => (
              <button
                key={g.grade}
                type="button"
                disabled={sending}
                onClick={() => grade(g.grade)}
                className={cn(
                  "rounded-lg border px-4 py-2 text-[15px] font-medium disabled:opacity-50",
                  g.className,
                  verdict?.grade === g.grade && "ring-2 ring-accent",
                )}
              >
                {g.label} <span className="ml-1 text-xs text-muted">{g.key}</span>
              </button>
            ))}
          </div>

          <CardChat card={card} answer={answer} result={verdict?.grade} />
        </>
      )}
    </>
  );
}
