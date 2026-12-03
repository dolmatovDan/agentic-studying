import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api.ts";
import { useAgentStatus } from "@/lib/use-agent-job.ts";
import type { AgentJob, ReviewCard } from "../../lib/api.ts";
import type { Grade } from "../../schema/index.ts";
import { Markdown } from "./content/Markdown.tsx";

type Turn = { q: string; a?: string; error?: string; job?: AgentJob };

/**
 * «Спросить» по карточке повторения после ответа (задача ask-card). Переписка живёт только
 * в этом компоненте: при переходе к следующей карточке она пропадает, а недоделанный ответ
 * отменяется — его всё равно некому показать, и агент не тратит деньги впустую.
 */
export function CardChat({ card, answer, result }: { card: ReviewCard; answer: number | string; result?: Grade }) {
  const status = useAgentStatus();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const sources = useRef(new Set<EventSource>());
  const running = useRef(new Set<string>());

  useEffect(() => {
    const es = sources.current;
    const jobs = running.current;
    return () => {
      for (const s of es) s.close();
      for (const id of jobs) api.cancelJob(id).catch(() => {});
    };
  }, []);

  if (!status?.configured) return null;
  const busy = sending || turns.some((t) => t.job?.status === "running");

  const update = (i: number, patch: Partial<Turn>) =>
    setTurns((ts) => ts.map((t, k) => (k === i ? { ...t, ...patch } : t)));

  const finish = (i: number, job: AgentJob) => {
    running.current.delete(job.id);
    if (job.status === "done") update(i, { job, a: job.result?.trim() || "(пустой ответ)" });
    else update(i, { job, error: job.error ?? "задача отменена" });
  };

  const follow = (i: number, job: AgentJob) => {
    if (job.status !== "running") return finish(i, job);
    running.current.add(job.id);
    const es = new EventSource(`/api/agent/jobs/${job.id}/events`);
    sources.current.add(es);
    es.addEventListener("job", (e) => {
      const next = JSON.parse((e as MessageEvent<string>).data) as AgentJob;
      if (next.status === "running") return update(i, { job: next });
      es.close();
      sources.current.delete(es);
      finish(i, next);
    });
    es.addEventListener("event", (e) => {
      const ev = JSON.parse((e as MessageEvent<string>).data) as AgentJob["events"][number];
      setTurns((ts) =>
        ts.map((t, k) => (k === i && t.job ? { ...t, job: { ...t.job, events: [...t.job.events, ev] } } : t)),
      );
    });
  };

  const send = async () => {
    const q = text.trim();
    if (q.length < 2 || busy) return;
    const i = turns.length;
    const history = turns.flatMap((t) => (t.a ? [{ q: t.q, a: t.a }] : [])).slice(-6);
    setTurns((ts) => [...ts, { q }]);
    setText("");
    setSending(true);
    try {
      follow(i, await api.startJob({ kind: "ask-card", card: card.id, text: q, answer, result, history }));
    } catch (e) {
      update(i, { error: (e as Error).message });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="mt-5 border-t border-line pt-4">
      {turns.map((t, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: реплики только дописываются
        <div key={i} className="mb-4 min-w-0">
          <div className="text-[15px] font-medium [overflow-wrap:anywhere]">
            <span className="mr-2 text-accent">?</span>
            {t.q}
          </div>
          {t.a ? (
            <div className="mt-2 min-w-0 rounded-r-lg border-l-[3px] border-accent bg-accent-soft px-3.5 py-2.5 text-[14.5px] leading-relaxed [overflow-wrap:anywhere]">
              <Markdown>{t.a}</Markdown>
            </div>
          ) : t.error ? (
            <div className="mt-1.5 text-sm text-bad">Не получилось ответить ({t.error}). Спроси ещё раз.</div>
          ) : (
            <Thinking job={t.job} />
          )}
        </div>
      ))}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <textarea
          className="block min-h-[44px] w-full resize-y rounded-lg border-[1.5px] border-line bg-surface px-3.5 py-2 text-[15px] placeholder:text-muted/70 focus:border-accent focus:outline-none"
          rows={1}
          placeholder={turns.length ? "Ещё вопрос по карточке?" : "Почему так? Спроси агента про этот вопрос"}
          aria-label="Вопрос по карточке"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
        />
        <div className="mt-2 flex items-center gap-3 text-sm">
          <span className="flex-1 text-xs text-muted">Enter — спросить · ответ не сохраняется</span>
          <button
            type="submit"
            disabled={text.trim().length < 2 || busy}
            className="rounded-lg border border-line px-4 py-1.5 font-semibold hover:border-accent disabled:opacity-50"
          >
            {busy ? "Думаю…" : "Спросить"}
          </button>
        </div>
      </form>
    </div>
  );
}

function Thinking({ job }: { job?: AgentJob }) {
  const last = job && [...job.events].reverse().find((e) => e.type === "tool");
  return (
    <div className="mt-1.5 flex items-center gap-2 text-sm text-muted">
      <span className="size-2 animate-pulse rounded-full bg-accent" />
      Думаю…{last && <span className="truncate font-mono text-[12.5px]">{last.text}</span>}
    </div>
  );
}
