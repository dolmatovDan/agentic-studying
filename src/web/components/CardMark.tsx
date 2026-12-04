import { useState } from "react";
import type { Progress } from "../../schema/index.ts";
import { api } from "../lib/api.ts";
import { notifyReviewChanged } from "../lib/courses-events.ts";
import { useAgentStatus } from "../lib/use-agent-job.ts";

const linkClass = "cursor-pointer underline-offset-2 hover:text-text hover:underline disabled:opacity-50";

/**
 * Пометка «↺ в повторении» под ответом агента: из вопроса (или пробела в объяснении) сделана
 * карточка повторения. «убрать» удаляет карточку и её место в очереди.
 */
export function CardMark({
  courseId,
  card,
  label = "↺ в повторении",
  onProgress,
}: {
  courseId: string;
  card: string;
  label?: string;
  onProgress: (p: Progress) => void;
}) {
  const [state, setState] = useState<"idle" | "removing" | "error">("idle");
  const remove = async () => {
    setState("removing");
    try {
      onProgress(await api.deleteCard(courseId, card));
    } catch {
      setState("error");
    }
  };
  return (
    <div className="mt-1.5 flex items-center gap-2 text-xs text-muted">
      <span title="Через день вопрос на понимание вернётся в «Повторении»">{label}</span>
      <span aria-hidden>·</span>
      <button type="button" onClick={remove} disabled={state === "removing"} className={linkClass}>
        {state === "removing" ? "убираю…" : "убрать"}
      </button>
      {state === "error" && <span className="text-bad">не получилось</span>}
    </div>
  );
}

/** «+ в повторение» под ответом на вопрос: агент делает из него карточку только по нажатию. */
export function AddCard({
  courseId,
  question,
  onProgress,
}: {
  courseId: string;
  /** Индекс вопроса в progress.questions. */
  question: number;
  onProgress: (p: Progress) => void;
}) {
  const status = useAgentStatus();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  if (!status?.configured) return null;

  const add = async () => {
    setBusy(true);
    setError(undefined);
    try {
      let job = await api.startJob({ kind: "card", course: courseId, question });
      while (job.status === "running") {
        await new Promise((r) => setTimeout(r, 1000));
        job = await api.agentJob(job.id);
      }
      if (job.status !== "done") throw new Error(job.error ?? "не получилось");
      onProgress((await api.course(courseId)).progress);
      notifyReviewChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-1.5 flex items-center gap-2 text-xs text-muted">
      <button
        type="button"
        onClick={add}
        disabled={busy}
        title="Агент сделает из вопроса карточку, завтра она придёт в «Повторении»"
        className={linkClass}
      >
        {busy ? "делаю карточку…" : "+ в повторение"}
      </button>
      {error && <span className="text-bad">{error}</span>}
    </div>
  );
}
