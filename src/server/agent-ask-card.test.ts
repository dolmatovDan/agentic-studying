import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AgentJob } from "../lib/api.ts";
import { JobManager, type RunSpec } from "./agent/jobs.ts";
import { createApp } from "./app.ts";

let root: string;
let learningDir: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "agentic-studying-ask-card-"));
  learningDir = join(root, "learning");
  cpSync(resolve(import.meta.dirname, "../../examples"), learningDir, { recursive: true });
  // Колода лекции и сам конспект — как их пишет lecture-cards.
  mkdirSync(join(root, "lectures", "os"), { recursive: true });
  writeFileSync(join(root, "lectures", "os", "08-rcu.md"), "---\nlecture: 8\n---\n\n# RCU\n\n## Идея\nТекст.\n");
  mkdirSync(join(learningDir, "_lectures", "os"), { recursive: true });
  writeFileSync(
    join(learningDir, "_lectures", "os", "08-rcu.json"),
    JSON.stringify({
      schemaVersion: 1,
      course: "os",
      stem: "08-rcu",
      source: "lectures/os/08-rcu.md",
      title: "RCU",
      generatedAt: "2026-12-01T10:00:00.000Z",
      questions: [
        {
          id: "q1",
          type: "open",
          prompt: "Почему читатели RCU не берут блокировку?",
          reference: "Писатель публикует новую версию атомарно",
          rubric: ["атомарная публикация", "grace period"],
        },
        {
          id: "q2",
          type: "mcq",
          prompt: "Когда освободить?",
          options: ["сразу", "после grace period"],
          answer: 1,
          explain: "е",
        },
        { id: "q3", type: "open", prompt: "Что такое grace period?", reference: "…", rubric: ["a"] },
      ],
      sections: { q1: "Идея" },
    }),
  );
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function setup(answer: (spec: RunSpec) => Promise<string> = async () => "Потому что **так**.") {
  const specs: RunSpec[] = [];
  const jobs = new JobManager({
    runner: async (spec) => {
      specs.push(spec);
      return { result: await answer(spec), costUsd: 0.01 };
    },
  });
  const app = createApp({ learningDir, agent: { jobs, status: { configured: true, model: "m" } } });
  const ask = (body: object) =>
    app.request("/api/agent/jobs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "ask-card", text: "Почему так?", ...body }),
    });
  return { jobs, ask, specs };
}

const progressText = () => readFileSync(join(learningDir, "solana", "progress.json"), "utf8");

describe("вопрос по карточке повторения (ask-card)", () => {
  it("карточка курса: в промпте вопрос, варианты, пояснение, выбор ученика и шаг; ответ — в задаче", async () => {
    const { jobs, ask, specs } = setup();
    const before = progressText();
    const res = await ask({ card: "c:solana:program-types/01/q1", answer: 0, text: "А почему не состояние?" });
    expect(res.status).toBe(202);
    const job = (await res.json()) as AgentJob;
    expect(job).toMatchObject({ kind: "ask-card", title: "Вопрос по карточке" });
    await jobs.settled(job.id);

    expect(specs[0]).toMatchObject({ mode: "answer", effort: "low" });
    const prompt = specs[0]?.prompt ?? "";
    expect(prompt).toContain("> А почему не состояние?");
    expect(prompt).toContain("Что хранится в поле `data` аккаунта самой программы");
    expect(prompt).toContain("2. Исполняемый код (или ссылка на него)  ← верный");
    expect(prompt).toContain("У исполняемого аккаунта в `data` лежит код программы");
    expect(prompt).toContain("Ученик выбрал вариант 1: Состояние программы — неверно.");
    expect(prompt).toContain("курса «Solana»");
    expect(prompt).toContain("Шаг «Модель аккаунтов: программа без состояния»");
    expect(prompt).toContain(join(learningDir, "solana", "program-types", "01.json"));
    expect(jobs.get(job.id)).toMatchObject({ status: "done", result: "Потому что **так**." });
    expect(progressText()).toBe(before); // переписка не сохраняется
  });

  it("карточка лекции: эталон, критерии, ответ, оценка, путь к конспекту и прошлые реплики", async () => {
    const { jobs, ask, specs } = setup();
    const res = await ask({
      card: "l:os/08-rcu/q1",
      answer: "потому что быстро",
      result: "partial",
      history: [{ q: "Что такое RCU?", a: "Read-copy-update." }],
    });
    expect(res.status).toBe(202);
    await jobs.settled(((await res.json()) as AgentJob).id);
    const prompt = specs[0]?.prompt ?? "";
    expect(prompt).toContain("по конспекту лекции «RCU», раздел «Идея»");
    expect(prompt).toContain(join(root, "lectures", "os", "08-rcu.md"));
    expect(prompt).toContain("> Писатель публикует новую версию атомарно");
    expect(prompt).toContain("1. атомарная публикация");
    expect(prompt).toContain("> потому что быстро");
    expect(prompt).toContain("Оценка ответа: частично.");
    expect(prompt).toContain("- В: Что такое RCU?");
    expect(prompt).toContain("О: Read-copy-update.");
  });

  it("ответ не того типа — 422; неизвестная карточка — 404; несколько вопросов подряд не блокируются", async () => {
    const { ask } = setup(() => new Promise(() => {})); // агент «думает» вечно
    expect((await ask({ card: "c:solana:program-types/01/q1", answer: "текст" })).status).toBe(422);
    expect((await ask({ card: "c:solana:program-types/01/q1", answer: 9 })).status).toBe(422);
    expect((await ask({ card: "l:os/08-rcu/q1", answer: 0 })).status).toBe(422);
    expect((await ask({ card: "l:os/08-rcu/q9", answer: 0 })).status).toBe(404);
    expect((await ask({ card: "l:os/08-rcu/q2", answer: 1 })).status).toBe(202);
    expect((await ask({ card: "l:os/08-rcu/q2", answer: 1 })).status).toBe(202);
  });
});
