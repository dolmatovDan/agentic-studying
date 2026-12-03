import { courseHref } from "@/lib/use-hash-route.ts";
import { cn } from "@/lib/utils.ts";
import type { Course, Progress, Subtopic } from "../../../schema/index.ts";
import { outlineStatus } from "./logic.ts";
import { IconButton } from "./ui.tsx";

export function Topbar({
  course,
  subtopic,
  stepId,
  stepTitle,
  generated,
  progress,
  outlineOpen,
  onToggleOutline,
  current,
}: {
  course: Course;
  subtopic: Subtopic;
  stepId: string;
  stepTitle: string;
  generated: ReadonlySet<string>;
  progress: Progress;
  outlineOpen: boolean;
  onToggleOutline: () => void;
  /** Насколько пройден текущий шаг, 0..1 (слайды + квиз). */
  current: number;
}) {
  const currentKey = `${subtopic.id}/${stepId}`;
  const stepNo = subtopic.steps.findIndex((s) => s.id === stepId) + 1;

  return (
    <header className="col-span-full flex items-center gap-4 border-b border-line bg-surface px-5 py-3">
      <IconButton title="Оглавление (O)" aria-pressed={outlineOpen} onClick={onToggleOutline}>
        ☰
      </IconButton>
      <nav aria-label="Где я" className="flex min-w-0 items-center gap-2 text-sm text-muted">
        <a href={courseHref(course.id)} className="shrink-0 hover:text-text">
          {course.title}
        </a>
        <span className="opacity-50">/</span>
        <span className="shrink-0">{subtopic.title}</span>
        <span className="opacity-50">/</span>
        <b className="truncate font-semibold text-text">
          Шаг {stepNo} · {stepTitle}
        </b>
      </nav>
      <div className="ml-auto flex max-w-[280px] flex-1 gap-1">
        {subtopic.steps.map((s, i) => {
          const status = outlineStatus(`${subtopic.id}/${s.id}`, currentKey, generated, progress);
          const pct = Math.round(Math.min(1, Math.max(0, current)) * 100);
          return (
            <i
              key={s.id}
              title={`Шаг ${i + 1}: ${status === "done" ? "пройден" : status === "now" ? `сейчас, ${pct}%` : "впереди"}`}
              className={cn("h-[5px] flex-1 rounded-[3px] bg-surface-2", status === "done" && "bg-accent")}
              style={
                status === "now"
                  ? {
                      background: `linear-gradient(90deg, var(--accent) ${pct}%, var(--surface-2) ${pct}%)`,
                    }
                  : undefined
              }
            />
          );
        })}
      </div>
    </header>
  );
}
