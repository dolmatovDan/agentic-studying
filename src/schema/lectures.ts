import { z } from "zod";
import { IsoDateTime, SchemaVersion, Slug } from "./common.ts";
import { Confidence } from "./progress.ts";
import { Question } from "./step.ts";

/**
 * Вопросы по конспектам лекций из `VAULT/lectures/` — без курса и слайдов, только для
 * повторения. Лежат в `LEARNING_DIR/_lectures/` (папка без course.json — не курс):
 * - `<курс-лекций>/<файл-конспекта>.json` — колода одной лекции (LectureDeck);
 * - `progress.json` — ответы и очередь повторения по всем лекциям (LectureProgress).
 */
export const LECTURES_DIR = "_lectures";

/** Имя файла конспекта без `.md`: `08-rcu`, `06.5-bisect-dag`. */
export const LectureStem = z.string().regex(/^\d{2}(\.\d+)?-[a-z0-9-]+$/, "имя конспекта: NN-slug");
/** Ключ лекции: `<курс-лекций>/<файл>`. */
export const LectureKey = z.string().regex(/^[a-z0-9-]+\/\d{2}(\.\d+)?-[a-z0-9-]+$/, "ключ лекции: <курс>/<NN-slug>");
/** Ключ вопроса лекции: `<курс-лекций>/<файл>/<id>`. */
export const LectureQuestionKey = z
  .string()
  .regex(/^[a-z0-9-]+\/\d{2}(\.\d+)?-[a-z0-9-]+\/[a-z0-9-]+$/, "ключ вопроса: <курс>/<NN-slug>/<id>");

export const LectureDeck = z.object({
  schemaVersion: SchemaVersion,
  /** Курс лекций — папка в `VAULT/lectures/`. */
  course: Slug,
  stem: LectureStem,
  /** Путь конспекта от корня vault: `lectures/<курс>/<файл>.md`. */
  source: z.string().min(1),
  title: z.string().min(1),
  generatedAt: IsoDateTime,
  questions: z.array(Question).min(3).max(12),
  /** Раздел конспекта (заголовок), к которому относится вопрос: id → заголовок. */
  sections: z.record(z.string(), z.string()).default({}),
});
export type LectureDeck = z.infer<typeof LectureDeck>;

/** Результат ответа в сессии повторения. open оценивает ученик (или агент по кнопке). */
export const Grade = z.enum(["correct", "partial", "wrong"]);
export type Grade = z.infer<typeof Grade>;

export const LectureAttempt = z.object({
  question: LectureQuestionKey,
  at: IsoDateTime,
  answer: z.union([z.number().int().min(0), z.string()]),
  result: Grade,
  /** Уверенность, выбранная до ответа; у старых попыток её нет. */
  confidence: Confidence.optional(),
});

export const LectureReviewItem = z.object({
  question: LectureQuestionKey,
  reason: z.enum(["wrong", "sure_wrong", "partial", "scheduled"]),
  due: z.iso.date(),
  intervalDays: z.number().int().min(1),
});
export type LectureReviewItem = z.infer<typeof LectureReviewItem>;

export const LectureProgress = z.object({
  schemaVersion: SchemaVersion,
  attempts: z.array(LectureAttempt).default([]),
  reviewQueue: z.array(LectureReviewItem).default([]),
});
export type LectureProgress = z.infer<typeof LectureProgress>;
