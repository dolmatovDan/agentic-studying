import { type RefObject, useEffect, useState } from "react";
import { api } from "@/lib/api.ts";
import { type useAgentJob, useAgentStatus } from "@/lib/use-agent-job.ts";
import type { AgentJob } from "../../../lib/api.ts";
import type { Progress, Step } from "../../../schema/index.ts";
import { AddCard, CardMark } from "../CardMark.tsx";
import { Markdown } from "../content/Markdown.tsx";
import type { Quote as QuoteData } from "./SelectionAsk.tsx";

/**
 * Вопросы по текущему слайду: прошлые вопросы с ответами и поле «Спросить».
 * С агентом ответ приходит сразу (задача ask), без агента вопрос ждёт /review.
 */
export function SlideQuestions({
  courseId,
  step,
  slide,
  progress,
  onProgress,
  agent,
  onClose,
  inputRef,
  quote,
  onClearQuote,
  listRef,
}: {
  courseId: string;
  step: Step;
  slide: number;
  progress: Progress;
  onProgress: (p: Progress) => void;
  /** Задача-ответ живёт в плеере: панель можно закрыть, пока агент думает. */
  agent: ReturnType<typeof useAgentJob>;
  onClose: () => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  /** Выделенный на слайде фрагмент, к которому относится вопрос. */
  quote?: QuoteData;
  onClearQuote: () => void;
  /** Список вопросов и ответов: из него тоже можно цитировать. */
  listRef: RefObject<HTMLDivElement | null>;
}) {
  const key = `${step.subtopic}/${step.id}`;
  const status = useAgentStatus();
  const refresh = async () => onProgress((await api.course(courseId)).progress);
  const [text, setText] = useState("");
  // Картинки к вопросу: Cmd+V скриншота или перетаскивание; загружаются сразу.
  const [images, setImages] = useState<string[]>([]);
  const [uploading, setUploading] = useState(0);
  const addImages = async (files: File[]) => {
    const imgs = files.filter((f) => f.type.startsWith("image/")).slice(0, 4 - images.length);
    if (!imgs.length) return false;
    setError(undefined);
    setUploading((n) => n + imgs.length);
    for (const f of imgs) {
      try {
        const { name } = await api.uploadImage(courseId, f);
        setImages((cur) => [...cur, name].slice(0, 4));
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setUploading((n) => n - 1);
      }
    }
    return true;
  };
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();

  const items = progress.questions
    .map((q, index) => ({ q, index }))
    .filter(({ q }) => q.step === key && q.slide === slide);
  const busy = agent.running || sending || uploading > 0;

  const send = async () => {
    const t = text.trim() || (images.length ? "Что здесь происходит?" : "");
    const imgs = images.length ? images : undefined;
    if (!t || busy) return;
    setSending(true);
    setError(undefined);
    try {
      if (status?.configured) {
        await agent.start({
          kind: "ask",
          course: courseId,
          step: key,
          slide,
          text: t,
          quote: quote?.text,
          quoteFrom: quote?.from,
          quoteContext: quote && {
            before: quote.before,
            after: quote.after,
            lines: quote.lines,
            block: quote.block,
            blocks: quote.blocks,
            question: quote.question,
          },
          images: imgs,
        });
        await refresh(); // вопрос уже записан сервером — показываем его сразу
      } else {
        onProgress(await api.askQuestion(courseId, { step: key, slide, text: t, quote: quote?.text, images: imgs }));
      }
      setText("");
      setImages([]);
      onClearQuote();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  };

  useEffect(() => setError(agent.error), [agent.error]);

  // Ответ мог прийти, пока панель была закрыта (или через /review) — перечитываем прогресс.
  const unanswered = items.some(({ q }) => !q.answer);
  // biome-ignore lint/correctness/useExhaustiveDependencies: только при открытии панели и смене слайда
  useEffect(() => {
    if (unanswered && !agent.running) refresh().catch(() => {});
  }, [slide]);

  // Новый вопрос или ответ — прокрутка к началу последнего вопроса.
  const lastAnswer = items.at(-1)?.q.answer;
  // biome-ignore lint/correctness/useExhaustiveDependencies: прокрутка при новых вопросах и ответах
  useEffect(() => {
    const last = listRef.current?.lastElementChild as HTMLElement | null | undefined;
    if (last) listRef.current?.scrollTo({ top: last.offsetTop - 16, behavior: "smooth" });
  }, [items.length, lastAnswer, slide]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div
        ref={listRef}
        className="relative grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] content-start gap-5 overflow-x-hidden overflow-y-auto px-5 py-4"
      >
        {items.length === 0 && (
          <p className="text-sm leading-relaxed text-muted">
            Вопросов по слайду {slide + 1} пока нет. Спроси, что непонятно — ответ появится здесь.
          </p>
        )}
        {items.map(({ q, index }) => (
          <div key={q.at + q.text} data-question={index} className="min-w-0">
            {q.quote && <Quote text={q.quote} />}
            {q.images && q.images.length > 0 && <Thumbs course={courseId} names={q.images} />}
            <div className="text-[15px] font-medium [overflow-wrap:anywhere]">
              <span className="mr-2 text-accent">?</span>
              {q.text}
            </div>
            {q.answer ? (
              <>
                <div className="mt-2 rounded-r-lg border-l-[3px] border-accent bg-accent-soft min-w-0 px-3.5 py-2.5 text-[14.5px] leading-relaxed [overflow-wrap:anywhere]">
                  <Markdown>{q.answer}</Markdown>
                </div>
                {q.card ? (
                  <CardMark courseId={courseId} card={q.card} onProgress={onProgress} />
                ) : (
                  <AddCard courseId={courseId} question={index} onProgress={onProgress} />
                )}
              </>
            ) : (
              <Pending job={agent.job?.question === index ? agent.job : undefined} configured={!!status?.configured} />
            )}
          </div>
        ))}
      </div>
      {
        <form
          className="border-t border-line px-5 py-3.5"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          {quote && <Quote text={quote.text} onRemove={onClearQuote} />}
          {(images.length > 0 || uploading > 0) && (
            <Thumbs
              course={courseId}
              names={images}
              pending={uploading}
              onRemove={(n) => setImages((cur) => cur.filter((x) => x !== n))}
            />
          )}
          <textarea
            ref={inputRef}
            className="block min-h-[64px] w-full resize-y rounded-lg border-[1.5px] border-line bg-surface px-3.5 py-2.5 text-[15px] placeholder:text-muted/70 focus:border-accent focus:outline-none"
            placeholder={
              quote
                ? `Что непонятно в этом ${quote.from === "answer" ? "ответе" : "фрагменте"}?`
                : "Что непонятно на этом слайде?"
            }
            aria-label="Вопрос по слайду"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onPaste={(e) => {
              const files = [...e.clipboardData.files];
              if (files.some((f) => f.type.startsWith("image/"))) {
                e.preventDefault();
                addImages(files);
              }
            }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              const files = [...e.dataTransfer.files];
              if (files.length) {
                e.preventDefault();
                addImages(files);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              } else if (e.key === "Escape") {
                e.preventDefault();
                onClose();
              }
            }}
          />
          <div className="mt-2 flex items-center gap-3 text-sm">
            <span className="flex-1 text-xs text-muted">
              {status?.configured
                ? "Enter — спросить · ⌘V — скриншот"
                : "Агент не подключён — ответ появится после разбора с навыком review"}
            </span>
            {error && <span className="text-bad">{error}</span>}
            <button
              type="submit"
              disabled={(!text.trim() && images.length === 0) || busy}
              className="rounded-lg bg-accent px-4 py-1.5 font-semibold text-white hover:opacity-90 disabled:opacity-50"
            >
              {busy ? "Думаю…" : status?.configured ? "Спросить" : "Сохранить вопрос"}
            </button>
          </div>
        </form>
      }
    </div>
  );
}

function Pending({ job, configured }: { job: AgentJob | undefined; configured: boolean }) {
  if (job?.status === "running") {
    const last = [...job.events].reverse().find((e) => e.type === "tool");
    return (
      <div className="mt-1.5 flex items-center gap-2 text-sm text-muted">
        <span className="size-2 animate-pulse rounded-full bg-accent" />
        Думаю…{last && <span className="truncate font-mono text-[12.5px]">{last.text}</span>}
      </div>
    );
  }
  if (job?.status === "error") {
    return <div className="mt-1.5 text-sm text-bad">Не получилось ответить ({job.error}). Спроси ещё раз.</div>;
  }
  return (
    <div className="mt-1.5 text-sm text-warn">
      ●{" "}
      {configured
        ? "Ответ не пришёл — спроси ещё раз или нажми «Ответить сейчас» в разборе квиза"
        : "Ответа пока нет — агент не подключён, ответ появится после разбора с навыком review"}
    </div>
  );
}

/** Цитата со слайда: над вопросом в списке и в форме (с крестиком). */
function Quote({ text, onRemove }: { text: string; onRemove?: () => void }) {
  return (
    <div className="mb-2 flex items-start gap-2 rounded-r-lg border-l-[3px] border-line bg-surface-2 px-3 py-2 text-[13px] text-muted">
      <span className="line-clamp-4 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{text}</span>
      {onRemove && (
        <button type="button" onClick={onRemove} aria-label="Убрать цитату" className="hover:text-text">
          ✕
        </button>
      )}
    </div>
  );
}

/** Миниатюры картинок вопроса; клик открывает картинку целиком. */
function Thumbs({
  course,
  names,
  pending = 0,
  onRemove,
}: {
  course: string;
  names: string[];
  pending?: number;
  onRemove?: (name: string) => void;
}) {
  return (
    <div className="mb-2 flex flex-wrap gap-2">
      {names.map((n) => (
        <div key={n} className="relative">
          <a href={api.imageUrl(course, n)} target="_blank" rel="noreferrer">
            <img
              src={api.imageUrl(course, n)}
              alt="Картинка к вопросу"
              className="h-16 max-w-[140px] rounded-md border border-line object-cover hover:border-accent"
            />
          </a>
          {onRemove && (
            <button
              type="button"
              onClick={() => onRemove(n)}
              aria-label="Убрать картинку"
              className="absolute -top-1.5 -right-1.5 grid size-5 place-items-center rounded-full bg-surface-2 text-[11px] text-muted shadow-studio hover:text-text"
            >
              ✕
            </button>
          )}
        </div>
      ))}
      {Array.from({ length: pending }, (_, i) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: заглушки загрузки без идентичности
          key={i}
          className="grid h-16 w-24 place-items-center rounded-md border border-dashed border-line text-xs text-muted"
        >
          …
        </div>
      ))}
    </div>
  );
}
