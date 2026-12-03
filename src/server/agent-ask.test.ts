import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AgentJob } from "../lib/api.ts";
import { Course, Progress, Step } from "../schema/index.ts";
import { buildAskPrompt } from "./agent/ask.ts";
import { JobManager, type RunSpec } from "./agent/jobs.ts";
import { buildMistakePrompt, mistakeItems, parseMistake } from "./agent/mistake.ts";
import { createApp } from "./app.ts";

let tmp: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "agentic-studying-ask-"));
  cpSync(resolve(import.meta.dirname, "../../examples"), tmp, { recursive: true });
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

const readProgress = () => Progress.parse(JSON.parse(readFileSync(join(tmp, "solana", "progress.json"), "utf8")));

function setup(answer: (spec: RunSpec) => Promise<string>) {
  const specs: RunSpec[] = [];
  const jobs = new JobManager({
    runner: async (spec) => {
      specs.push(spec);
      return { result: await answer(spec), costUsd: 0.02 };
    },
  });
  const app = createApp({ learningDir: tmp, agent: { jobs, status: { configured: true, model: "m" } } });
  const ask = (body: object) =>
    app.request("/api/agent/jobs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "ask", course: "solana", step: "program-types/02", ...body }),
    });
  return { jobs, ask, specs, app };
}

describe("вопрос по слайду", () => {
  it("записывает вопрос со слайдом, агент отвечает в режиме answer, ответ сохраняется", async () => {
    const { jobs, ask, specs } = setup(async () => "  Потому что **так** устроен loader.  ");
    const before = readProgress().questions.length;
    const res = await ask({ slide: 1, text: "Зачем нужен ProgramData?" });
    expect(res.status).toBe(202);
    const job = (await res.json()) as AgentJob;
    expect(job).toMatchObject({ kind: "ask", course: "solana", question: before });
    await jobs.settled(job.id);

    expect(specs[0]).toMatchObject({ mode: "answer" });
    expect(specs[0]?.prompt).toContain("Зачем нужен ProgramData?");
    expect(specs[0]?.prompt).toContain("Вопрос задан на слайде 2");
    const q = readProgress().questions[before];
    expect(q).toMatchObject({ step: "program-types/02", slide: 1, text: "Зачем нужен ProgramData?" });
    expect(q?.answer).toBe("Потому что **так** устроен loader.");
    expect(jobs.get(job.id)?.status).toBe("done");
  });

  it("цитата со слайда сохраняется в вопросе и попадает в промпт", async () => {
    const { jobs, ask, specs } = setup(async () => "Ответ.");
    const before = readProgress().questions.length;
    const res = await ask({ slide: 1, text: "Почему так?", quote: "  Программа не хранит\nсостояние  " });
    const job = (await res.json()) as AgentJob;
    await jobs.settled(job.id);
    expect(specs[0]?.prompt).toContain("выделил на слайде этот фрагмент");
    expect(specs[0]?.prompt).toContain("> Программа не хранит\n> состояние");
    expect(readProgress().questions[before]).toMatchObject({
      text: "Почему так?",
      quote: "Программа не хранит\nсостояние",
    });
  });

  it("цитата из прошлого ответа помечена как цитата ответа", async () => {
    const { jobs, ask, specs } = setup(async () => "Ответ.");
    const job = (await (
      await ask({ text: "А это почему?", quote: "loader хранит код", quoteFrom: "answer" })
    ).json()) as AgentJob;
    await jobs.settled(job.id);
    expect(specs[0]?.prompt).toContain("процитировал фрагмент твоего прошлого ответа");
    expect(specs[0]?.prompt).toContain("> loader хранит код");
  });

  it("контекст цитаты: строки кода, текст вокруг, исходный ответ целиком", async () => {
    const { jobs, ask, specs } = setup(async () => "Первый ответ про **loader** и ещё много текста.");
    const first = (await (await ask({ slide: 1, text: "Что такое loader?" })).json()) as AgentJob;
    await jobs.settled(first.id);
    const qi = readProgress().questions.length - 1;

    const code = (await (
      await ask({
        slide: 1,
        text: "Что тут?",
        quote: "let x = 1;\nlet y = 2;",
        quoteContext: { lines: [4, 5], block: 2, blocks: 3 },
      })
    ).json()) as AgentJob;
    await jobs.settled(code.id);
    expect(specs[1]?.prompt).toContain("Где: строки 4–5 блока кода №2 из 3 на слайде");
    expect(specs[1]?.prompt).toContain("> let x = 1;\n> let y = 2;");

    const text = (await (
      await ask({
        slide: 1,
        text: "Какой poll?",
        quote: "poll",
        quoteContext: { before: "воркер вызывает ", after: " у таски" },
      })
    ).json()) as AgentJob;
    await jobs.settled(text.id);
    expect(specs[2]?.prompt).toContain("«…воркер вызывает ⟦poll⟧ у таски…»");

    const fromAnswer = (await (
      await ask({ text: "Почему?", quote: "много текста", quoteFrom: "answer", quoteContext: { question: qi } })
    ).json()) as AgentJob;
    await jobs.settled(fromAnswer.id);
    expect(specs[3]?.prompt).toContain("Это из ответа на вопрос «Что такое loader?». Ответ целиком:");
    expect(specs[3]?.prompt).toContain("> Первый ответ про **loader** и ещё много текста.");
  });

  it("картинка: загрузка, отдача, путь в промпте; чужие имена и типы отклоняются", async () => {
    const { jobs, ask, specs, app } = setup(async () => "Ответ.");
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const upload = (f: File) => {
      const form = new FormData();
      form.append("file", f);
      return app.request("/api/courses/solana/attachments", { method: "POST", body: form });
    };
    const res = await upload(new File([png], "shot.png", { type: "image/png" }));
    expect(res.status).toBe(200);
    const { name } = (await res.json()) as { name: string };
    expect(name).toMatch(/^\d{4}-\d{2}-\d{2}-[0-9a-f]{8}\.png$/);

    const got = await app.request(`/api/courses/solana/attachments/${name}`);
    expect(got.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(png);

    const before = readProgress().questions.length;
    const job = (await (await ask({ slide: 1, text: "Что на скрине?", images: [name] })).json()) as AgentJob;
    await jobs.settled(job.id);
    expect(specs[0]?.prompt).toContain(join(tmp, "_attachments", "solana", name));
    expect(readProgress().questions[before]).toMatchObject({ images: [name] });

    expect((await upload(new File(["x"], "a.txt", { type: "text/plain" }))).status).toBe(422);
    expect((await ask({ text: "?!", images: ["../../etc/passwd"] })).status).toBe(400);
    expect((await ask({ text: "где?", images: ["2026-01-01-deadbeef.png"] })).status).toBe(422);
    expect((await app.request("/api/courses/solana/attachments/..%2Fprogress.json")).status).toBe(400);
  });

  it("ошибка агента — вопрос остаётся без ответа (ответит /review)", async () => {
    const { jobs, ask } = setup(async () => {
      throw new Error("rate_limit");
    });
    const job = (await (await ask({ text: "Вопрос без слайда" })).json()) as AgentJob;
    await jobs.settled(job.id);
    expect(jobs.get(job.id)).toMatchObject({ status: "error", error: "rate_limit" });
    const q = readProgress().questions.at(-1);
    expect(q).toMatchObject({ text: "Вопрос без слайда" });
    expect(q?.slide).toBeUndefined();
    expect(q?.answer).toBeUndefined();
  });

  it("пустой ответ — ошибка задачи", async () => {
    const { jobs, ask } = setup(async () => "   ");
    const job = (await (await ask({ text: "?" + "!" })).json()) as AgentJob;
    await jobs.settled(job.id);
    expect(jobs.get(job.id)?.status).toBe("error");
  });

  it("проверки: слайда нет, шага нет, второй вопрос пока идёт первый", async () => {
    let release = () => {};
    const { ask } = setup(() => new Promise((r) => (release = () => r("ok"))));
    expect((await ask({ slide: 99, text: "вопрос" })).status).toBe(422);
    expect((await ask({ step: "program-types/09", text: "вопрос" })).status).toBe(404);
    expect((await ask({ text: "первый" })).status).toBe(202);
    expect((await ask({ text: "второй" })).status).toBe(409);
    release();
  });
});

describe("buildAskPrompt", () => {
  it("слайд, оглавление, источники и прошлые ответы", () => {
    const dir = resolve(import.meta.dirname, "../../examples/solana");
    const course = Course.parse(JSON.parse(readFileSync(join(dir, "course.json"), "utf8")));
    const step = Step.parse(JSON.parse(readFileSync(join(dir, "program-types/02.json"), "utf8")));
    const progress = Progress.parse({
      schemaVersion: 1,
      course: "solana",
      questions: [
        { step: "program-types/02", text: "Старый вопрос", at: "2026-12-01T10:00:00Z", answer: "Старый ответ" },
        { step: "program-types/01", text: "Чужой шаг", at: "2026-12-01T10:00:00Z", answer: "x" },
      ],
    });
    const p = buildAskPrompt({
      course,
      step,
      stepFile: "/v/02.json",
      vaultDir: "/v",
      slide: 0,
      text: "Мой вопрос",
      progress,
    });
    expect(p).toContain(`→ 1. ${step.slides[0]?.title}`);
    expect(p).toContain("/v/02.json");
    expect(p).toContain("> Мой вопрос");
    expect(p).toContain("В: Старый вопрос");
    expect(p).not.toContain("Чужой шаг");
  });
});

describe("автопроверка квиза (grade)", () => {
  it("проверяет ожидающие открытые ответы шага и обновляет очередь повторения", async () => {
    const { jobs, app, specs } = setup(async () =>
      [
        "## Ответ 1",
        "ВЕРДИКТ: partial",
        "КРИТЕРИИ: 1, 3, 9",
        "Не хватило про loader.",
        "## Ответ 2",
        "ВЕРДИКТ: wrong",
        "КРИТЕРИИ: нет",
        "Главной мысли нет.",
      ].join("\n"),
    );
    const post = (path: string, body: object) =>
      app.request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const sub = await post("/api/courses/solana/progress/steps/program-types/02/quiz", {
      answers: [
        { question: "q1", answer: 0, confidence: "sure" },
        { question: "q2", answer: "программа и данные раздельно", confidence: "unsure" },
        { question: "q3", answer: "не знаю", confidence: "guess" },
      ],
    });
    expect(sub.status).toBe(200);
    const before = readProgress();
    const pending = before.attempts.flatMap((a, i) => (a.result === "pending" ? [i] : []));
    expect(pending.length).toBeGreaterThan(0);

    const res = await post("/api/agent/jobs", { kind: "grade", course: "solana", step: "program-types/02" });
    expect(res.status).toBe(202);
    const job = (await res.json()) as AgentJob;
    await jobs.settled(job.id);
    expect(jobs.get(job.id)?.status).toBe("done");
    expect(specs[0]).toMatchObject({ mode: "answer" });
    expect(specs[0]?.prompt).toContain("программа и данные раздельно");

    const after = readProgress();
    const graded = after.attempts[pending[0] as number];
    expect(graded).toMatchObject({ result: "partial", review: { verdict: "partial", rubricMet: [0, 2] } });
    expect(graded?.review?.feedback).toBe("Не хватило про loader.");
    expect(after.reviewQueue.some((r) => r.question === graded?.question && r.reason === "partial")).toBe(true);

    // повторно — нечего проверять
    expect((await post("/api/agent/jobs", { kind: "grade", course: "solana", step: "program-types/02" })).status).toBe(
      422,
    );
  });
});

describe("разбор ошибки «уверен, но ошибся» (mistake)", () => {
  const stepFile = (id: string) =>
    Step.parse(JSON.parse(readFileSync(join(tmp, "solana", "program-types", `${id}.json`), "utf8")));
  const post = (app: ReturnType<typeof setup>["app"], path: string, body: object) =>
    app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  it("берёт только последнюю попытку «уверен + неверно» без разбора; промпт и разбор ответа", () => {
    const step = stepFile("01");
    const p = readProgress();
    const items = mistakeItems(p, step);
    // q1 — mcq, уверен и неверно; q2 — partial, не трогаем.
    expect(items.map((i) => [i.attempt, i.question.id, i.answer])).toEqual([[0, "q1", 0]]);
    const withNote = {
      ...p,
      attempts: p.attempts.map((a, i) => (i === 0 ? { ...a, mistake: { text: "x", at: a.at } } : a)),
    };
    expect(mistakeItems(withNote, step)).toEqual([]);

    const prompt = buildMistakePrompt(step, items);
    expect(prompt).toContain(`Шаг «${step.title}» — цель: ${step.goal}`);
    expect(prompt).toContain(`### 1. ${step.slides[0]?.title}`);
    expect(prompt).toContain("A. Состояние программы — выбрал ученик");
    expect(prompt).toContain("B. Исполняемый код (или ссылка на него) — верный");
    expect(prompt).toContain("## Ответ N");

    expect(parseMistake("## Ответ 1\nТы думаешь, что программа хранит данные.\n", items)).toEqual([
      { attempt: 0, text: "Ты думаешь, что программа хранит данные." },
    ]);
    // один ответ без заголовка — весь текст
    expect(parseMistake("Просто разбор.", items)).toEqual([{ attempt: 0, text: "Просто разбор." }]);
    expect(() => parseMistake("## Ответ 1\n\n## Ответ 2\nчто-то", items)).toThrow(/ответ 1/);
  });

  it("пишет разбор в попытку; повторный запуск — 422", async () => {
    const { jobs, app, specs } = setup(async () => "## Ответ 1\nТы спутал **код** и состояние.");
    const res = await post(app, "/api/agent/jobs", { kind: "mistake", course: "solana", step: "program-types/01" });
    expect(res.status).toBe(202);
    const job = (await res.json()) as AgentJob;
    await jobs.settled(job.id);
    expect(jobs.get(job.id)?.status).toBe("done");
    expect(specs[0]).toMatchObject({ mode: "answer", effort: "low" });

    const after = readProgress();
    expect(after.attempts[0]?.mistake?.text).toBe("Ты спутал **код** и состояние.");
    expect(after.attempts[1]?.mistake).toBeUndefined();

    const again = await post(app, "/api/agent/jobs", { kind: "mistake", course: "solana", step: "program-types/01" });
    expect(again.status).toBe(422);
  });

  it("не перезаписывает разбор, появившийся, пока агент работал", async () => {
    const file = join(tmp, "solana", "progress.json");
    const { jobs, app } = setup(async () => {
      const p = JSON.parse(readFileSync(file, "utf8"));
      p.attempts[0].mistake = { text: "Старый разбор", at: "2026-12-02T10:00:00Z" };
      writeFileSync(file, JSON.stringify(p));
      return "## Ответ 1\nНовый разбор";
    });
    const res = await post(app, "/api/agent/jobs", { kind: "mistake", course: "solana", step: "program-types/01" });
    await jobs.settled(((await res.json()) as AgentJob).id);
    expect(readProgress().attempts[0]?.mistake?.text).toBe("Старый разбор");
  });

  it("open «уверен» попадает в разбор только после проверки grade, с её вердиктом", async () => {
    const { jobs, app, specs } = setup(async (spec) =>
      spec.prompt.startsWith("Проверь")
        ? ["## Ответ 1", "ВЕРДИКТ: wrong", "КРИТЕРИИ: нет", "Перепутал владельца."].join("\n")
        : "## Ответ 1\nРазбор open.",
    );
    const sub = await post(app, "/api/courses/solana/progress/steps/program-types/01/quiz", {
      answers: [
        { question: "q1", answer: 1, confidence: "sure" },
        { question: "q2", answer: "пользователь владеет аккаунтом", confidence: "sure" },
      ],
    });
    expect(sub.status).toBe(200);
    // пока open не проверен — разбирать нечего (mcq теперь верный)
    expect(
      (await post(app, "/api/agent/jobs", { kind: "mistake", course: "solana", step: "program-types/01" })).status,
    ).toBe(422);

    const g = await post(app, "/api/agent/jobs", { kind: "grade", course: "solana", step: "program-types/01" });
    await jobs.settled(((await g.json()) as AgentJob).id);
    const m = await post(app, "/api/agent/jobs", { kind: "mistake", course: "solana", step: "program-types/01" });
    expect(m.status).toBe(202);
    await jobs.settled(((await m.json()) as AgentJob).id);

    expect(specs[1]?.prompt).toContain("> пользователь владеет аккаунтом");
    expect(specs[1]?.prompt).toContain("> Перепутал владельца.");
    const last = readProgress().attempts.at(-1);
    expect(last).toMatchObject({ result: "wrong", mistake: { text: "Разбор open." } });
  });
});
