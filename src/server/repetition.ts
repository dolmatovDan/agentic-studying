/**
 * Общая колода повторения: просроченные вопросы из очередей всех курсов и вопросы
 * по конспектам лекций (просроченные + немного новых в день). Чистые функции —
 * чтение файлов в app.ts.
 *
 * Интервалы одни для курсов и лекций:
 * - верно — интервал ×2 (новый вопрос лекции — сразу 3 дня);
 * - частично — интервал пополам (не меньше дня);
 * - неверно — завтра, интервал 1 (если ученик был уверен — причина `sure_wrong`, такие идут первыми).
 */
import type { Confidence, Grade, LectureDeck, LectureProgress, Progress, Question } from "../schema/index.ts";
import { localDate } from "./progress.ts";

/** Сколько новых вопросов по лекциям вводить в день. */
export const NEW_LECTURE_PER_DAY = 10;
/** Максимум карточек в одной сессии. */
export const SESSION_LIMIT = 25;

type QueueItem = { question: string; reason: string; due: string; intervalDays: number };

const DAY = 24 * 60 * 60 * 1000;

/** Новое состояние карточки после ответа. */
export function schedule<T extends QueueItem>(
  item: T | undefined,
  question: string,
  grade: Grade,
  now: Date,
  confidence?: Confidence,
) {
  const prev = item?.intervalDays;
  let intervalDays: number;
  let reason: "wrong" | "sure_wrong" | "partial" | "scheduled";
  if (grade === "wrong") {
    intervalDays = 1;
    reason = confidence === "sure" ? "sure_wrong" : "wrong";
  } else if (grade === "partial") {
    intervalDays = Math.max(1, Math.floor((prev ?? 2) / 2));
    reason = "partial";
  } else {
    intervalDays = prev === undefined ? 3 : prev * 2;
    reason = "scheduled";
  }
  return { question, reason, due: localDate(now, intervalDays), intervalDays };
}

/** Порядок в сессии: сначала самое опасное, потом самое просроченное, новые — в конце. */
const REASON_RANK: Record<string, number> = {
  sure_wrong: 0,
  wrong: 1,
  partial: 2,
  question: 3,
  explanation: 3,
  scheduled: 4,
};

export type DueEntry =
  | { kind: "course"; course: string; key: string; reason: string; due: string; isNew: false }
  | { kind: "lecture"; key: string; reason: string; due: string; isNew: boolean };

export function compareDue(a: DueEntry, b: DueEntry): number {
  if (a.isNew !== b.isNew) return a.isNew ? 1 : -1;
  const r = (REASON_RANK[a.reason] ?? 9) - (REASON_RANK[b.reason] ?? 9);
  return r !== 0 ? r : a.due.localeCompare(b.due);
}

/** Вопросы курса, у которых подошёл срок. */
export function courseDue(course: string, progress: Progress, today: string): DueEntry[] {
  return progress.reviewQueue
    .filter((r) => r.due <= today)
    .map((r) => ({
      kind: "course" as const,
      course,
      key: r.question,
      reason: r.reason,
      due: r.due,
      isNew: false as const,
    }));
}

/** Вопросы лекций: просроченные из очереди и новые (ещё без ответов) в пределах дневного лимита. */
export function lectureDue(progress: LectureProgress, decks: LectureDeck[], now: Date): DueEntry[] {
  const today = localDate(now);
  const exists = new Set(decks.flatMap((d) => d.questions.map((q) => `${d.course}/${d.stem}/${q.id}`)));
  const due: DueEntry[] = progress.reviewQueue
    .filter((r) => r.due <= today && exists.has(r.question))
    .map((r) => ({ kind: "lecture", key: r.question, reason: r.reason, due: r.due, isNew: false }));

  const first = new Map<string, string>();
  for (const a of progress.attempts) if (!first.has(a.question)) first.set(a.question, a.at);
  const introducedToday = [...first.values()].filter((at) => localDate(new Date(at)) === today).length;
  let left = Math.max(0, NEW_LECTURE_PER_DAY - introducedToday);
  // Новые — по порядку лекций и вопросов: сначала ранние лекции.
  const sorted = [...decks].sort((a, b) => `${a.course}/${a.stem}`.localeCompare(`${b.course}/${b.stem}`));
  for (const d of sorted) {
    for (const q of d.questions) {
      const key = `${d.course}/${d.stem}/${q.id}`;
      if (left <= 0) break;
      if (first.has(key)) continue;
      due.push({ kind: "lecture", key, reason: "new", due: today, isNew: true });
      left--;
    }
  }
  return due;
}

/** Проверка ответа: mcq — сразу, open — оценка ученика (или агента) обязательна. */
export function gradeAnswer(q: Question, answer: number | string, grade: Grade | undefined): Grade {
  if (q.type === "mcq") {
    if (typeof answer !== "number" || answer < 0 || answer >= q.options.length) {
      throw new Error("ответ на тестовый вопрос — номер варианта");
    }
    return answer === q.answer ? "correct" : "wrong";
  }
  if (!grade) throw new Error("для открытого вопроса нужна оценка: correct, partial или wrong");
  return grade;
}

/**
 * Ответ в сессии по вопросу курса: попытка + пересчёт очереди. Уверенность в схеме курса
 * обязательна: без выбора (старый клиент) пишется заглушка "unsure" без `source` — такие
 * попытки калибровка не учитывает; выбранная уверенность помечается `source: "review"`.
 */
export function applyCourseReview(
  progress: Progress,
  key: string,
  answer: number | string,
  result: Grade,
  now: Date,
  confidence?: Confidence,
): Progress {
  const queue = [...progress.reviewQueue];
  const i = queue.findIndex((r) => r.question === key);
  const next = schedule(queue[i], key, result, now, confidence);
  if (i === -1) queue.push(next);
  else queue[i] = next;
  const attempt = {
    question: key,
    at: now.toISOString(),
    answer,
    confidence: confidence ?? ("unsure" as const),
    result,
    ...(confidence ? { source: "review" as const } : {}),
  };
  return { ...progress, attempts: [...progress.attempts, attempt], reviewQueue: queue };
}

/** Ответ в сессии по вопросу лекции. */
export function applyLectureReview(
  progress: LectureProgress,
  key: string,
  answer: number | string,
  result: Grade,
  now: Date,
  confidence?: Confidence,
): LectureProgress {
  const queue = [...progress.reviewQueue];
  const i = queue.findIndex((r) => r.question === key);
  const next = schedule(queue[i], key, result, now, confidence);
  if (i === -1) queue.push(next);
  else queue[i] = next;
  return {
    ...progress,
    attempts: [
      ...progress.attempts,
      { question: key, at: now.toISOString(), answer, result, ...(confidence ? { confidence } : {}) },
    ],
    reviewQueue: queue,
  };
}

/** Через сколько дней карточка вернётся — для подписи после ответа. */
export function daysUntil(due: string, now: Date): number {
  const [y, m, d] = due.split("-").map(Number) as [number, number, number];
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((new Date(y, m - 1, d).getTime() - start) / DAY);
}
