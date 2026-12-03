import { useState } from "react";
import type { Progress } from "../../schema/index.ts";
import { api } from "../lib/api.ts";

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
      <button
        type="button"
        onClick={remove}
        disabled={state === "removing"}
        className="cursor-pointer underline-offset-2 hover:text-text hover:underline disabled:opacity-50"
      >
        {state === "removing" ? "убираю…" : "убрать"}
      </button>
      {state === "error" && <span className="text-bad">не получилось</span>}
    </div>
  );
}
