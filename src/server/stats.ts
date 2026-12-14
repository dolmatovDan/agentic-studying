/**
 * Статистика для страницы «Статистика»: активность, точность ответов, слабые места
 * и траты агента. `computeStats` — чистая функция над уже прочитанными данными,
 * `loadStats` читает LEARNING_DIR и файл расхода агента.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type {
  ActivityDay,
  AgentJobKind,
  AgentUsageRecord,
  AnswerTally,
  CalibrationBucket,
  StatsResponse,
  WeakSpot,
} from "../lib/api.ts";
import {
  type Confidence,
  Course,
  CourseCards,
  type LectureProgress,
  Progress,
  type Question,
  Step,
} from "../schema/index.ts";
import { CARDS_FILE, cardKey } from "./cards.ts";
import { emptyProgress, generatedSteps, listCourseIds, readJson } from "./courses.ts";
import { localDate } from "./progress.ts";
import { readLectureProgress } from "./progress-store.ts";

export type CourseData = {
  course: Course;
  progress: Progress;
  /** Сгенерированные шаги по ключу `<подтема>/<NN>` — нужны для текста вопросов. */
  steps: Map<string, Step>;
  /** Свои карточки курса (cards.json) по ключу `<подтема>/<NN>/x-…` — текст вопросов-карточек. */
  cards?: Map<string, Question>;
};

/** Сколько недель показывать в сетке активности. */
export const ACTIVITY_WEEKS = 10;

const emptyTally = (): AnswerTally => ({ correct: 0, partial: 0, wrong: 0, pending: 0 });

const dayOf = (iso: string) => localDate(new Date(iso));

/** Разница в днях между датами YYYY-MM-DD (b − a). */
function daysBetween(a: string, b: string): number {
  const utc = (d: string) => {
    const [y = 0, m = 1, day = 1] = d.split("-").map(Number);
    return Date.UTC(y, m - 1, day);
  };
  return Math.round((utc(b) - utc(a)) / 86_400_000);
}

const round2 = (x: number) => Math.round(x * 100) / 100;

/**
 * Попытки курса, уверенности которых можно верить. С `source` — квиз или повторение с выбором.
 * Без `source` (записи до его появления): квиз отправляет все вопросы шага разом с одним `at`,
 * а старое повторение писало по одной попытке с заглушкой "unsure". Поэтому одиночное "unsure"
 * без `source` считается повторением без выбора и пропускается; "sure"/"guess" бывают только в квизе.
 */
export function trustedConfidence(progress: Progress): { attempts: Progress["attempts"]; excluded: number } {
  const batch = (a: Progress["attempts"][number]) => `${a.question.split("/").slice(0, 2).join("/")}@${a.at}`;
  const sizes = new Map<string, number>();
  for (const a of progress.attempts) sizes.set(batch(a), (sizes.get(batch(a)) ?? 0) + 1);
  const attempts: Progress["attempts"] = [];
  let excluded = 0;
  for (const a of progress.attempts) {
    if (a.source || a.confidence !== "unsure" || (sizes.get(batch(a)) ?? 0) > 1) attempts.push(a);
    else excluded++;
  }
  return { attempts, excluded };
}

/** Калибровка: по каждой уверенности — сколько проверенных ответов и доля верных (частично = ½). */
export function computeCalibration(courses: CourseData[], lectures?: LectureProgress): StatsResponse["calibration"] {
  const order: Confidence[] = ["sure", "unsure", "guess"];
  const buckets = new Map<Confidence, CalibrationBucket>(
    order.map((c) => [c, { confidence: c, answers: 0, correct: 0, partial: 0, wrong: 0, share: null }]),
  );
  const add = (confidence: Confidence, result: string) => {
    if (result !== "correct" && result !== "partial" && result !== "wrong") return; // pending не считаем
    const b = buckets.get(confidence) as CalibrationBucket;
    b.answers++;
    b[result]++;
  };
  let excluded = 0;
  for (const { progress } of courses) {
    const t = trustedConfidence(progress);
    excluded += t.excluded;
    for (const a of t.attempts) add(a.confidence, a.result);
  }
  for (const a of lectures?.attempts ?? []) {
    if (a.confidence) add(a.confidence, a.result);
    else excluded++;
  }
  for (const b of buckets.values()) {
    b.share = b.answers ? round2((b.correct + b.partial / 2) / b.answers) : null;
  }
  return { buckets: order.map((c) => buckets.get(c) as CalibrationBucket), excluded };
}

export function computeStats(
  courses: CourseData[],
  usage: AgentUsageRecord[],
  now: Date,
  lectures?: LectureProgress,
): StatsResponse {
  const today = localDate(now);

  /* ---------- Активность ---------- */
  const answersByDay = new Map<string, number>();
  const activeDays = new Set<string>();
  for (const { progress } of courses) {
    for (const a of progress.attempts) {
      const d = dayOf(a.at);
      answersByDay.set(d, (answersByDay.get(d) ?? 0) + 1);
      activeDays.add(d);
    }
    for (const s of Object.values(progress.steps)) {
      activeDays.add(dayOf(s.startedAt));
      if (s.completedAt) activeDays.add(dayOf(s.completedAt));
    }
  }

  // Сегодня ещё не занимался — серия не прервана, считаем по вчера.
  let streak = 0;
  for (let k = activeDays.has(today) ? 0 : 1; activeDays.has(localDate(now, -k)); k++) streak++;

  const weekday = (now.getDay() + 6) % 7; // 0 — понедельник
  const span = weekday + 7 * (ACTIVITY_WEEKS - 1);
  const days: ActivityDay[] = [];
  for (let k = span; k >= 0; k--) {
    const date = localDate(now, -k);
    days.push({ date, answers: answersByDay.get(date) ?? 0, active: activeDays.has(date) });
  }

  /* ---------- Точность ---------- */
  const total = emptyTally();
  const accuracyCourses: StatsResponse["accuracy"]["courses"] = [];
  for (const { course, progress } of courses) {
    const courseTally = emptyTally();
    const bySub = new Map<string, AnswerTally>();
    for (const a of progress.attempts) {
      const sub = a.question.split("/")[0] ?? "";
      const t = bySub.get(sub) ?? emptyTally();
      bySub.set(sub, t);
      for (const x of [t, courseTally, total]) x[a.result]++;
    }
    const titles = new Map(course.subtopics.map((s) => [s.id, s.title]));
    const order = [...course.subtopics.map((s) => s.id), ...[...bySub.keys()].filter((k) => !titles.has(k))];
    accuracyCourses.push({
      id: course.id,
      title: course.title,
      total: courseTally,
      subtopics: order.flatMap((id) => {
        const tally = bySub.get(id);
        return tally ? [{ id, title: titles.get(id) ?? id, tally }] : [];
      }),
    });
  }

  /* ---------- Слабые места ---------- */
  const sureWrong: WeakSpot[] = [];
  const due: WeakSpot[] = [];
  for (const { course, progress, steps, cards } of courses) {
    const spot = (question: string): WeakSpot => {
      const [subtopic = "", step = "", qid = ""] = question.split("/");
      const sub = course.subtopics.find((s) => s.id === subtopic);
      const outline = sub?.steps.find((s) => s.id === step);
      const q = steps.get(`${subtopic}/${step}`)?.quiz.find((x) => x.id === qid) ?? cards?.get(question);
      return {
        course: course.id,
        courseTitle: course.title,
        subtopic,
        step,
        stepLabel: `${sub?.title ?? subtopic} · ${outline?.title ?? `шаг ${step}`}`,
        question,
        text: q?.prompt ?? question,
      };
    };

    // По каждому вопросу — последний «уверен, но неверно», если после него не было верного ответа.
    const last = new Map<string, Progress["attempts"][number] | undefined>();
    for (const a of progress.attempts) {
      if (a.result === "correct") last.set(a.question, undefined);
      else if (a.result === "wrong" && a.confidence === "sure") last.set(a.question, a);
    }
    for (const [question, a] of last) if (a) sureWrong.push({ ...spot(question), at: a.at });

    for (const r of progress.reviewQueue) {
      if (r.due > today) continue;
      due.push({ ...spot(r.question), due: r.due, overdueDays: daysBetween(r.due, today) });
    }
  }
  sureWrong.sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
  due.sort((a, b) => (a.due ?? "").localeCompare(b.due ?? ""));

  /* ---------- Агент ---------- */
  const month = today.slice(0, 7);
  const kinds = new Map<AgentJobKind, { count: number; costUsd?: number }>();
  const monthUsage = usage.filter((u) => dayOf(u.at).startsWith(month));
  const sumCost = (records: AgentUsageRecord[]) => {
    const known = records.flatMap((u) => (u.costUsd === undefined ? [] : [u.costUsd]));
    return records.length && !known.length ? null : round2(known.reduce((sum, n) => sum + n, 0));
  };
  for (const u of usage) {
    const k = kinds.get(u.kind) ?? { count: 0 };
    k.count++;
    if (u.costUsd !== undefined) k.costUsd = (k.costUsd ?? 0) + u.costUsd;
    kinds.set(u.kind, k);
  }

  return {
    today,
    activity: { streak, activeDays: activeDays.size, days },
    accuracy: { total, courses: accuracyCourses },
    calibration: computeCalibration(courses, lectures),
    weak: { sureWrong, due },
    agent: {
      monthUsd: sumCost(monthUsage),
      totalUsd: sumCost(usage),
      jobs: usage.length,
      byKind: [...kinds]
        .map(([kind, k]) => ({ kind, count: k.count, costUsd: k.costUsd === undefined ? null : round2(k.costUsd) }))
        .sort((a, b) => b.count - a.count),
    },
    skipped: [],
  };
}

const UsageLine = z.object({
  provider: z.string().optional(),
  at: z.iso.datetime({ offset: true }),
  kind: z.enum([
    "next-step",
    "new-course",
    "add-goal",
    "insert-step",
    "mistake",
    "review",
    "ask",
    "notes",
    "lecture-cards",
    "check",
    "grade",
    "ask-card",
    "explain",
    "card",
  ]) satisfies z.ZodType<AgentJobKind>,
  course: z.string().optional(),
  status: z.enum(["running", "done", "error", "cancelled"]),
  costUsd: z.number().nonnegative().optional(),
});

/** Строки JSONL расхода агента; битые строки пропускаются. */
export function parseUsage(text: string): AgentUsageRecord[] {
  const out: AgentUsageRecord[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const res = UsageLine.safeParse(JSON.parse(line));
      if (res.success) out.push(res.data);
    } catch {
      // битая строка — пропускаем
    }
  }
  return out;
}

/** Читает все курсы LEARNING_DIR (невалидные пропускает) и файл расхода агента. */
export async function loadStats(learningDir: string, usageFile: string | undefined, now: Date) {
  const courses: CourseData[] = [];
  const skipped: string[] = [];
  for (const id of listCourseIds(learningDir)) {
    const dir = join(learningDir, id);
    const course = await readJson(join(dir, "course.json"), Course, "course.json");
    const progress = await readJson(join(dir, "progress.json"), Progress, "progress.json");
    if (!course.ok || (!progress.ok && progress.reason === "invalid")) {
      skipped.push(id);
      continue;
    }
    const steps = new Map<string, Step>();
    for (const key of generatedSteps(dir, course.data)) {
      const res = await readJson(join(dir, `${key}.json`), Step, `${key}.json`);
      if (res.ok) steps.set(key, res.data);
    }
    // Битый cards.json статистику не ломает: вопросы-карточки покажутся ключами.
    const own = await readJson(join(dir, CARDS_FILE), CourseCards, CARDS_FILE);
    const cards = new Map(own.ok ? own.data.cards.map((c) => [cardKey(c), c.question] as const) : []);
    courses.push({ course: course.data, progress: progress.ok ? progress.data : emptyProgress(id), steps, cards });
  }

  let usage: AgentUsageRecord[] = [];
  if (usageFile) {
    try {
      usage = parseUsage(await readFile(usageFile, "utf8"));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
  }
  let lectures: LectureProgress | undefined;
  try {
    lectures = await readLectureProgress(learningDir);
  } catch {
    // невалидный _lectures/progress.json — калибровка без лекций
  }
  return { ...computeStats(courses, usage, now, lectures), skipped };
}
