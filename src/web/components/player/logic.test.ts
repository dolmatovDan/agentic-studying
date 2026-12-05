import { describe, expect, it } from "vitest";
import type { Course, Progress } from "../../../schema/index.ts";
import {
  adjacentStep,
  applyStepPatch,
  dueReviews,
  localToday,
  nextPlannedStep,
  outlineStatus,
  plural,
  resumeSlide,
} from "./logic.ts";

const step = (id: string) => ({ id, title: `Шаг ${id}`, summary: "" });
const course = {
  schemaVersion: 1,
  id: "c",
  title: "Курс",
  description: "d",
  lang: "ru",
  createdAt: "2026-12-01T00:00:00+03:00",
  goals: [],
  sources: [],
  subtopics: [
    { id: "a", title: "A", summary: "", steps: [step("01"), step("02"), step("03")], sources: [] },
    { id: "b", title: "B", summary: "", steps: [step("01")], sources: [] },
  ],
} satisfies Course;

const progress = (p: Partial<Progress> = {}): Progress => ({
  schemaVersion: 1,
  course: "c",
  steps: {},
  attempts: [],
  questions: [],
  reviewQueue: [],
  explanations: {},
  ...p,
});

describe("adjacentStep", () => {
  const gen = ["a/01", "a/02", "b/01"];
  it("соседний сгенерированный шаг, через границу подтемы и мимо несгенерированных", () => {
    expect(adjacentStep(course, gen, { subtopic: "a", step: "02" }, 1)).toEqual({ subtopic: "b", step: "01" });
    expect(adjacentStep(course, gen, { subtopic: "b", step: "01" }, -1)).toEqual({ subtopic: "a", step: "02" });
    expect(adjacentStep(course, gen, { subtopic: "a", step: "01" }, -1)).toBeUndefined();
    expect(adjacentStep(course, gen, { subtopic: "b", step: "01" }, 1)).toBeUndefined();
  });
});

describe("nextPlannedStep", () => {
  it("следующий шаг подтемы", () => {
    expect(nextPlannedStep(course, ["a/01", "a/02"], { subtopic: "a", step: "01" })).toEqual({
      ref: { subtopic: "a", step: "02" },
      generated: true,
    });
  });

  it("не перепрыгивает несгенерированный шаг", () => {
    expect(nextPlannedStep(course, ["a/02", "b/01"], { subtopic: "a", step: "02" })).toEqual({
      ref: { subtopic: "a", step: "03" },
      generated: false,
    });
  });

  it("переходит в следующую подтему", () => {
    expect(nextPlannedStep(course, ["b/01"], { subtopic: "a", step: "03" })).toEqual({
      ref: { subtopic: "b", step: "01" },
      generated: true,
    });
  });

  it("нет следующего — undefined", () => {
    expect(nextPlannedStep(course, [], { subtopic: "b", step: "01" })).toBeUndefined();
    expect(nextPlannedStep(course, ["a/01"], { subtopic: "x", step: "01" })).toBeUndefined();
  });
});

describe("outlineStatus", () => {
  const p = progress({
    steps: { "a/01": { status: "done", slide: 0, pretest: {}, startedAt: "2026-12-01T00:00:00Z" } },
  });
  const gen = new Set(["a/01", "a/02", "a/03"]);
  it("статусы", () => {
    expect(outlineStatus("a/01", "a/02", gen, p)).toBe("done");
    expect(outlineStatus("a/02", "a/02", gen, p)).toBe("now");
    expect(outlineStatus("a/03", "a/02", gen, p)).toBe("open");
    expect(outlineStatus("b/01", "a/02", gen, p)).toBe("locked");
  });
});

describe("dueReviews", () => {
  it("считает вопросы со сроком не позже сегодня и называет шаги", () => {
    const p = progress({
      reviewQueue: [
        { question: "a/01/q1", reason: "wrong", due: "2026-12-01", intervalDays: 1 },
        { question: "a/01/q2", reason: "partial", due: "2026-12-02", intervalDays: 1 },
        { question: "a/02/q1", reason: "scheduled", due: "2026-12-03", intervalDays: 2 },
      ],
    });
    expect(dueReviews(course, p, "2026-12-02")).toEqual({ count: 2, steps: ["Шаг 01"] });
    expect(dueReviews(course, p, "2026-11-30")).toEqual({ count: 0, steps: [] });
  });

  it("localToday — локальная дата", () => {
    expect(localToday(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });
});

describe("plural", () => {
  const f = ["вопрос", "вопроса", "вопросов"] as const;
  it.each([
    [1, "вопрос"],
    [2, "вопроса"],
    [5, "вопросов"],
    [11, "вопросов"],
    [12, "вопросов"],
    [21, "вопрос"],
    [24, "вопроса"],
  ])("%i → %s", (n, w) => expect(plural(n, f)).toBe(w));
});

describe("прогресс шага", () => {
  it("resumeSlide берёт сохранённый слайд в пределах шага", () => {
    const p = progress({ steps: { "a/01": { status: "in_progress", slide: 7, pretest: {}, startedAt: "x" } } });
    expect(resumeSlide(p, "a/01", 5)).toBe(4);
    expect(resumeSlide(p, "a/01", 10)).toBe(7);
    expect(resumeSlide(p, "a/02", 5)).toBe(0);
  });

  it("applyStepPatch создаёт запись и сливает pretest", () => {
    const now = "2026-12-02T10:00:00.000Z";
    const p1 = applyStepPatch(progress(), "a/01", { slide: 2 }, now);
    expect(p1.steps["a/01"]).toEqual({ status: "in_progress", slide: 2, pretest: {}, startedAt: now });
    const p2 = applyStepPatch(p1, "a/01", { pretest: { x: 1 } }, "later");
    const p3 = applyStepPatch(p2, "a/01", { pretest: { y: 0 } }, "later");
    expect(p3.steps["a/01"]).toEqual({ status: "in_progress", slide: 2, pretest: { x: 1, y: 0 }, startedAt: now });
  });
});
