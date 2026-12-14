import { api } from "@/lib/api.ts";
import { useAgentJob, useAgentStatus } from "@/lib/use-agent-job.ts";
import { useFetch } from "@/lib/use-fetch.ts";
import { reviewHref } from "@/lib/use-hash-route.ts";
import { cn } from "@/lib/utils.ts";
import { useTitle } from "../lib/use-title.ts";
import { AgentJobPanel } from "./AgentJobPanel.tsx";
import { ErrorBox } from "./ErrorBox.tsx";

const obsidianHref = (path: string) => `obsidian://open?path=${encodeURIComponent(path)}`;

/** Конспекты из vault/lectures: по кнопке агент делает к лекции вопросы для повторения. */
export function LecturesPage() {
  const [state, reload] = useFetch(api.lectures, []);
  useTitle("Лекции");
  const status = useAgentStatus();
  const agent = useAgentJob({ kinds: ["lecture-cards"], onDone: () => reload() });

  if (state.status === "loading") return <p className="text-muted">Загрузка…</p>;
  if (state.status === "error") return <ErrorBox error={state.error} />;
  const { courses } = state.data;
  const runningKey = agent.running ? agent.job?.title.replace(/^Вопросы по лекции /, "") : undefined;

  return (
    <div className="max-w-[900px]">
      <h1 className="text-[1.9rem] leading-tight font-[650]">Лекции</h1>
      <p className="mt-2 text-muted">
        Конспекты из <code className="font-mono text-[13px]">lectures/</code>. Когда конспект готов, сделай по нему
        вопросы — они попадут в{" "}
        <a href={reviewHref()} className="text-accent">
          повторение
        </a>{" "}
        (до 10 новых в день). Сами конспекты не меняются.
      </p>
      {status && !status.configured && (
        <p className="mt-4 rounded-xl border border-warn/40 bg-warn-soft px-5 py-3 text-sm">
          Агент выключен: {status.reason}.
        </p>
      )}
      {agent.job && agent.job.status !== "done" && (
        <div className="mt-5">
          <AgentJobPanel job={agent.job} onCancel={agent.cancel} onDismiss={agent.dismiss} />
        </div>
      )}
      {agent.error && <p className="mt-3 text-sm text-bad">{agent.error}</p>}
      {courses.length === 0 && (
        <p className="mt-6 text-muted">
          Чтобы добавить конспект, положи файл lectures/math/01-vectors.md рядом с папкой курсов.
        </p>
      )}

      {courses.map((c) => (
        <section key={c.id} className="mt-7 rounded-xl bg-surface p-5 shadow-studio">
          <h3 className="mb-3 text-[15px] font-[650]">{c.title}</h3>
          <ol className="grid gap-1">
            {c.lectures.map((l) => (
              <li
                key={l.key}
                className={cn(
                  "grid grid-cols-[34px_1fr_auto] items-center gap-3 rounded-lg p-2 text-sm",
                  runningKey === l.key && "bg-accent-soft",
                )}
              >
                <span className="font-mono text-xs text-muted">{l.number}</span>
                <div className="min-w-0">
                  <a href={obsidianHref(l.path)} className="font-medium hover:text-accent">
                    {l.title}
                  </a>
                  <div className="mt-0.5 text-[13px] text-muted">
                    {[l.date, l.status].filter(Boolean).join(" · ")}
                    {l.deck && (
                      <span className={cn("ml-2", l.deck.stale ? "text-warn" : "text-ok")}>
                        {l.deck.questions} вопр.{l.deck.stale && " · конспект изменился"}
                      </span>
                    )}
                  </div>
                </div>
                {status?.configured && (
                  <button
                    type="button"
                    disabled={agent.running}
                    onClick={() => agent.start({ kind: "lecture-cards", lecture: l.key })}
                    className={cn(
                      "rounded-lg border border-line px-3 py-1.5 text-[13px] whitespace-nowrap hover:border-accent disabled:opacity-50",
                      !l.deck && "border-accent text-accent",
                    )}
                  >
                    {runningKey === l.key ? "Делаю…" : l.deck ? "Обновить вопросы" : "Сделать вопросы"}
                  </button>
                )}
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
