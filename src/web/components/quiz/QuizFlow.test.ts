import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import step1Raw from "../../../../examples/solana/program-types/01.json?raw";
import step2Raw from "../../../../examples/solana/program-types/02.json?raw";
import progressRaw from "../../../../examples/solana/progress.json?raw";
import { Progress, Step } from "../../../schema/index.ts";
import { QuizFlow } from "./QuizFlow.tsx";
import { hasAttempts, lastAttempts, plural, summarize } from "./quiz-data.ts";

const step1 = Step.parse(JSON.parse(step1Raw));
const step2 = Step.parse(JSON.parse(step2Raw));
const progress = Progress.parse(JSON.parse(progressRaw));

const render = (step: Step, p: Progress) =>
  renderToString(
    createElement(QuizFlow, {
      courseId: "solana",
      step,
      progress: p,
      onProgress: () => {},
      onFinish: () => {},
      inKonspekt: false,
    }),
  );

describe("quiz-data", () => {
  it("последняя попытка по каждому вопросу шага", () => {
    const items = lastAttempts(progress, step1);
    expect(items.map((r) => [r.question.id, r.index, r.attempt?.result])).toEqual([
      ["q1", 0, "wrong"],
      ["q2", 1, "partial"],
    ]);
    expect(hasAttempts(progress, step1)).toBe(true);
    expect(hasAttempts(progress, step2)).toBe(false);
  });

  it("сводка разбора", () => {
    expect(summarize(lastAttempts(progress, step1))).toEqual({ mcqOk: 0, mcqTotal: 1, pending: 0, sureWrong: 1 });
  });

  it("plural", () => {
    const forms: [string, string, string] = ["вопрос", "вопроса", "вопросов"];
    expect([1, 3, 5, 11, 21, 22].map((n) => plural(n, forms))).toEqual([
      "1 вопрос",
      "3 вопроса",
      "5 вопросов",
      "11 вопросов",
      "21 вопрос",
      "22 вопроса",
    ]);
  });
});

describe("QuizFlow", () => {
  it("несданный шаг — квиз: варианты, textarea, плашка origin, уверенность, кнопка неактивна", () => {
    const html = render(step2, progress);
    expect(html).toContain("Проверим понимание");
    expect(html).toContain("3 вопроса");
    expect(html).toContain("Только программа — владелец аккаунта");
    expect(html.match(/<textarea/g)).toHaveLength(2);
    expect(html).toContain("↺ Шаг 1 · Модель аккаунтов");
    expect(html.match(/Не уверен/g)).toHaveLength(3);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Проверить<\/button>/);
  });

  it("сданный шаг — сразу разбор последней попытки", () => {
    const html = render(step1, progress);
    expect(html).toContain("Как прошло");
    expect(html).toContain("0 / 1");
    expect(html).toContain("✗ Неверно");
    expect(html).toContain("ты был уверен");
    expect(html).toContain("◐ Частично · проверено в /review");
    expect(html).toContain("Эталон:");
    expect(html).toContain("Остались вопросы по шагу?");
    expect(html).toContain("Пройти квиз заново");
    expect(html).toContain("Дальше →");
    // selfRubric [0] из progress.json — первый пункт отмечен.
    expect(html.match(/type="checkbox"[^>]*checked=""/g)).toHaveLength(1);
  });

  it("open без проверки /review — «Ждёт проверки»", () => {
    const at = "2026-12-02T10:00:00Z";
    const p = Progress.parse({
      ...progress,
      attempts: [
        ...progress.attempts,
        { question: "program-types/02/q1", at, answer: 1, confidence: "sure", result: "correct" },
        { question: "program-types/02/q2", at, answer: "токен — данные", confidence: "unsure", result: "pending" },
        { question: "program-types/02/q3", at, answer: "останутся", confidence: "guess", result: "pending" },
      ],
    });
    const html = render(step2, p);
    expect(html).toContain("1 / 1");
    expect(html.match(/Ждёт проверки — пока сверь сам/g)).toHaveLength(2);
    expect(html).toContain("токен — данные");
  });
});
