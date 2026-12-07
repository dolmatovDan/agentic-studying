import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { ApiError, CourseDetailResponse, CourseListResponse, StepResponse } from "../lib/api.ts";
import { createApp } from "./app.ts";

// То же, что LEARNING_DIR=examples.
const app = createApp({ learningDir: resolve(import.meta.dirname, "../../examples") });
const get = async <T>(path: string) => {
  const res = await app.request(path);
  return { status: res.status, body: (await res.json()) as T };
};

describe("GET /api/courses", () => {
  it("возвращает курс Solana со счётчиком шагов", async () => {
    const { status, body } = await get<CourseListResponse>("/api/courses");
    expect(status).toBe(200);
    expect(body.invalid).toEqual([]);
    expect(body.courses).toEqual([
      expect.objectContaining({ id: "solana", title: "Solana", generated: 2, planned: 4, done: 1 }),
    ]);
  });
});

describe("GET /api/courses/:id", () => {
  it("курс, прогресс и сгенерированные шаги", async () => {
    const { status, body } = await get<CourseDetailResponse>("/api/courses/solana");
    expect(status).toBe(200);
    expect(body.course.id).toBe("solana");
    expect(body.generated).toEqual(["program-types/01", "program-types/02"]);
    expect(body.progress.steps["program-types/01"]?.status).toBe("done");
    expect(body.progress.steps["program-types/02"]?.status).toBe("in_progress");
  });

  it("404 для несуществующего курса", async () => {
    const { status } = await get<ApiError>("/api/courses/nope");
    expect(status).toBe(404);
  });

  it.each(["..%2F..%2Fetc", "%2e%2e%2Fsolana", "Solana", "a_b", ".hidden"])(
    "400 для небезопасного id %s",
    async (id) => {
      const { status, body } = await get<ApiError>(`/api/courses/${id}`);
      expect(status).toBe(400);
      expect(body.issues?.length).toBeGreaterThan(0);
    },
  );
});

describe("GET /api/courses/:id/steps/:subtopic/:step", () => {
  it("шаг проходит схему", async () => {
    const { status, body } = await get<StepResponse>("/api/courses/solana/steps/program-types/01");
    expect(status).toBe(200);
    expect(body).toMatchObject({ subtopic: "program-types", id: "01" });
    expect(body.slides.length).toBeGreaterThan(0);
  });

  it("404 для несгенерированного шага", async () => {
    const { status } = await get<ApiError>("/api/courses/solana/steps/program-types/03");
    expect(status).toBe(404);
  });

  it.each([
    "/api/courses/solana/steps/..%2F..%2F..%2Fpackage/01",
    "/api/courses/solana/steps/program-types/1",
    "/api/courses/solana/steps/program-types/01.json",
  ])("400 для %s", async (path) => {
    expect((await app.request(path)).status).toBe(400);
  });
});

describe("статика (npm start)", () => {
  const tmp = mkdtempSync(join(tmpdir(), "agentic-studying-static-"));
  writeFileSync(join(tmp, "index.html"), "<!doctype html><title>spa</title>");
  const prod = createApp({ learningDir: resolve(import.meta.dirname, "../../examples"), staticDir: tmp });
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  it("отдаёт index.html на любые пути фронтенда", async () => {
    const res = await prod.request("/courses/solana");
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("<title>spa</title>");
  });

  it("неизвестная ручка API — 404 JSON, а не index.html", async () => {
    const res = await prod.request("/api/nope");
    expect(res.status).toBe(404);
    expect(((await res.json()) as ApiError).error).toBeTruthy();
  });

  it("API работает и со статикой", async () => {
    expect((await prod.request("/api/courses")).status).toBe(200);
  });
});

describe("dot-сегменты в пути", () => {
  it.each(["/api/courses/..", "/api/courses/%2E%2E", "/api/courses/solana/steps/program-types/.."])(
    "%s нормализуется URL-парсером и не попадает в ручку",
    async (path) => {
      const res = await app.request(path);
      expect(res.status).toBe(404);
    },
  );
});

describe("файлы, не прошедшие схему", () => {
  const tmp = mkdtempSync(join(tmpdir(), "agentic-studying-api-"));
  cpSync(resolve(import.meta.dirname, "../../examples/solana"), join(tmp, "solana"), { recursive: true });
  writeFileSync(join(tmp, "solana", "progress.json"), JSON.stringify({ schemaVersion: 1, course: "Solana!" }));
  writeFileSync(join(tmp, "solana", "program-types", "01.json"), JSON.stringify({ schemaVersion: 1 }));
  const broken = createApp({ learningDir: tmp });
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  it("422 с issues для progress.json", async () => {
    const res = await broken.request("/api/courses/solana");
    expect(res.status).toBe(422);
    const body = (await res.json()) as ApiError;
    expect(body.issues).toContainEqual(expect.objectContaining({ file: "progress.json", path: ["course"] }));
  });

  it("422 с issues для шага", async () => {
    const res = await broken.request("/api/courses/solana/steps/program-types/01");
    expect(res.status).toBe(422);
    expect(((await res.json()) as ApiError).issues?.length).toBeGreaterThan(0);
  });

  it("пустой Progress, если progress.json нет", async () => {
    rmSync(join(tmp, "solana", "progress.json"));
    const { status, body } = await (async () => {
      const res = await broken.request("/api/courses/solana");
      return { status: res.status, body: (await res.json()) as CourseDetailResponse };
    })();
    expect(status).toBe(200);
    expect(body.progress).toEqual({
      schemaVersion: 1,
      course: "solana",
      steps: {},
      attempts: [],
      questions: [],
      reviewQueue: [],
      explanations: {},
    });
  });
});
