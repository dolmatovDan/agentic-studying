import { describe, expect, it } from "vitest";
import { courseHref, parseRoute, statsHref, stepHref } from "./use-hash-route.ts";

describe("parseRoute", () => {
  it("список курсов", () => {
    expect(parseRoute("")).toEqual({ name: "home" });
    expect(parseRoute("#/")).toEqual({ name: "home" });
    expect(parseRoute("#/whatever")).toEqual({ name: "home" });
  });

  it("статистика", () => {
    expect(parseRoute(statsHref())).toEqual({ name: "stats" });
    expect(parseRoute("#/stats/")).toEqual({ name: "stats" });
    expect(parseRoute("#/stats/x")).toEqual({ name: "home" });
  });

  it("план курса", () => {
    expect(parseRoute("#/courses/solana")).toEqual({ name: "course", courseId: "solana" });
    expect(parseRoute("#/courses/solana/")).toEqual({ name: "course", courseId: "solana" });
  });

  it("шаг", () => {
    expect(parseRoute("#/courses/solana/steps/program-types/02")).toEqual({
      name: "step",
      courseId: "solana",
      subtopic: "program-types",
      step: "02",
      quiz: false,
    });
  });

  it("шаг сразу на квизе", () => {
    expect(parseRoute("#/courses/solana/steps/program-types/02/quiz")).toMatchObject({ name: "step", quiz: true });
    expect(parseRoute("#/courses/solana/steps/program-types/02/other")).toEqual({ name: "course", courseId: "solana" });
  });

  it("неполный путь шага — план курса", () => {
    expect(parseRoute("#/courses/solana/steps/program-types")).toEqual({ name: "course", courseId: "solana" });
  });

  it("битый escape — список курсов", () => {
    expect(parseRoute("#/courses/%E0%A4%A")).toEqual({ name: "home" });
  });

  it("href и разбор взаимно обратны", () => {
    expect(parseRoute(courseHref("курс 1"))).toEqual({ name: "course", courseId: "курс 1" });
    expect(parseRoute(stepHref("solana", "program-types", "02"))).toMatchObject({
      subtopic: "program-types",
      step: "02",
    });
  });
});
