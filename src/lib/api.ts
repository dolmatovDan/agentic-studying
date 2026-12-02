/** Формы ответов HTTP API. Общие для сервера и фронтенда. */
import type { z } from "zod";
import type { Course, Progress, Step } from "../schema/index.ts";

export type CourseSummary = {
  id: string;
  title: string;
  description: string;
  /** Сколько шагов из плана уже сгенерировано (есть файл `<подтема>/<NN>.json`). */
  generated: number;
  /** Сколько шагов в плане курса. */
  planned: number;
};

export type CourseListResponse = {
  courses: CourseSummary[];
  /** Папки с `course.json`, который не прошёл схему. */
  invalid: { id: string; issues: ApiIssue[] }[];
};

export type CourseDetailResponse = {
  course: Course;
  progress: Progress;
  /** Ключи сгенерированных шагов: `<подтема>/<NN>`. */
  generated: string[];
};

export type StepResponse = Step;

export type ApiIssue = Pick<z.core.$ZodIssue, "path" | "message"> & { file?: string };

export type ApiError = {
  error: string;
  issues?: ApiIssue[];
};

/* ================================================================
   Запись прогресса. Все ручки возвращают обновлённый Progress целиком.
   Реализация: сервер (агент «quiz»). Ключи шагов и вопросов — см. src/schema/progress.ts.
   ================================================================ */

/**
 * `PATCH /api/courses/:id/progress/steps/:subtopic/:step`
 * Отметить, где ученик в шаге. Если записи о шаге нет — создаётся со status "in_progress"
 * и startedAt = сейчас. `pretest` сливается с уже сохранёнными ответами.
 */
export type StepProgressPatch = {
  slide?: number;
  pretest?: Record<string, number>;
};

/**
 * `POST /api/courses/:id/progress/steps/:subtopic/:step/quiz`
 * Сдать квиз шага. Сервер сам вычисляет result (mcq — сразу, open — "pending"),
 * дописывает попытки, ставит шагу status "done" + completedAt и обновляет reviewQueue.
 */
export type QuizSubmission = {
  answers: {
    /** id вопроса в шаге (q1, q2, …). */
    question: string;
    answer: number | string;
    confidence: "sure" | "unsure" | "guess";
  }[];
};

/**
 * `PATCH /api/courses/:id/progress/attempts/:index`
 * Ученик сам отметил пункты rubric у открытого ответа на экране разбора.
 */
export type SelfRubricPatch = { selfRubric: number[] };

/**
 * `POST /api/courses/:id/progress/questions`
 * Вопрос ученика по шагу; ответ позже допишет /review.
 */
export type LearnerQuestionInput = { step: string; text: string };
