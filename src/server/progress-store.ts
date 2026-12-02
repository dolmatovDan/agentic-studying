/**
 * Запись `progress.json`. Каждое изменение: прочитать → применить чистую функцию →
 * проверить схемой → записать во временный файл и переименовать (атомарно).
 * Изменения одного курса выполняются строго по очереди, чтобы параллельные запросы
 * не перетирали друг друга.
 */
import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ApiIssue } from "../lib/api.ts";
import { LECTURES_DIR, LectureProgress, Progress } from "../schema/index.ts";
import { emptyProgress, readJson } from "./courses.ts";

/** Файл прогресса не прошёл схему (до или после изменения). */
export class InvalidProgressError extends Error {
  constructor(
    message: string,
    readonly issues: ApiIssue[],
  ) {
    super(message);
  }
}

const queues = new Map<string, Promise<unknown>>();

/** Выполняет `task` после всех ранее поставленных задач для того же ключа. */
function enqueue<T>(key: string, task: () => Promise<T>): Promise<T> {
  const prev = queues.get(key) ?? Promise.resolve();
  const run = prev.then(task, task);
  const tail = run.catch(() => {});
  queues.set(key, tail);
  void tail.then(() => {
    if (queues.get(key) === tail) queues.delete(key);
  });
  return run;
}

export async function readProgress(courseDir: string, courseId: string): Promise<Progress> {
  const res = await readJson(join(courseDir, "progress.json"), Progress, "progress.json");
  if (res.ok) return res.data;
  if (res.reason === "missing") return emptyProgress(courseId);
  throw new InvalidProgressError("progress.json не прошёл схему", res.issues);
}

async function writeAtomic(file: string, text: string) {
  const tmp = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, text, "utf8");
    await rename(tmp, file);
  } catch (e) {
    await rm(tmp, { force: true });
    throw e;
  }
}

/**
 * Последовательно применяет `change` к прогрессу курса и сохраняет результат.
 * `change` может бросить исключение — тогда файл не меняется.
 */
export function updateProgress(
  courseDir: string,
  courseId: string,
  change: (progress: Progress) => Progress | Promise<Progress>,
): Promise<Progress> {
  return enqueue(courseDir, async () => {
    const next = await change(await readProgress(courseDir, courseId));
    const checked = Progress.safeParse(next);
    if (!checked.success) {
      const issues = checked.error.issues.map((i) => ({ file: "progress.json", path: i.path, message: i.message }));
      throw new InvalidProgressError("новый прогресс не прошёл схему", issues);
    }
    await writeAtomic(join(courseDir, "progress.json"), `${JSON.stringify(checked.data, null, 2)}\n`);
    return checked.data;
  });
}

/** `LEARNING_DIR/_lectures/progress.json` — ответы и очередь по лекциям, той же очередью записи. */
export function updateLectureProgress(
  learningDir: string,
  change: (progress: LectureProgress) => LectureProgress | Promise<LectureProgress>,
): Promise<LectureProgress> {
  const dir = join(learningDir, LECTURES_DIR);
  return enqueue(dir, async () => {
    const next = await change(await readLectureProgress(learningDir));
    const checked = LectureProgress.safeParse(next);
    if (!checked.success) {
      const issues = checked.error.issues.map((i) => ({
        file: "_lectures/progress.json",
        path: i.path,
        message: i.message,
      }));
      throw new InvalidProgressError("новый прогресс лекций не прошёл схему", issues);
    }
    await mkdir(dir, { recursive: true });
    await writeAtomic(join(dir, "progress.json"), `${JSON.stringify(checked.data, null, 2)}\n`);
    return checked.data;
  });
}

export async function readLectureProgress(learningDir: string): Promise<LectureProgress> {
  const file = join(learningDir, LECTURES_DIR, "progress.json");
  const res = await readJson(file, LectureProgress, "_lectures/progress.json");
  if (res.ok) return res.data;
  if (res.reason === "missing") return { schemaVersion: 1, attempts: [], reviewQueue: [] };
  throw new InvalidProgressError("_lectures/progress.json не прошёл схему", res.issues);
}

/** Запись файла целиком (атомарно) — для колод лекций и konspekt.md. */
export { writeAtomic };
