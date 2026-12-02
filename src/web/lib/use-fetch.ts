import { useCallback, useEffect, useState } from "react";

export type FetchState<T> = { status: "loading" } | { status: "error"; error: Error } | { status: "ok"; data: T };

/** Минимальная загрузка данных; позже можно заменить на полноценный кэш запросов. */
export function useFetch<T>(load: () => Promise<T>, deps: unknown[]): [FetchState<T>, () => void] {
  const [state, setState] = useState<FetchState<T>>({ status: "loading" });
  const [tick, setTick] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: зависимости передаёт вызывающий код
  useEffect(() => {
    let alive = true;
    setState({ status: "loading" });
    load().then(
      (data) => alive && setState({ status: "ok", data }),
      (error: Error) => alive && setState({ status: "error", error }),
    );
    return () => {
      alive = false;
    };
  }, [...deps, tick]);

  return [state, useCallback(() => setTick((t) => t + 1), [])];
}
