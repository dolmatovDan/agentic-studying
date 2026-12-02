import { useState } from "react";
import { notifyCoursesChanged } from "@/lib/courses-events.ts";
import { useAgentJob, useAgentStatus } from "@/lib/use-agent-job.ts";
import { courseHref } from "@/lib/use-hash-route.ts";
import { AgentJobPanel } from "./AgentJobPanel.tsx";

/** Главная: новый курс по теме — план и первый шаг генерирует агент (/lesson). */
export function NewCourse() {
  const status = useAgentStatus();
  const [topic, setTopic] = useState("");
  const [goals, setGoals] = useState("");
  const agent = useAgentJob({ kinds: ["new-course"], onDone: () => notifyCoursesChanged() });

  const field =
    "block w-full rounded-lg border-[1.5px] border-line bg-surface px-3.5 py-2.5 text-[15px] focus:border-accent focus:outline-none";

  return (
    <div className="max-w-[720px]">
      <h1 className="text-[1.9rem] leading-tight font-[650]">Что хочешь изучить?</h1>
      <p className="mt-2 text-muted">
        Агент составит план курса по конспектам из vault (или по коду) и сгенерирует первый шаг. Обычно это несколько
        минут.
      </p>

      {status && !status.configured && (
        <p className="mt-6 rounded-xl border border-warn/40 bg-warn-soft px-5 py-4 text-sm">
          Агент выключен: {status.reason}. Пока можно так: <code className="font-mono">/lesson &lt;тема&gt;</code> в
          Claude Code.
        </p>
      )}

      {agent.job ? (
        <div className="mt-6 grid gap-3">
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
            agent.start({ kind: "new-course", topic: topic.trim(), goals: list.length ? list : undefined });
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
