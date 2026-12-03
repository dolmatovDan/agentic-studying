import { useEffect, useState } from "react";

/**
 * Роутинг на hash:
 * - `#/` — список курсов;
 * - `#/courses/<id>` — план курса;
 * - `#/courses/<id>/steps/<подтема>/<шаг>` — плеер шага (`…/quiz` — сразу квиз);
 * - `#/stats` — статистика;
 * - `#/review` — сессия повторения (курсы + лекции);
 * - `#/lectures` — конспекты лекций и вопросы к ним.
 */
export type Route =
  | { name: "home" }
  | { name: "stats" }
  | { name: "review" }
  | { name: "lectures" }
  | { name: "course"; courseId: string }
  | { name: "step"; courseId: string; subtopic: string; step: string; quiz: boolean };

function decode(part: string): string | undefined {
  try {
    return decodeURIComponent(part);
  } catch {
    return undefined;
  }
}

/** Разбирает `location.hash`. Всё нераспознанное — список курсов. */
export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decode);
  if (parts.length === 1 && (parts[0] === "stats" || parts[0] === "review" || parts[0] === "lectures")) {
    return { name: parts[0] };
  }
  if (parts.some((p) => p === undefined) || parts[0] !== "courses" || !parts[1]) return { name: "home" };
  const courseId = parts[1] as string;
  if (parts.length === 2) return { name: "course", courseId };
  if ((parts.length === 5 || (parts.length === 6 && parts[5] === "quiz")) && parts[2] === "steps") {
    return { name: "step", courseId, subtopic: parts[3] as string, step: parts[4] as string, quiz: parts.length === 6 };
  }
  return { name: "course", courseId };
}

export function useHashRoute(): Route {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return parseRoute(hash);
}

export const homeHref = () => "#/";
export const statsHref = () => "#/stats";
export const reviewHref = () => "#/review";
export const lecturesHref = () => "#/lectures";
export const courseHref = (id: string) => `#/courses/${encodeURIComponent(id)}`;
export const stepHref = (id: string, subtopic: string, step: string) =>
  `${courseHref(id)}/steps/${encodeURIComponent(subtopic)}/${encodeURIComponent(step)}`;
