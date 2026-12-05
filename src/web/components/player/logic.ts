/** Чистая логика плеера шага: порядок шагов, статусы, повторение, локальный прогресс. */
import type { StepProgressPatch } from "../../../lib/api.ts";
import type { Course, Progress } from "../../../schema/index.ts";

export type StepRef = { subtopic: string; step: string };

export const stepKey = (r: StepRef) => `${r.subtopic}/${r.step}`;

/** Все шаги курса в порядке плана. */
export function planOrder(course: Course): StepRef[] {
  return course.subtopics.flatMap((s) => s.steps.map((st) => ({ subtopic: s.id, step: st.id })));
}

/** Следующий по плану сгенерированный шаг после текущего; `undefined`, если такого нет. */
/**
 * Следующий шаг по плану курса (сгенерирован он или нет). Несгенерированные шаги
 * не перепрыгиваются: учебный порядок важнее, такой шаг надо сначала сгенерировать /lesson.
 */
export function nextPlannedStep(
  course: Course,
  generated: Iterable<string>,
  current: StepRef,
): { ref: StepRef; generated: boolean } | undefined {
  const all = planOrder(course);
  const i = all.findIndex((r) => r.subtopic === current.subtopic && r.step === current.step);
  const ref = i < 0 ? undefined : all[i + 1];
  if (!ref) return undefined;
  return { ref, generated: new Set(generated).has(stepKey(ref)) };
}

/** Ближайший сгенерированный шаг до или после текущего (⌥↑ / ⌥↓); несгенерированные пропускаются. */
export function adjacentStep(
  course: Course,
  generated: Iterable<string>,
  current: StepRef,
  dir: -1 | 1,
): StepRef | undefined {
  const all = planOrder(course);
  const gen = new Set(generated);
  const i = all.findIndex((r) => r.subtopic === current.subtopic && r.step === current.step);
  if (i < 0) return undefined;
  for (let j = i + dir; j >= 0 && j < all.length; j += dir) {
    const r = all[j] as StepRef;
    if (gen.has(stepKey(r))) return r;
  }
  return undefined;
}

/** Статус шага в оглавлении: пройден, текущий, доступен (сгенерирован), закрыт (не сгенерирован). */
export type OutlineStatus = "done" | "now" | "open" | "locked";

export function outlineStatus(
  key: string,
  currentKey: string,
  generated: ReadonlySet<string>,
  progress: Progress,
): OutlineStatus {
  if (key === currentKey) return "now";
  if (progress.steps[key]?.status === "done") return "done";
  return generated.has(key) ? "open" : "locked";
}

/** Сегодняшняя дата в локальной зоне, YYYY-MM-DD. */
export function localToday(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * Вопросы из очереди повторения, срок которых наступил, и названия шагов, откуда они.
 * Даты в формате YYYY-MM-DD сравниваются как строки.
 */
export function dueReviews(course: Course, progress: Progress, today: string): { count: number; steps: string[] } {
  const due = progress.reviewQueue.filter((r) => r.due <= today);
  const titles = new Map<string, string>();
  for (const s of course.subtopics) for (const st of s.steps) titles.set(`${s.id}/${st.id}`, st.title);
  const steps = [...new Set(due.map((r) => r.question.split("/").slice(0, 2).join("/")))]
    .map((k) => titles.get(k))
    .filter((t): t is string => t !== undefined);
  return { count: due.length, steps };
}

/** Русское множественное число: plural(2, ["вопрос", "вопроса", "вопросов"]) → "вопроса". */
export function plural(n: number, forms: readonly [string, string, string]): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return forms[0];
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return forms[1];
  return forms[2];
}

/** Номер слайда, с которого продолжить шаг: сохранённый, но в пределах шага. */
export function resumeSlide(progress: Progress, key: string, total: number): number {
  const saved = progress.steps[key]?.slide ?? 0;
  return Math.min(Math.max(0, saved), Math.max(0, total - 1));
}

/**
 * Локальная копия того, что сделает сервер на `PATCH …/progress/steps/…`:
 * создаёт запись шага при необходимости, сливает pretest.
 */
export function applyStepPatch(progress: Progress, key: string, patch: StepProgressPatch, now: string): Progress {
  const prev = progress.steps[key] ?? { status: "in_progress" as const, slide: 0, pretest: {}, startedAt: now };
  return {
    ...progress,
    steps: {
      ...progress.steps,
      [key]: {
        ...prev,
        ...(patch.slide !== undefined && { slide: patch.slide }),
        pretest: { ...prev.pretest, ...patch.pretest },
      },
    },
  };
}
