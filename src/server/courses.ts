/**
 * Чтение курсов из папки LEARNING_DIR. Только чтение, всё через Zod-схемы.
 * Идентификаторы в путях проверяются до обращения к диску (Slug / StepId),
 * поэтому выйти за пределы LEARNING_DIR через параметры нельзя.
 */
import { existsSync, readdirSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { z } from "zod";
import type { ApiIssue, CourseSummary } from "../lib/api.ts";
import { type Course, Progress, SCHEMA_VERSION } from "../schema/index.ts";

export type ReadResult<T> =
  | { ok: true; data: T }
  | { ok: false; reason: "missing" }
  | { ok: false; reason: "invalid"; issues: ApiIssue[] };

/** Читает JSON-файл и проверяет его схемой. */
export async function readJson<T extends z.ZodType>(
  file: string,
  schema: T,
  label: string,
): Promise<ReadResult<z.infer<T>>> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { ok: false, reason: "missing" };
    throw e;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return { ok: false, reason: "invalid", issues: [{ file: label, path: [], message: (e as Error).message }] };
  }
  const res = schema.safeParse(raw);
  if (!res.success) {
    return {
      ok: false,
      reason: "invalid",
      issues: res.error.issues.map((i) => ({ file: label, path: i.path, message: i.message })),
    };
  }
  return { ok: true, data: res.data };
}

/** Папки курсов: подпапки LEARNING_DIR, в которых есть `course.json`. */
export function listCourseIds(learningDir: string): string[] {
  if (!existsSync(learningDir)) return [];
  return readdirSync(learningDir)
    .filter((name) => !name.startsWith(".") && existsSync(join(learningDir, name, "course.json")))
    .sort();
}

/** Ключи шагов из плана, для которых есть файл `<подтема>/<NN>.json`. */
export function generatedSteps(courseDir: string, course: Course): string[] {
  const keys: string[] = [];
  for (const sub of course.subtopics) {
    for (const step of sub.steps) {
      const file = join(courseDir, sub.id, `${step.id}.json`);
      if (existsSync(file) && statSync(file).isFile()) keys.push(`${sub.id}/${step.id}`);
    }
  }
  return keys;
}

export function summarize(courseDir: string, course: Course): CourseSummary {
  return {
    id: course.id,
    title: course.title,
    description: course.description,
    generated: generatedSteps(courseDir, course).length,
    planned: course.subtopics.reduce((n, s) => n + s.steps.length, 0),
  };
}

export function emptyProgress(courseId: string): Progress {
  return Progress.parse({ schemaVersion: SCHEMA_VERSION, course: courseId });
}
