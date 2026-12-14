import { useState } from "react";
import { api } from "@/lib/api.ts";
import { notifyCoursesChanged } from "@/lib/courses-events.ts";
import { useAgentJob, useAgentStatus } from "@/lib/use-agent-job.ts";
import { useFetch } from "@/lib/use-fetch.ts";
import { courseHref, reviewHref } from "@/lib/use-hash-route.ts";
import { useTitle } from "../lib/use-title.ts";
import { AgentJobPanel } from "./AgentJobPanel.tsx";
import { emptyMaterials, MaterialsInput, toMaterials } from "./MaterialsInput.tsx";

/** Главная: новый курс по теме — план и первый шаг генерирует агент (/lesson). */
export function NewCourse() {
  useTitle("Новый курс");
  const status = useAgentStatus();
  const [topic, setTopic] = useState("");
  const [goals, setGoals] = useState("");
  const [materials, setMaterials] = useState(emptyMaterials);
  const agent = useAgentJob({ kinds: ["new-course"], onDone: () => notifyCoursesChanged() });

  const field =
    "block w-full rounded-lg border-[1.5px] border-line bg-surface px-3.5 py-2.5 text-[15px] focus:border-accent focus:outline-none";

  return (
    <div className="max-w-[720px]">
      <ReviewBanner />
      <h1 className="text-[1.9rem] leading-tight font-[650]">Что хочешь изучить?</h1>
      <p className="mt-2 text-muted">
        Агент составит план курса по конспектам из vault (или по коду) и сгенерирует первый шаг. Обычно это несколько
        минут.
      </p>

      {status && !status.configured && (
        <p className="mt-6 rounded-xl border border-warn/40 bg-warn-soft px-5 py-4 text-sm">
          Агент выключен. {status.reason}. Вручную можно попросить агента выполнить{" "}
          <code className="font-mono">skills/lesson/SKILL.md</code> для нужной темы.
        </p>
      )}

      {agent.job ? (
        <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-3">
          <AgentJobPanel job={agent.job} onCancel={agent.cancel} onDismiss={agent.dismiss} />
          {agent.job.status === "done" && agent.job.course && (
            <a href={courseHref(agent.job.course)} className="font-semibold text-accent">
              Открыть курс →
            </a>
          )}
        </div>
      ) : (
        <form
          className="mt-6 grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            const list = goals
              .split("\n")
              .map((g) => g.trim())
              .filter((g) => g.length >= 2);
            agent.start({
              kind: "new-course",
              topic: topic.trim(),
              goals: list.length ? list : undefined,
              materials: toMaterials(materials),
            });
            setMaterials(emptyMaterials);
          }}
        >
          <label className="grid gap-1.5 text-sm font-medium">
            Тема
            <input
              className={field}
              placeholder="Например: TCP изнутри, или «урок по коду ~/code/project: как устроена авторизация»"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
            />
          </label>
          <label className="grid gap-1.5 text-sm font-medium">
            Что хочу уметь в итоге <span className="font-normal text-muted">— по строке на цель, можно пусто</span>
            <textarea
              className={`${field} min-h-24 resize-y`}
              placeholder={"объяснить, зачем нужен 3-way handshake\nпонимать, откуда берётся TIME_WAIT"}
              value={goals}
              onChange={(e) => setGoals(e.target.value)}
            />
          </label>
          <MaterialsInput value={materials} onChange={setMaterials} />
          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={!status?.configured || topic.trim().length < 2}
              className="rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50"
            >
              Создать курс
            </button>
            {agent.error && <span className="text-sm text-bad">{agent.error}</span>}
          </div>
        </form>
      )}
    </div>
  );
}

/** «Сегодня повторить: N» — вход в общую сессию повторения. */
function ReviewBanner() {
  const [state] = useFetch(api.review, []);
  if (state.status !== "ok" || state.data.total === 0) return null;
  const { total, courses, lectures } = state.data;
  const parts = [courses && `из курсов ${courses}`, lectures && `по лекциям ${lectures}`].filter(Boolean).join(", ");
  return (
    <a
      href={reviewHref()}
      className="mb-8 flex items-center gap-4 rounded-xl border border-accent/40 bg-accent-soft px-5 py-4 hover:border-accent"
    >
      <div className="flex-1">
        <div className="text-[15px] font-semibold">Сегодня повторить: {total}</div>
        <div className="mt-0.5 text-sm text-muted">
          {parts} · ~{Math.max(1, Math.round(total * 0.5))} мин
        </div>
      </div>
      <span className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white">Начать</span>
    </a>
  );
}
