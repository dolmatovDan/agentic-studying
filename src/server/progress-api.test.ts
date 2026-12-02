import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ApiError, QuizSubmission } from "../lib/api.ts";
import { Progress } from "../schema/index.ts";
import { createApp } from "./app.ts";

// Каждый тест — на свежей копии examples/, сами examples/ не трогаем.
let tmp: string;
let app: ReturnType<typeof createApp>;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "agentic-studying-progress-"));
  cpSync(resolve(import.meta.dirname, "../../examples"), tmp, { recursive: true });
  app = createApp({ learningDir: tmp });
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

const send = async <T = Progress>(method: string, path: string, body: unknown) => {
  const res = await app.request(path, {
    method,
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as T };
};
const onDisk = () => Progress.parse(JSON.parse(readFileSync(join(tmp, "solana", "progress.json"), "utf8")));

const base = "/api/courses/solana/progress";
const quiz: QuizSubmission = {
  answers: [
    { question: "q1", answer: 0, confidence: "sure" },
    { question: "q2", answer: "токен — это данные", confidence: "unsure" },
    { question: "q3", answer: "ничего не случится", confidence: "guess" },
  ],
};

describe("PATCH /progress/steps/:subtopic/:step", () => {
  it("сохраняет слайд и pretest", async () => {
    const { status, body } = await send("PATCH", `${base}/steps/program-types/02`, {
      slide: 3,
      pretest: { "pretest-token": 1 },
    });
    expect(status).toBe(200);
    expect(body.steps["program-types/02"]).toMatchObject({
      status: "in_progress",
      slide: 3,
      pretest: { "pretest-token": 1 },
    });
    expect(onDisk()).toEqual(body);
  });

  it("создаёт progress.json, если его не было", async () => {
    rmSync(join(tmp, "solana", "progress.json"));
    const { status, body } = await send("PATCH", `${base}/steps/program-types/01`, { slide: 1 });
    expect(status).toBe(200);
    expect(body.steps["program-types/01"]?.slide).toBe(1);
    expect(onDisk().steps["program-types/01"]?.status).toBe("in_progress");
  });

  it.each([
    ["несуществующий курс", "/api/courses/nope/progress/steps/program-types/01", {}, 404],
    ["несгенерированный шаг", `${base}/steps/program-types/03`, {}, 404],
    ["кривой параметр", `${base}/steps/program-types/1`, {}, 400],
    ["лишнее поле", `${base}/steps/program-types/01`, { status: "done" }, 400],
    ["отрицательный слайд", `${base}/steps/program-types/01`, { slide: -1 }, 400],
    ["не JSON", `${base}/steps/program-types/01`, "{", 400],
    ["слайда нет", `${base}/steps/program-types/01`, { slide: 99 }, 422],
  ])("%s → %i", async (_, path, body, status) => {
    const before = readFileSync(join(tmp, "solana", "progress.json"), "utf8");
    const res = await send<ApiError>("PATCH", path, body);
    expect(res.status).toBe(status);
    expect(res.body.error).toBeTruthy();
    expect(readFileSync(join(tmp, "solana", "progress.json"), "utf8")).toBe(before);
  });

  it("422, если progress.json на диске битый", async () => {
    writeFileSync(join(tmp, "solana", "progress.json"), JSON.stringify({ schemaVersion: 1, course: "Solana!" }));
    const res = await send<ApiError>("PATCH", `${base}/steps/program-types/01`, { slide: 0 });
    expect(res.status).toBe(422);
    expect(res.body.issues?.length).toBeGreaterThan(0);
  });

  it("422, если файл шага не проходит схему", async () => {
    writeFileSync(join(tmp, "solana", "program-types", "02.json"), "{}");
    expect((await send("PATCH", `${base}/steps/program-types/02`, { slide: 0 })).status).toBe(422);
  });
});

describe("POST /progress/steps/:subtopic/:step/quiz", () => {
  it("считает результат, ставит шаг done и пишет очередь повторения", async () => {
    const before = onDisk();
    const { status, body } = await send("POST", `${base}/steps/program-types/02/quiz`, quiz);
    expect(status).toBe(200);
    expect(body.steps["program-types/02"]?.status).toBe("done");
    expect(body.attempts.slice(before.attempts.length).map((a) => [a.question, a.result, a.confidence])).toEqual([
      ["program-types/02/q1", "wrong", "sure"],
      ["program-types/02/q2", "pending", "unsure"],
      ["program-types/02/q3", "pending", "guess"],
    ]);
    expect(body.reviewQueue.at(-1)).toMatchObject({
      question: "program-types/02/q1",
      reason: "sure_wrong",
      intervalDays: 1,
    });
    expect(onDisk()).toEqual(body);
  });

  it("422, если ответили не на все вопросы", async () => {
    const res = await send<ApiError>("POST", `${base}/steps/program-types/02/quiz`, { answers: quiz.answers.slice(1) });
    expect(res.status).toBe(422);
    expect(res.body.error).toContain("q1");
  });

  it("400 для неизвестной уверенности", async () => {
    const answers = quiz.answers.map((a) => ({ ...a, confidence: "maybe" }));
    expect((await send("POST", `${base}/steps/program-types/02/quiz`, { answers })).status).toBe(400);
  });

  it("404 для несгенерированного шага", async () => {
    expect((await send("POST", `${base}/steps/program-types/04/quiz`, quiz)).status).toBe(404);
  });
});

describe("PATCH /progress/attempts/:index", () => {
  it("отмечает self-rubric у открытого ответа", async () => {
    const { body } = await send("PATCH", `${base}/attempts/1`, { selfRubric: [1, 0] });
    expect(body.attempts[1]?.selfRubric).toEqual([0, 1]);
    expect(onDisk().attempts[1]?.selfRubric).toEqual([0, 1]);
  });

  it.each([
    ["несуществующая попытка", "/attempts/99", { selfRubric: [] }, 404],
    ["mcq-попытка", "/attempts/0", { selfRubric: [0] }, 422],
    ["пункта rubric нет", "/attempts/1", { selfRubric: [5] }, 422],
    ["кривой индекс", "/attempts/x", { selfRubric: [] }, 400],
    ["нет selfRubric", "/attempts/1", {}, 400],
  ])("%s → %i", async (_, path, body, status) => {
    expect((await send("PATCH", `${base}${path}`, body)).status).toBe(status);
  });
});

describe("POST /progress/questions", () => {
  it("сохраняет вопрос ученика", async () => {
    const { status, body } = await send("POST", `${base}/questions`, {
      step: "program-types/02",
      text: "А Token-2022?",
    });
    expect(status).toBe(200);
    expect(body.questions.at(-1)).toMatchObject({ step: "program-types/02", text: "А Token-2022?" });
  });

  it.each([
    ["пустой текст", { step: "program-types/02", text: "   " }, 400],
    ["кривой ключ шага", { step: "../02", text: "?" }, 400],
    ["несгенерированный шаг", { step: "program-types/03", text: "?" }, 404],
  ])("%s → %i", async (_, body, status) => {
    expect((await send("POST", `${base}/questions`, body)).status).toBe(status);
  });
});

describe("параллельные запросы", () => {
  it("не теряют изменений и не оставляют временных файлов", async () => {
    const n = 20;
    const results = await Promise.all([
      ...Array.from({ length: n }, (_, i) =>
        send("POST", `${base}/questions`, { step: "program-types/01", text: `вопрос ${i}` }),
      ),
      send("POST", `${base}/steps/program-types/02/quiz`, quiz),
      send("PATCH", `${base}/steps/program-types/02`, { slide: 2 }),
      send("PATCH", `${base}/attempts/1`, { selfRubric: [0, 1] }),
    ]);
    expect(results.map((r) => r.status)).toEqual(Array(n + 3).fill(200));

    const final = onDisk();
    const texts = final.questions.map((q) => q.text);
    for (let i = 0; i < n; i++) expect(texts).toContain(`вопрос ${i}`);
    expect(final.attempts).toHaveLength(2 + 3);
    expect(final.steps["program-types/02"]).toMatchObject({ status: "done", slide: 2 });
    expect(final.attempts[1]?.selfRubric).toEqual([0, 1]);
    expect(readdirSync(join(tmp, "solana")).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });
});
