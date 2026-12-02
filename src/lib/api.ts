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
