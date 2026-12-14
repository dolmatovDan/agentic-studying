import { cpSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { AgentUsageRecord, StatsResponse } from "../lib/api.ts";
import { type Attempt, Course, Progress, Step } from "../schema/index.ts";
import { createApp } from "./app.ts";
import { ACTIVITY_WEEKS, type CourseData, computeStats, parseUsage } from "./stats.ts";

/** Локальное время → ISO (тесты не зависят от часового пояса машины). */
const at = (day: number, hour = 12) => new Date(2026, 11, day, hour).toISOString();
const NOW = new Date(2026, 11, 10, 18); // четверг, 10 декабря 2026

const course = Course.parse({
  schemaVersion: 1,
  id: "git",
  title: "Git",
  description: "d",
  createdAt: at(1),
  subtopics: [
    {
      id: "basics",
      title: "Основы",
      summary: "s",
      steps: [
        { id: "01", title: "Коммиты", summary: "s" },
        { id: "02", title: "Ветки", summary: "s" },
      ],
    },
    { id: "merge", title: "Слияние", summary: "s", steps: [{ id: "01", title: "Merge", summary: "s" }] },
  ],
});

const step = Step.parse({
  schemaVersion: 1,
  subtopic: "basics",
  id: "01",
  title: "Коммиты",
  goal: "g",
  estMinutes: 15,
  slides: [{ id: "s1", kind: "text", title: "t", body: "b" }],
  quiz: [
    { id: "q1", type: "mcq", prompt: "Что такое коммит?", options: ["a", "b"], answer: 0, explain: "e" },
    { id: "q2", type: "open", prompt: "Зачем нужен индекс?", reference: "r", rubric: ["x"] },
  ],
});

const attempt = (
  question: string,
  day: number,
  result: Attempt["result"],
  confidence: Attempt["confidence"] = "unsure",
): Attempt => ({ question, at: at(day), answer: 0, confidence, result });

function data(progress: Partial<Progress>): CourseData {
  return {
    course,
    progress: Progress.parse({ schemaVersion: 1, course: "git", ...progress }),
    steps: new Map([["basics/01", step]]),
  };
}

describe("computeStats", () => {
  it("серия дней, всего дней и сетка активности", () => {
    const s = computeStats(
      [
        data({
          attempts: [attempt("basics/01/q1", 9, "correct"), attempt("basics/01/q1", 9, "wrong")],
          steps: { "basics/01": { status: "done", slide: 0, pretest: {}, startedAt: at(7), completedAt: at(8) } },
        }),
      ],
      [],
      NOW,
    );
    // Сегодня (10-го) занятий нет — серия считается по вчера: 7, 8, 9.
    expect(s.activity.streak).toBe(3);
    expect(s.activity.activeDays).toBe(3);
    expect(s.today).toBe("2026-12-10");
    const { days } = s.activity;
    expect(days.at(-1)?.date).toBe("2026-12-10");
    expect(days).toHaveLength(7 * (ACTIVITY_WEEKS - 1) + 4); // до четверга включительно
    expect(new Date(`${days[0]?.date}T12:00`).getDay()).toBe(1); // начинается с понедельника
    expect(days.find((d) => d.date === "2026-12-09")).toEqual({ date: "2026-12-09", answers: 2, active: true });
    expect(days.find((d) => d.date === "2026-12-07")).toMatchObject({ answers: 0, active: true });
  });

  it("пропуск дня обрывает серию", () => {
    const s = computeStats(
      [data({ attempts: [attempt("basics/01/q1", 10, "correct"), attempt("basics/01/q1", 8, "correct")] })],
      [],
      NOW,
    );
    expect(s.activity.streak).toBe(1);
    expect(s.activity.activeDays).toBe(2);
  });

  it("точность по курсу и подтемам, непроверенные открытые — отдельно", () => {
    const s = computeStats(
      [
        data({
          attempts: [
            attempt("merge/01/q1", 9, "wrong"),
            attempt("basics/01/q1", 9, "correct"),
            attempt("basics/01/q2", 9, "pending"),
            attempt("basics/02/q1", 9, "partial"),
          ],
        }),
      ],
      [],
      NOW,
    );
    expect(s.accuracy.total).toEqual({ correct: 1, partial: 1, wrong: 1, pending: 1 });
    const [c] = s.accuracy.courses;
    expect(c?.subtopics.map((x) => [x.id, x.title])).toEqual([
      ["basics", "Основы"],
      ["merge", "Слияние"],
    ]);
    expect(c?.subtopics[0]?.tally).toEqual({ correct: 1, partial: 1, wrong: 0, pending: 1 });
  });

  it("уверенно неверные: пока не ответил верно", () => {
    const s = computeStats(
      [
        data({
          attempts: [
            attempt("basics/01/q1", 5, "wrong", "sure"),
            attempt("basics/01/q1", 6, "correct"), // исправился
            attempt("basics/01/q2", 7, "wrong", "sure"),
            attempt("basics/01/q2", 8, "partial"), // частично — всё ещё опасно
            attempt("basics/02/q1", 8, "wrong", "guess"), // не «уверен»
          ],
        }),
      ],
      [],
      NOW,
    );
    expect(s.weak.sureWrong).toEqual([
      {
        course: "git",
        courseTitle: "Git",
        subtopic: "basics",
        step: "01",
        stepLabel: "Основы · Коммиты",
        question: "basics/01/q2",
        text: "Зачем нужен индекс?",
        at: at(7),
      },
    ]);
  });

  it("очередь повторения: срок сегодня или раньше, просроченные первыми", () => {
    const s = computeStats(
      [
        data({
          reviewQueue: [
            { question: "basics/01/q1", reason: "wrong", due: "2026-12-10", intervalDays: 1 },
            { question: "merge/01/q3", reason: "partial", due: "2026-12-07", intervalDays: 1 },
            { question: "basics/01/q2", reason: "scheduled", due: "2026-12-11", intervalDays: 2 },
          ],
        }),
      ],
      [],
      NOW,
    );
    expect(s.weak.due.map((d) => [d.question, d.overdueDays, d.text, d.stepLabel])).toEqual([
      ["merge/01/q3", 3, "merge/01/q3", "Слияние · Merge"], // шага нет — вместо текста ключ
      ["basics/01/q1", 0, "Что такое коммит?", "Основы · Коммиты"],
    ]);
  });

  it("траты агента: за месяц, всего, по видам", () => {
    const usage: AgentUsageRecord[] = [
      { at: at(2), kind: "next-step", course: "git", status: "done", costUsd: 1.2 },
      { at: at(3), kind: "ask", course: "git", status: "done", costUsd: 0.04 },
      { at: at(4), kind: "ask", course: "git", status: "error" },
      { at: new Date(2026, 10, 20).toISOString(), kind: "review", status: "done", costUsd: 0.5 },
    ];
    const s = computeStats([], usage, NOW);
    expect(s.agent).toEqual({
      monthUsd: 1.24,
      totalUsd: 1.74,
      jobs: 4,
      byKind: [
        { kind: "ask", count: 2, costUsd: 0.04 },
        { kind: "next-step", count: 1, costUsd: 1.2 },
        { kind: "review", count: 1, costUsd: 0.5 },
      ],
    });
  });

  it("расход Codex без цены и известные расходы Claude в одном журнале", () => {
    const entry: AgentUsageRecord = { at: at(2), kind: "ask", status: "done", provider: "codex" };
    expect(computeStats([], [entry], NOW).agent).toMatchObject({
      totalUsd: null,
      monthUsd: null,
      byKind: [{ count: 1, costUsd: null }],
    });
    expect(computeStats([], [entry, { ...entry, provider: "claude", costUsd: 0.02 }], NOW).agent).toMatchObject({
      jobs: 2,
      totalUsd: 0.02,
      byKind: [{ count: 2, costUsd: 0.02 }],
    });
  });

  it("калибровка: доля верных по уверенности, частично — половина, pending и старое повторение не считаются", () => {
    const single = (q: string, day: number, result: Attempt["result"], c: Attempt["confidence"]): Attempt => ({
      ...attempt(q, day, result, c),
      at: at(day, 9),
    });
    const s = computeStats(
      [
        data({
          attempts: [
            // Квиз (новый, с source): уверен — 2 верно, 1 частично; не уверен — неверно и pending.
            { ...attempt("basics/01/q1", 1, "correct", "sure"), source: "quiz" },
            { ...attempt("basics/01/q2", 1, "partial", "sure"), source: "quiz" },
            { ...attempt("basics/02/q1", 2, "correct", "sure"), source: "quiz" },
            { ...attempt("basics/02/q2", 2, "wrong", "unsure"), source: "quiz" },
            { ...attempt("basics/02/q3", 2, "pending", "unsure"), source: "quiz" },
            // Старый квиз без source: два ответа шага с одним at — «не уверен» засчитывается.
            attempt("merge/01/q1", 3, "correct", "unsure"),
            attempt("merge/01/q2", 3, "wrong", "guess"),
            // Старое повторение: одиночное «не уверен» без source — заглушка, не считается.
            single("basics/01/q1", 4, "wrong", "unsure"),
            // Новое повторение с выбранной уверенностью.
            { ...single("basics/01/q2", 5, "wrong", "sure"), source: "review" },
          ],
        }),
      ],
      [],
      NOW,
      {
        schemaVersion: 1,
        attempts: [
          { question: "os/08-rcu/q1", at: at(6), answer: "x", result: "correct", confidence: "guess" },
          { question: "os/08-rcu/q2", at: at(6), answer: 1, result: "wrong" }, // без уверенности — пропуск
        ],
        reviewQueue: [],
      },
    );
    expect(s.calibration).toEqual({
      buckets: [
        { confidence: "sure", answers: 4, correct: 2, partial: 1, wrong: 1, share: 0.63 },
        { confidence: "unsure", answers: 2, correct: 1, partial: 0, wrong: 1, share: 0.5 },
        { confidence: "guess", answers: 2, correct: 1, partial: 0, wrong: 1, share: 0.5 },
      ],
      excluded: 2,
    });
  });

  it("калибровка без ответов — пустые корзины", () => {
    const s = computeStats([data({})], [], NOW);
    expect(s.calibration.buckets.map((b) => [b.confidence, b.answers, b.share])).toEqual([
      ["sure", 0, null],
      ["unsure", 0, null],
      ["guess", 0, null],
    ]);
    expect(s.calibration.excluded).toBe(0);
  });

  it("parseUsage пропускает битые строки", () => {
    const text = [
      JSON.stringify({ at: at(1), kind: "ask", status: "done", costUsd: 0.1 }),
      "{не json",
      JSON.stringify({ at: at(1), kind: "unknown", status: "done" }),
      "",
    ].join("\n");
    expect(parseUsage(text)).toHaveLength(1);
  });
});

describe("GET /api/stats", () => {
  it("считает по курсам из LEARNING_DIR и файлу расхода", async () => {
    const dir = mkdtempSync(join(tmpdir(), "learning-"));
    cpSync(resolve(import.meta.dirname, "../../examples"), dir, { recursive: true });
    cpSync(join(dir, "solana"), join(dir, "broken"), { recursive: true });
    writeFileSync(join(dir, "broken", "progress.json"), "{}");
    const usageFile = join(mkdtempSync(join(tmpdir(), "usage-")), "agent-usage.jsonl");
    const line = { at: new Date().toISOString(), kind: "review", course: "solana", status: "done", costUsd: 0.3 };
    writeFileSync(usageFile, `${JSON.stringify(line)}\n`);

    const res = await createApp({ learningDir: dir, usageFile }).request("/api/stats");
    expect(res.status).toBe(200);
    const s = (await res.json()) as StatsResponse;
    expect(s.skipped).toEqual(["broken"]);
    expect(s.accuracy.courses.map((c) => c.id)).toEqual(["solana"]);
    expect(s.accuracy.total).toEqual({ correct: 0, partial: 1, wrong: 1, pending: 0 });
    expect(s.weak.sureWrong.map((w) => w.question)).toEqual(["program-types/01/q1"]);
    expect(s.weak.sureWrong[0]?.text).not.toBe("program-types/01/q1"); // текст вопроса из шага
    expect(s.weak.due.map((w) => w.question).sort()).toEqual(["program-types/01/q1", "program-types/01/q2"]);
    expect(s.agent).toMatchObject({ totalUsd: 0.3, monthUsd: 0.3, jobs: 1 });
  });

  it("без файла расхода — нули", async () => {
    const dir = mkdtempSync(join(tmpdir(), "learning-"));
    const s = (await (await createApp({ learningDir: dir }).request("/api/stats")).json()) as StatsResponse;
    expect(s.agent).toEqual({ monthUsd: 0, totalUsd: 0, jobs: 0, byKind: [] });
    expect(s.activity.streak).toBe(0);
  });
});
