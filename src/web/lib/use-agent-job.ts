import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentEvent, AgentJob, AgentJobKind, AgentJobRequest, AgentStatusResponse } from "../../lib/api.ts";
import { api } from "./api.ts";

let statusPromise: Promise<AgentStatusResponse> | undefined;
/** Статус агента не меняется без перезапуска сервера — грузим один раз. */
export function useAgentStatus(): AgentStatusResponse | undefined {
  const [status, setStatus] = useState<AgentStatusResponse>();
  useEffect(() => {
    statusPromise ??= api.agentStatus().catch(() => ({ configured: false, model: "", reason: "сервер недоступен" }));
    statusPromise.then(setStatus);
  }, []);
  return status;
}

/**
 * Задача агента: запуск, живой лог через SSE, отмена.
 * Если для курса уже идёт задача нужного вида (например, страницу перезагрузили) — подключается к ней.
 */
export function useAgentJob({
  course,
  kinds,
  onDone,
}: {
  course?: string;
  kinds: AgentJobKind[];
  onDone?: (job: AgentJob) => void;
}) {
  const [job, setJob] = useState<AgentJob>();
  const [error, setError] = useState<string>();
  const source = useRef<EventSource | undefined>(undefined);
  const done = useRef(onDone);
  done.current = onDone;

  const attach = useCallback((j: AgentJob) => {
    source.current?.close();
    setJob(j);
    if (j.status !== "running") return;
    const es = new EventSource(`/api/agent/jobs/${j.id}/events`);
    source.current = es;
    es.addEventListener("job", (e) => {
      const next = JSON.parse((e as MessageEvent<string>).data) as AgentJob;
      setJob(next);
      if (next.status !== "running") {
        es.close();
        done.current?.(next);
      }
    });
    // Соединение оборвалось: если сервер перезапустился, задачи (они живут в памяти) больше нет —
    // показываем это, а не вечное «работает». Если сервер просто недоступен, EventSource переподключится сам.
    es.onerror = () => {
      fetch(`/api/agent/jobs/${j.id}`).then(
        (res) => {
          if (res.status !== 404 || source.current !== es) return;
          es.close();
          const lost: AgentJob = {
            ...j,
            status: "error",
            error: "задача прервана: сервер перезапустился. Запусти её заново",
          };
          setJob((cur) => (cur && cur.id === j.id ? { ...cur, status: lost.status, error: lost.error } : cur));
          done.current?.(lost);
        },
        () => {},
      );
    };
    es.addEventListener("event", (e) => {
      const ev = JSON.parse((e as MessageEvent<string>).data) as AgentEvent;
      setJob((cur) => cur && { ...cur, events: [...cur.events, ev] });
    });
  }, []);

  const kindsKey = kinds.join(",");
  // Без course — среди всех задач (новый курс ещё не знает своего id).
  // biome-ignore lint/correctness/useExhaustiveDependencies: kinds сравниваем по kindsKey
  useEffect(() => {
    let alive = true;
    api.agentJobs(course).then(
      (list) => {
        const running = list.find((j) => j.status === "running" && kinds.includes(j.kind));
        if (alive && running) attach(running);
      },
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [course, kindsKey, attach]);

  useEffect(() => () => source.current?.close(), []);

  const start = useCallback(
    async (req: AgentJobRequest) => {
      setError(undefined);
      try {
        attach(await api.startJob(req));
      } catch (e) {
        setError((e as Error).message);
      }
    },
    [attach],
  );

  const cancel = useCallback(async () => {
    if (job) await api.cancelJob(job.id).catch((e: Error) => setError(e.message));
  }, [job]);

  const dismiss = useCallback(() => {
    source.current?.close();
    setJob(undefined);
    setError(undefined);
  }, []);

  return { job, error, start, cancel, dismiss, running: job?.status === "running" };
}
