import { useEffect, useRef, useState } from "react";
import type { AgentJob } from "../../lib/api.ts";
import { cn } from "../lib/utils.ts";
import { Markdown } from "./content/Markdown.tsx";

const STATUS: Record<AgentJob["status"], string> = {
  running: "работает…",
  done: "готово",
  error: "ошибка",
  cancelled: "отменено",
};

function elapsed(job: AgentJob, now: number) {
  const end = job.finishedAt ? Date.parse(job.finishedAt) : now;
  const s = Math.max(0, Math.round((end - Date.parse(job.startedAt)) / 1000));
  return s < 60 ? `${s} с` : `${Math.floor(s / 60)} мин ${s % 60} с`;
}

/** Лог задачи агента: что делает сейчас, итоговый отчёт, стоимость. */
export function AgentJobPanel({
  job,
  onCancel,
  onDismiss,
}: {
  job: AgentJob;
  onCancel: () => void;
  onDismiss: () => void;
}) {
  const [now, setNow] = useState(Date.now());
  const [full, setFull] = useState(false);
  const log = useRef<HTMLOListElement>(null);
  const running = job.status === "running";

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: прокрутка при новых событиях
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [job.events.length]);

  const events = full ? job.events : job.events.slice(-12);

  return (
    <div className="min-w-0 max-w-full overflow-hidden rounded-xl border border-line bg-surface px-5 py-4 text-sm shadow-studio">
      <div className="flex items-center gap-3">
        <span
          className={cn(
            "size-2 rounded-full",
            running && "animate-pulse bg-accent",
            job.status === "done" && "bg-ok",
            job.status === "error" && "bg-bad",
            job.status === "cancelled" && "bg-muted",
          )}
        />
        <b className="font-semibold">{job.title}</b>
        <span className="text-muted">
          {STATUS[job.status]} · {elapsed(job, now)}
          {job.costUsd !== undefined && ` · ≈ $${job.costUsd.toFixed(2)}`}
        </span>
        <span className="flex-1" />
        {running ? (
          <button type="button" className="text-muted hover:text-text" onClick={onCancel}>
            Остановить
          </button>
        ) : (
          <button type="button" className="text-muted hover:text-text" onClick={onDismiss}>
            Скрыть
          </button>
        )}
      </div>

      {events.length > 0 && (
        <ol
          ref={log}
          className="mt-3 max-h-56 min-w-0 overflow-x-hidden overflow-y-auto rounded-lg bg-surface-2 px-3 py-2 font-mono text-[12.5px] leading-relaxed"
        >
          {!full && job.events.length > events.length && (
            <li>
              <button type="button" className="text-accent" onClick={() => setFull(true)}>
                … ещё {job.events.length - events.length}
              </button>
            </li>
          )}
          {events.map((e, i) => (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: лог только дописывается
              key={i}
              className={cn(
                "truncate",
                e.type === "tool" && "text-muted",
                e.type === "error" && "text-bad",
                e.type === "info" && "text-warn",
              )}
              title={e.text}
            >
              {e.type === "text" ? `💬 ${e.text.split("\n")[0]}` : shortPaths(e.text)}
            </li>
          ))}
        </ol>
      )}

      {job.error && <p className="mt-3 text-bad">{job.error}</p>}
      {job.result && !running && (
        <div className="mt-3 border-t border-line pt-3 text-[14.5px]">
          <Markdown>{job.result}</Markdown>
        </div>
      )}
    </div>
  );
}

/** Длинные временные пути в логе — короче: загрузки и tmp macOS. */
function shortPaths(text: string): string {
  return text
    .replace(/\/(?:private\/)?var\/folders\/[^\s]*?\/T\/agentic-studying-uploads\/[^/\s]+\//g, "загрузка/")
    .replace(/\/(?:private\/)?var\/folders\/[^\s]*?\/T\//g, "tmp/");
}
