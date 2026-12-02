import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { Progress, Step } from "../schema/index.ts";
import {
  applyLearnerQuestion,
  applyQuizSubmission,
  applySelfRubric,
  applyStepPatch,
  localDate,
  ProgressError,
} from "./progress.ts";

const examples = resolve(import.meta.dirname, "../../examples/solana");
const load = <T>(file: string, schema: { parse: (x: unknown) => T }) =>
  schema.parse(JSON.parse(readFileSync(resolve(examples, file), "utf8")));
const step1 = load("program-types/01.json", Step);
const step2 = load("program-types/02.json", Step);
const empty = Progress.parse({ schemaVersion: 1, course: "solana" });
const example = load("progress.json", Progress);

// Локальное время: 2 декабря 2026, полдень.
const now = new Date(2026, 11, 2, 12, 0);

const allAnswers = (mcq: number, confidence: "sure" | "unsure" | "guess" = "unsure") => ({
  answers: [
    { question: "q1", answer: mcq, confidence },
    { question: "q2", answer: " токен — данные ", confidence: "unsure" as const },
    { question: "q3", answer: "данные останутся", confidence: "guess" as const },
  ],
});

const expectError = (fn: () => unknown, status: number) => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(ProgressError);
    expect((e as ProgressError).status).toBe(status);
    return;
  }
  throw new Error("ожидалась ошибка");
};

describe("localDate", () => {
  it("сдвиг через границу месяца", () => {
    expect(localDate(new Date(2026, 11, 31, 23, 59), 1)).toBe("2027-01-01");
    expect(localDate(now)).toBe("2026-12-02");
  });
});

describe("applyStepPatch", () => {
  it("создаёт запись о шаге", () => {
    const p = applyStepPatch(empty, step2, { slide: 2 }, now);
    expect(p.steps["program-types/02"]).toEqual({
      status: "in_progress",
      slide: 2,
      pretest: {},
      startedAt: now.toISOString(),
    });
  });

  it("сливает pretest и не трогает status/startedAt", () => {
    const p = applyStepPatch(example, step2, { pretest: {} }, now);
    expect(p.steps["program-types/02"]).toEqual(example.steps["program-types/02"]);
    const done = applyStepPatch(example, step1, { slide: 0 }, now);
    expect(done.steps["program-types/01"]?.status).toBe("done");
  });

  it("422 для несуществующего слайда и pretest", () => {
    expectError(() => applyStepPatch(empty, step2, { slide: 99 }, now), 422);
    expectError(() => applyStepPatch(empty, step2, { pretest: { nope: 0 } }, now), 422);
  });
});

describe("applyQuizSubmission", () => {
  it("mcq проверяется, open — pending, шаг → done", () => {
    const p = applyQuizSubmission(empty, step2, allAnswers(1), now);
    expect(p.attempts.map((a) => [a.question, a.result])).toEqual([
      ["program-types/02/q1", "correct"],
      ["program-types/02/q2", "pending"],
      ["program-types/02/q3", "pending"],
    ]);
    expect(p.attempts[1]?.answer).toBe("токен — данные");
    expect(p.steps["program-types/02"]).toMatchObject({ status: "done", completedAt: now.toISOString() });
    expect(p.reviewQueue).toEqual([]);
  });

  it("неверный mcq → в очередь на завтра; sure → sure_wrong", () => {
    const p = applyQuizSubmission(empty, step2, allAnswers(0, "sure"), now);
    expect(p.reviewQueue).toEqual([
      { question: "program-types/02/q1", reason: "sure_wrong", due: "2026-12-03", intervalDays: 1 },
    ]);
    const unsure = applyQuizSubmission(empty, step2, allAnswers(0, "guess"), now);
    expect(unsure.reviewQueue[0]?.reason).toBe("wrong");
  });

  it("верный ответ на вопрос из очереди удваивает интервал, ошибка — сбрасывает", () => {
    const queued = {
      ...empty,
      reviewQueue: [{ question: "program-types/02/q1", reason: "wrong" as const, due: "2026-12-02", intervalDays: 2 }],
    };
    const ok = applyQuizSubmission(queued, step2, allAnswers(1), now);
    expect(ok.reviewQueue).toEqual([
      { question: "program-types/02/q1", reason: "wrong", due: "2026-12-06", intervalDays: 4 },
    ]);
    const bad = applyQuizSubmission(ok, step2, allAnswers(2), now);
    expect(bad.reviewQueue).toEqual([
      { question: "program-types/02/q1", reason: "wrong", due: "2026-12-03", intervalDays: 1 },
    ]);
  });

  it("попытки дописываются, а не перезаписываются", () => {
    const p = applyQuizSubmission(applyQuizSubmission(example, step2, allAnswers(1), now), step2, allAnswers(1), now);
    expect(p.attempts).toHaveLength(example.attempts.length + 6);
    expect(Progress.safeParse(p).success).toBe(true);
  });

  it.each([
    ["неизвестный вопрос", { answers: [...allAnswers(1).answers, { question: "q9", answer: 0, confidence: "sure" }] }],
    ["не на все вопросы", { answers: allAnswers(1).answers.slice(0, 2) }],
    ["два ответа на вопрос", { answers: [...allAnswers(1).answers, allAnswers(1).answers[0]] }],
    ["текст на mcq", { answers: [{ ...allAnswers(1).answers[0], answer: "B" }, ...allAnswers(1).answers.slice(1)] }],
    [
      "нет такого варианта",
      { answers: [{ ...allAnswers(1).answers[0], answer: 7 }, ...allAnswers(1).answers.slice(1)] },
    ],
    [
      "пустой open",
      { answers: [allAnswers(1).answers[0], { ...allAnswers(1).answers[1], answer: "  " }, allAnswers(1).answers[2]] },
    ],
  ])("422: %s", (_, body) => {
    // biome-ignore lint/suspicious/noExplicitAny: намеренно кривые тела
    expectError(() => applyQuizSubmission(empty, step2, body as any, now), 422);
  });
});

describe("applySelfRubric", () => {
  const submitted = applyQuizSubmission(empty, step2, allAnswers(1), now);

  it("отмечает пункты rubric, без повторов и по порядку", () => {
    const p = applySelfRubric(submitted, 1, step2, { selfRubric: [2, 0, 2] });
    expect(p.attempts[1]?.selfRubric).toEqual([0, 2]);
    expect(p.attempts[0]?.selfRubric).toBeUndefined();
  });

  it("404 для несуществующей попытки, 422 для mcq и лишних пунктов", () => {
    expectError(() => applySelfRubric(submitted, 10, step2, { selfRubric: [] }), 404);
    expectError(() => applySelfRubric(submitted, 0, step2, { selfRubric: [0] }), 422);
    expectError(() => applySelfRubric(submitted, 1, step2, { selfRubric: [3] }), 422);
  });
});

describe("applyLearnerQuestion", () => {
  it("дописывает вопрос", () => {
    const p = applyLearnerQuestion(example, { step: "program-types/02", text: "  А Token-2022?  " }, now);
    expect(p.questions.at(-1)).toEqual({ step: "program-types/02", text: "А Token-2022?", at: now.toISOString() });
  });
});
