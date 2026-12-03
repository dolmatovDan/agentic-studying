import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api.ts";
import { useAgentJob, useAgentStatus } from "@/lib/use-agent-job.ts";
import { useFetch } from "@/lib/use-fetch.ts";
import { lecturesHref } from "@/lib/use-hash-route.ts";
import { cn } from "@/lib/utils.ts";
import type { ReviewCard } from "../../lib/api.ts";
import type { Grade } from "../../schema/index.ts";
import { useTitle } from "../lib/use-title.ts";
import { Markdown } from "./content/Markdown.tsx";
import { ErrorBox } from "./ErrorBox.tsx";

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
        {last && <span>прошлый: {last.days <= 1 ? "вернётся завтра" : `вернётся через ${last.days} дн.`}</span>}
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

  const submit = async (answer: number | string, grade?: Grade) => {
    setSending(true);
    setError(undefined);
    try {
      return await api.answerReview({ card: card.id, answer, grade });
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

type Submit = (answer: number | string, grade?: Grade) => Promise<{ result: Grade; days: number } | undefined>;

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
  const [res, setRes] = useState<{ result: Grade; days: number }>();
  const next = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (res) next.current?.focus();
  }, [res]);

  return (
    <>
      <div className="mt-4 grid gap-2">
        {q.options.map((o, i) => (
          <button
            // biome-ignore lint/suspicious/noArrayIndexKey: варианты не переупорядочиваются
            key={i}
            type="button"
            disabled={sending || res !== undefined}
            onClick={async () => {
              setChosen(i);
              const r = await submit(i);
              if (r) setRes(r);
            }}
            className={cn(
              "rounded-lg border border-line px-4 py-2.5 text-left text-[15px] hover:border-accent disabled:hover:border-line",
              res && i === q.answer && "border-ok bg-ok-soft disabled:hover:border-ok",
              res && i === chosen && i !== q.answer && "border-bad bg-bad-soft disabled:hover:border-bad",
            )}
          >
            <Markdown>{o}</Markdown>
          </button>
        ))}
      </div>
      {res && (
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
  const [shown, setShown] = useState(false);
  const check = useAgentJob({ kinds: ["check"] });
  const verdict = check.job?.status === "done" && check.job.result ? parseCheck(check.job.result) : undefined;
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => input.current?.focus(), []);

  const grade = async (g: Grade) => {
    const r = await submit(text.trim() || "(без ответа)", g);
    if (r) onNext(r.result, r.days);
  };

  // 1/2/3 — оценка после показа ответа.
  useEffect(() => {
    if (!shown) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement || e.metaKey || e.ctrlKey) return;
      const g = GRADES.find((x) => x.key === e.key);
      if (g) grade(g.grade);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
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
            setShown(true);
          }
        }}
        className="mt-4 block min-h-[96px] w-full resize-y rounded-lg border-[1.5px] border-line bg-surface px-3.5 py-2.5 text-[15px] focus:border-accent focus:outline-none disabled:opacity-80"
      />
      {!shown ? (
        <div className="mt-3 flex items-center gap-3">
          <button
            type="button"
            onClick={() => setShown(true)}
            className="rounded-lg bg-accent px-4 py-2 font-semibold text-white"
          >
            Показать ответ
          </button>
          <span className="text-xs text-muted">⌘+Enter</span>
        </div>
      ) : (
        <>
          <div className="mt-4 rounded-r-lg border-l-[3px] border-ok bg-ok-soft px-4 py-3 text-[15px]">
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
        </>
      )}
    </>
  );
}
