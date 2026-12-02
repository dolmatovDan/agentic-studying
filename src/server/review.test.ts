import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Progress, Step } from "../schema/index.ts";
import { ProgressError } from "./progress.ts";
import { applyReview, ReviewResults } from "./review.ts";

const step02 = Step.parse(JSON.parse(readFileSync("examples/solana/program-types/02.json", "utf8")));
const steps = (key: string) => (key === "program-types/02" ? step02 : undefined);
const now = new Date(2026, 11, 2, 20, 0); // 2 декабря, локальное время

const at = "2026-12-02T19:00:00+03:00";
function progress(over: Partial<Progress> = {}): Progress {
  return Progress.parse({
    schemaVersion: 1,
    course: "solana",
    attempts: [
      { question: "program-types/02/q1", at, answer: 1, confidence: "sure", result: "correct" },
      { question: "program-types/02/q2", at, answer: "токен — это аккаунт", confidence: "sure", result: "pending" },
      { question: "program-types/02/q3", at, answer: "не знаю", confidence: "guess", result: "pending" },
    ],
    questions: [{ step: "program-types/02", text: "Чем Token-2022 отличается?", at }],
    ...over,
  });
}
const results = (r: unknown) => ReviewResults.parse(r);

describe("applyReview", () => {
  it("записывает проверку и ставит частичный и неверный ответ в очередь", () => {
    const p = applyReview(
      progress(),
      steps,
      results({
        grades: [
          { attempt: 1, verdict: "partial", rubricMet: [1, 1], feedback: "Не хватает про stateless." },
          { attempt: 2, verdict: "wrong", rubricMet: [], feedback: "Данные остаются." },
        ],
      }),
      now,
    );
    expect(p.attempts[1]).toMatchObject({ result: "partial", review: { verdict: "partial", rubricMet: [1] } });
    expect(p.attempts[2]?.result).toBe("wrong");
    expect(p.reviewQueue).toEqual([
      { question: "program-types/02/q2", reason: "partial", due: "2026-12-03", intervalDays: 1 },
      { question: "program-types/02/q3", reason: "wrong", due: "2026-12-03", intervalDays: 1 },
    ]);
  });

  it("уверенный неверный ответ — sure_wrong", () => {
    const p = applyReview(
      progress(),
      steps,
      results({ grades: [{ attempt: 1, verdict: "wrong", rubricMet: [], feedback: "x" }] }),
      now,
    );
    expect(p.reviewQueue[0]?.reason).toBe("sure_wrong");
  });

  it("верный ответ на вопрос из очереди удваивает интервал", () => {
    const p = applyReview(
      progress({
        reviewQueue: [{ question: "program-types/02/q2", reason: "partial", due: "2026-12-02", intervalDays: 2 }],
      }),
      steps,
      results({ grades: [{ attempt: 1, verdict: "correct", rubricMet: [0, 1], feedback: "Да." }] }),
      now,
    );
    expect(p.reviewQueue).toEqual([
      { question: "program-types/02/q2", reason: "partial", due: "2026-12-06", intervalDays: 4 },
    ]);
  });

  it("отвечает на вопрос ученика", () => {
    const p = applyReview(progress(), steps, results({ answers: [{ question: 0, answer: "Расширения." }] }), now);
    expect(p.questions[0]).toMatchObject({ answer: "Расширения.", answeredAt: now.toISOString() });
  });

  it("ошибки входных данных", () => {
    const run = (r: unknown) => () => applyReview(progress(), steps, results(r), now);
    expect(run({ grades: [{ attempt: 0, verdict: "correct", rubricMet: [], feedback: "x" }] })).toThrow(ProgressError); // уже проверена
    expect(run({ grades: [{ attempt: 9, verdict: "correct", rubricMet: [], feedback: "x" }] })).toThrow(/нет/);
    expect(run({ grades: [{ attempt: 1, verdict: "correct", rubricMet: [7], feedback: "x" }] })).toThrow(/rubric/);
    expect(run({ answers: [{ question: 3, answer: "x" }] })).toThrow(/нет/);
    expect(() =>
      applyReview(
        progress({ questions: [{ step: "program-types/02", text: "?", at, answer: "уже", answeredAt: at }] }),
        steps,
        results({ answers: [{ question: 0, answer: "x" }] }),
        now,
      ),
    ).toThrow(/уже есть ответ/);
  });
});
