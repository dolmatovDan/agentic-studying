import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button.tsx";
import { api } from "@/lib/api.ts";
import { onCoursesChanged, onReviewChanged } from "@/lib/courses-events.ts";
import { useFetch } from "@/lib/use-fetch.ts";
import { courseHref, homeHref, lecturesHref, reviewHref, statsHref } from "@/lib/use-hash-route.ts";
import { cn } from "@/lib/utils.ts";
import { ErrorBox } from "./ErrorBox.tsx";

export type Section = "stats" | "review" | "lectures";

export function CourseList({ activeId, section }: { activeId: string | undefined; section?: Section }) {
  const [state, reload] = useFetch(api.courses, []);
  const [due, reloadDue] = useFetch(api.review, []);
  useEffect(() => onCoursesChanged(reload), [reload]);
  // Тихо, без «загрузки»: перечитываем только число.
  useEffect(() => onReviewChanged(() => reloadDue()), [reloadDue]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: счётчик обновляется при смене раздела
  useEffect(() => reloadDue(), [section]);
  // Пока счётчик перечитывается, показываем прежнее число, а не пустоту.
  const lastDue = useRef(0);
  if (due.status === "ok") lastDue.current = due.data.total;
  const dueCount = lastDue.current;

  const nav = (href: string, label: string, active: boolean, badge?: number) => (
    <a
      href={href}
      className={cn(
        "flex items-center rounded-lg px-2 py-1.5 text-sm font-medium text-muted hover:bg-surface-2 hover:text-text",
        active && "bg-accent-soft text-text hover:bg-accent-soft",
      )}
    >
      <span className="flex-1">{label}</span>
      {badge ? <span className="rounded-full bg-accent px-2 text-xs text-white">{badge}</span> : null}
    </a>
  );

  return (
    <div>
      <nav className="mb-5 grid gap-0.5 border-b border-line pb-4">
        {nav(reviewHref(), "Повторение", section === "review", dueCount)}
        {nav(lecturesHref(), "Лекции", section === "lectures")}
        {nav(statsHref(), "Статистика", section === "stats")}
      </nav>
      <div className="mb-4 flex items-center justify-between">
        <h3 className="text-[15px] font-semibold">Курсы</h3>
        <Button variant="ghost" size="xs" className="text-muted" onClick={reload}>
          Обновить
        </Button>
      </div>

      {state.status === "loading" && <p className="text-sm text-muted">Загрузка…</p>}
      {state.status === "error" && <ErrorBox error={state.error} />}
      {state.status === "ok" && (
        <>
          {state.data.courses.length === 0 && <p className="text-sm text-muted">Курсов нет. Проверьте LEARNING_DIR.</p>}
          <a href={homeHref()} className="mb-2 block rounded-lg p-2 text-sm font-medium text-accent hover:bg-surface-2">
            + Новый курс
          </a>
          <ul className="grid gap-1">
            {state.data.courses.map((c) => (
              <li key={c.id}>
                <a
                  href={courseHref(c.id)}
                  className={cn(
                    "block rounded-lg p-2 text-sm leading-snug hover:bg-surface-2",
                    c.id === activeId && "bg-accent-soft hover:bg-accent-soft",
                  )}
                >
                  <div className="font-medium">{c.title}</div>
                  <div className="mt-0.5 text-[13px] text-muted">
                    сгенерировано {c.generated} из {c.planned}
                  </div>
                  <Meter value={c.generated} max={c.planned} />
                </a>
              </li>
            ))}
          </ul>
          {state.data.invalid.map((c) => (
            <div key={c.id} className="mt-3">
              <ErrorBox error={new Error(`${c.id}: course.json не прошёл схему`)} />
            </div>
          ))}
        </>
      )}
    </div>
  );
}

function Meter({ value, max }: { value: number; max: number }) {
  return (
    <div className="mt-1.5 flex gap-1">
      {Array.from({ length: max }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: отрезки шкалы не переупорядочиваются
        <span key={i} className={cn("h-1 flex-1 rounded-sm", i < value ? "bg-accent" : "bg-line")} />
      ))}
    </div>
  );
}
