import { stepHref } from "@/lib/use-hash-route.ts";
import { cn } from "@/lib/utils.ts";
import type { Course, Progress, Subtopic } from "../../../schema/index.ts";
import { dueReviews, localToday, type OutlineStatus, outlineStatus, plural } from "./logic.ts";

export function Outline({
  open,
  course,
  subtopic,
  stepId,
  estMinutes,
  generated,
  progress,
  slide,
  slideCount,
  inQuiz,
}: {
  open: boolean;
  course: Course;
  subtopic: Subtopic;
  stepId: string;
  estMinutes: number;
  generated: ReadonlySet<string>;
  progress: Progress;
  slide: number;
  slideCount: number;
  inQuiz: boolean;
}) {
  const currentKey = `${subtopic.id}/${stepId}`;
  const n = subtopic.steps.length;
  const review = dueReviews(course, progress, localToday());

  return (
    <aside
      inert={!open}
      aria-label="Оглавление подтемы"
      className={cn(
        "min-h-0 overflow-x-hidden overflow-y-auto border-r border-line bg-surface py-5 transition-opacity duration-200",
        !open && "pointer-events-none opacity-0",
      )}
    >
      {/* Фиксированная ширина: при сворачивании колонка сужается, а текст не переносится. */}
      <div className="w-[268px] pr-2 pl-4">
        <h3 className="mb-1 text-[15px] leading-snug font-[650]">{subtopic.title}</h3>
        <div className="mb-[18px] text-[13px] text-muted">
          {course.title} · {n} {plural(n, ["шаг", "шага", "шагов"])} · этот ~{estMinutes} мин
        </div>
        <ol className="grid gap-1">
          {subtopic.steps.map((s, i) => {
            const key = `${subtopic.id}/${s.id}`;
            const status = outlineStatus(key, currentKey, generated, progress);
            const row = (
              <>
                <StepBadge status={status} n={i + 1} />
                <span>{s.title}</span>
                {status === "now" && <SlidesMini slide={slide} count={slideCount} inQuiz={inQuiz} />}
              </>
            );
            const cls =
              "grid grid-cols-[26px_minmax(0,1fr)] items-start gap-2.5 rounded-lg px-3 py-2.5 text-sm leading-[1.4]";
            return (
              <li key={s.id}>
                {status === "done" || status === "open" ? (
                  <a href={stepHref(course.id, subtopic.id, s.id)} className={cn(cls, "hover:bg-surface-2")}>
                    {row}
                  </a>
                ) : (
                  <div
                    aria-current={status === "now" ? "step" : undefined}
                    title={status === "locked" ? "Шаг ещё не сгенерирован" : undefined}
                    className={cn(cls, status === "now" && "bg-accent-soft", status === "locked" && "text-muted")}
                  >
                    {row}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
        {review.count > 0 && (
          <div className="mt-[22px] rounded-xl bg-warn-soft p-3 text-[13px] leading-[1.45]">
            <b className="text-warn">Повторение:</b> {review.count}{" "}
            {plural(review.count, ["вопрос", "вопроса", "вопросов"])}
            {review.steps.length > 0 && <> из {review.steps.map((t) => `«${t}»`).join(", ")}</>}{" "}
            {review.count === 1 ? "ждёт" : "ждут"} повторения.
          </div>
        )}
      </div>
    </aside>
  );
}

function StepBadge({ status, n }: { status: OutlineStatus; n: number }) {
  return (
    <span
      className={cn(
        "grid size-[22px] place-items-center rounded-full bg-surface-2 text-xs font-semibold text-muted",
        status === "done" && "bg-ok-soft text-ok",
        status === "now" && "bg-accent text-white",
      )}
    >
      {status === "done" ? "✓" : n}
    </span>
  );
}

/** Мини-прогресс слайдов текущего шага: отрезок на слайд и последний — на квиз. */
function SlidesMini({ slide, count, inQuiz }: { slide: number; count: number; inQuiz: boolean }) {
  return (
    <div className="col-start-2 mt-1.5 flex gap-1" aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: отрезки шкалы не переупорядочиваются
          key={i}
          className={cn("h-1 max-w-[18px] min-w-0 flex-1 rounded-xs bg-line", (inQuiz || i <= slide) && "bg-accent")}
        />
      ))}
      <span title="Квиз" className={cn("h-1 max-w-[18px] min-w-0 flex-1 rounded-xs bg-line", inQuiz && "bg-accent")} />
    </div>
  );
}
