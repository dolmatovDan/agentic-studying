import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AgentJob, ReviewAnswerResponse, ReviewSessionResponse, StatsResponse } from "../lib/api.ts";
import { CourseCards, Progress } from "../schema/index.ts";
import { JobManager, type RunSpec } from "./agent/jobs.ts";
import { createApp } from "./app.ts";
import { localDate } from "./progress.ts";

let tmp: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "agentic-studying-cards-"));
  cpSync(resolve(import.meta.dirname, "../../examples"), tmp, { recursive: true });
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

const progressFile = () => join(tmp, "solana", "progress.json");
const cardsFile = () => join(tmp, "solana", "cards.json");
const readProgress = () => Progress.parse(JSON.parse(readFileSync(progressFile(), "utf8")));
const readCards = () => CourseCards.parse(JSON.parse(readFileSync(cardsFile(), "utf8")));

const card = (q: string) =>
  [
    "=== КАРТОЧКА ===",
    `ВОПРОС: ${q}`,
    "ЭТАЛОН: Код и данные разделены, состояние — в аккаунтах данных.",
    "КРИТЕРИИ:",
    "- код и данные разделены",
    "- состояние в отдельных аккаунтах",
    "=== КОНЕЦ ===",
  ].join("\n");

function setup(answer: (spec: RunSpec) => string) {
  const specs: RunSpec[] = [];
  const jobs = new JobManager({
    runner: async (spec) => {
      specs.push(spec);
      return { result: answer(spec), costUsd: 0.03 };
    },
  });
  const app = createApp({ learningDir: tmp, agent: { jobs, status: { configured: true, model: "m" } } });
  const send = (method: string, path: string, body?: unknown) =>
    app.request(path, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const run = async (body: object) => {
    const res = await send("POST", "/api/agent/jobs", { course: "solana", step: "program-types/02", ...body });
    expect(res.status).toBe(202);
    const job = (await res.json()) as AgentJob;
    await jobs.settled(job.id);
    return jobs.get(job.id) as AgentJob;
  };
  const makeCard = async (question: number) => {
    const res = await send("POST", "/api/agent/jobs", { kind: "card", course: "solana", question });
    expect(res.status).toBe(202);
    const job = (await res.json()) as AgentJob;
    await jobs.settled(job.id);
    return jobs.get(job.id) as AgentJob;
  };
  return { app, jobs, specs, send, run, makeCard };
}

describe("карточки повторения из вопросов ученика", () => {
  it("ask карточку не делает; по просьбе — карточка в cards.json и в очереди на завтра, видна в сессии в срок", async () => {
    const answers = ["Потому что loader.", card("Где хранится состояние программы?")];
    const { run, makeCard, specs, send, app } = setup(() => answers.shift() as string);
    await run({ kind: "ask", slide: 1, text: "Зачем нужен ProgramData?" });
    expect(specs[0]?.prompt).not.toContain("КАРТОЧКА");
    expect(readProgress().questions.at(-1)?.card).toBeUndefined();
    expect(existsSync(cardsFile())).toBe(false);

    const question = readProgress().questions.length - 1;
    const make = () => send("POST", "/api/agent/jobs", { kind: "card", course: "solana", question });
    expect((await makeCard(question)).status).toBe("done");
    expect(specs[1]?.prompt).toContain("> Зачем нужен ProgramData?");
    expect(specs[1]?.prompt).toContain("> Потому что loader.");
    expect((await make()).status).toBe(409);

    const p = readProgress();
    const q = p.questions.at(-1);
    expect(q?.answer).toBe("Потому что loader.");
    const cards = readCards().cards;
    expect(cards).toHaveLength(1);
    const c = cards[0];
    expect(c).toMatchObject({
      step: "program-types/02",
      from: { kind: "question", at: q?.at },
      question: { type: "open", prompt: "Где хранится состояние программы?", id: c?.id },
    });
    expect(q?.card).toBe(c?.id);
    const key = `program-types/02/${c?.id}`;
    const item = p.reviewQueue.find((r) => r.question === key);
    expect(item).toMatchObject({ reason: "question", intervalDays: 1 });
    expect(item?.due).toBe(localDate(new Date(), 1));

    // до срока в сессии нет, в срок — есть
    const ids = async () =>
      ((await (await app.request("/api/review")).json()) as ReviewSessionResponse).cards.map((x) => x.id);
    expect(await ids()).not.toContain(`c:solana:${key}`);
    const raw = JSON.parse(readFileSync(progressFile(), "utf8"));
    for (const r of raw.reviewQueue) if (r.question === key) r.due = "2020-01-01";
    writeFileSync(progressFile(), JSON.stringify(raw));
    const session = (await (await app.request("/api/review")).json()) as ReviewSessionResponse;
    const got = session.cards.find((x) => x.id === `c:solana:${key}`);
    expect(got).toMatchObject({
      reason: "question",
      question: { type: "open", prompt: "Где хранится состояние программы?" },
      source: { kind: "course", course: "solana", href: "#/courses/solana/steps/program-types/02" },
    });

    // ответ в сессии: попытка и новый срок; статистика читается
    const ans = await send("POST", "/api/review/answer", { card: got?.id, answer: "в аккаунтах", grade: "correct" });
    expect(ans.status).toBe(200);
    expect(((await ans.json()) as ReviewAnswerResponse).days).toBe(2);
    expect(readProgress().attempts.at(-1)).toMatchObject({ question: key, result: "correct" });
    const stats = await app.request("/api/stats");
    expect(stats.status).toBe(200);
    expect(((await stats.json()) as StatsResponse).skipped).toEqual([]);
  });

  it("битый блок — ошибка задачи, карточки нет; вопрос без ответа — 422", async () => {
    const answers = ["Ответ.", "=== КАРТОЧКА ===\nВОПРОС: обрыв"];
    const { run, makeCard, send } = setup(() => answers.shift() as string);
    await run({ kind: "ask", text: "Почему так?" });
    const question = readProgress().questions.length - 1;
    expect((await makeCard(question)).status).toBe("error");
    expect(readProgress().questions[question]?.card).toBeUndefined();
    expect(existsSync(cardsFile())).toBe(false);
    expect((await send("POST", "/api/agent/jobs", { kind: "card", course: "solana", question: 999 })).status).toBe(422);
  });

  it("DELETE карточки: убирает из cards.json, очереди и вопроса; повторно — 404", async () => {
    const { run, makeCard, send, app } = setup(() => card("Вопрос на понимание?"));
    await run({ kind: "ask", text: "Почему так?" });
    await makeCard(readProgress().questions.length - 1);
    const id = readCards().cards[0]?.id as string;
    const list = (await (await app.request("/api/courses/solana/cards")).json()) as CourseCards;
    expect(list.cards.map((c) => c.id)).toEqual([id]);

    const res = await send("DELETE", `/api/courses/solana/cards/${id}`);
    expect(res.status).toBe(200);
    const p = Progress.parse(await res.json());
    expect(p.reviewQueue.some((r) => r.question.endsWith(id))).toBe(false);
    expect(p.questions.at(-1)?.card).toBeUndefined();
    expect(readCards().cards).toEqual([]);
    expect(readProgress().reviewQueue.some((r) => r.question.endsWith(id))).toBe(false);
    expect((await send("DELETE", `/api/courses/solana/cards/${id}`)).status).toBe(404);
    expect((await send("DELETE", "/api/courses/solana/cards/q1")).status).toBe(400);
  });
});

describe("«Объясни сам»", () => {
  it("сохраняет объяснение, отзыв и карточки на пробелы", async () => {
    const reply = [
      "## Верно",
      "- программа без состояния",
      "",
      "## Пробелы",
      "Не сказал, кто владеет аккаунтом данных.",
      "",
      card("Кто владеет аккаунтом данных программы?"),
      card("Почему программу можно обновить, не трогая данные?"),
    ].join("\n");
    const { run, specs } = setup(() => reply);
    const job = await run({ kind: "explain", text: "Программа — это код, данные отдельно." });
    expect(job.status).toBe("done");
    expect(specs[0]).toMatchObject({ mode: "answer", effort: "low" });
    expect(specs[0]?.prompt).toContain("> Программа — это код, данные отдельно.");
    expect(specs[0]?.prompt).toContain("## Пробелы");

    const e = readProgress().explanations["program-types/02"];
    expect(e).toMatchObject({
      text: "Программа — это код, данные отдельно.",
      feedback: { correct: "- программа без состояния", gaps: "Не сказал, кто владеет аккаунтом данных." },
    });
    const cards = readCards().cards;
    expect(cards.map((c) => c.from.kind)).toEqual(["explanation", "explanation"]);
    expect(e?.cards).toEqual(cards.map((c) => c.id));
    const queued = readProgress().reviewQueue.filter((r) => r.reason === "explanation");
    expect(queued.map((r) => r.question)).toEqual(cards.map((c) => `program-types/02/${c.id}`));
  });

  it("ответ не в формате — ошибка задачи, объяснение сохранено без отзыва", async () => {
    const { run } = setup(() => "Молодец!");
    const job = await run({ kind: "explain", text: "Моё объяснение." });
    expect(job.status).toBe("error");
    const e = readProgress().explanations["program-types/02"];
    expect(e?.text).toBe("Моё объяснение.");
    expect(e?.feedback).toBeUndefined();
  });
});
