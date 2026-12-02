import { useEffect } from "react";
import { Button } from "@/components/ui/button.tsx";
import { api } from "@/lib/api.ts";
import { onCoursesChanged } from "@/lib/courses-events.ts";
import { useFetch } from "@/lib/use-fetch.ts";
import { courseHref, homeHref, statsHref } from "@/lib/use-hash-route.ts";
import { cn } from "@/lib/utils.ts";
import { ErrorBox } from "./ErrorBox.tsx";

export function CourseList({ activeId, statsActive }: { activeId: string | undefined; statsActive?: boolean }) {
  const [state, reload] = useFetch(api.courses, []);
  useEffect(() => onCoursesChanged(reload), [reload]);

  return (
    <div>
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
          <div className="mb-2 flex items-center gap-1">
            <a href={homeHref()} className="flex-1 rounded-lg p-2 text-sm font-medium text-accent hover:bg-surface-2">
              + Новый курс
            </a>
            <a
              href={statsHref()}
              className={cn(
                "rounded-lg p-2 text-sm font-medium text-muted hover:bg-surface-2 hover:text-text",
                statsActive && "bg-accent-soft text-text hover:bg-accent-soft",
              )}
            >
              Статистика
            </a>
          </div>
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
