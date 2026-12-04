import { useState } from "react";
import { api } from "../../lib/api.ts";
import { notifyCoursesChanged } from "../../lib/courses-events.ts";
import { useAgentJob, useAgentStatus } from "../../lib/use-agent-job.ts";
import { stepHref } from "../../lib/use-hash-route.ts";
import { AgentJobPanel } from "../AgentJobPanel.tsx";
import { emptyMaterials, MaterialsInput, toMaterials } from "../MaterialsInput.tsx";
import { nextPlannedStep, type StepRef, stepKey } from "../player/logic.ts";

/** «Добавить шаг после этого»: агент вставляет шаг в план сразу за текущим и генерирует его. */
export function AddStepAfter({
  courseId,
  after,
  onAdded,
}: {
  courseId: string;
  after: StepRef;
  /** Шаг готов: план курса перечитывает себя. Без него показываем ссылку на новый шаг. */
  onAdded?: () => void;
}) {
  const status = useAgentStatus();
  const [topic, setTopic] = useState("");
  const [materials, setMaterials] = useState(emptyMaterials);
  const [ready, setReady] = useState<{ href: string; title: string }>();
  const agent = useAgentJob({
    course: courseId,
    kinds: ["insert-step"],
    onDone: async (job) => {
      notifyCoursesChanged();
      if (job.status !== "done") return;
      if (onAdded) return onAdded();
      setTopic("");
      setMaterials(emptyMaterials);
      const { course, generated } = await api.course(courseId);
      const next = nextPlannedStep(course, generated, after);
      if (!next?.generated) return;
      const outline = course.subtopics
        .find((s) => s.id === next.ref.subtopic)
        ?.steps.find((s) => s.id === next.ref.step);
      setReady({ href: stepHref(courseId, next.ref.subtopic, next.ref.step), title: outline?.title ?? "новый шаг" });
    },
  });
  if (!status?.configured) return null;

  return (
    <div>
      {agent.job && <AgentJobPanel job={agent.job} onCancel={agent.cancel} onDismiss={agent.dismiss} />}
      {ready && !agent.running && (
        <a href={ready.href} className="my-3 inline-block font-semibold text-accent hover:underline">
          Открыть «{ready.title}» →
        </a>
      )}
      {!agent.job && (
        <form
          className="grid gap-2 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            setReady(undefined);
            agent.start({
              kind: "insert-step",
              course: courseId,
              after: stepKey(after),
              topic: topic.trim(),
              materials: toMaterials(materials),
            });
          }}
        >
          <div className="flex gap-2">
            <input
              aria-label="О чём новый шаг"
              className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 py-2 text-[15px] focus:border-accent focus:outline-none"
              placeholder="Например: ещё раз Pin, с примерами"
              maxLength={500}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
            />
            <button
              type="submit"
              disabled={topic.trim().length < 2}
              className="rounded-lg border border-line bg-surface px-4 py-2 font-medium hover:bg-surface-2 disabled:opacity-50"
            >
              Добавить шаг
            </button>
          </div>
          <MaterialsInput value={materials} onChange={setMaterials} compact />
        </form>
      )}
      {agent.error && <p className="mt-2 text-sm text-bad">{agent.error}</p>}
    </div>
  );
}
