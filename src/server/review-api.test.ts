import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { LecturesResponse, ReviewAnswerResponse, ReviewSessionResponse } from "../lib/api.ts";
import { JobManager, type Runner } from "./agent/jobs.ts";
import { createApp } from "./app.ts";

const konspekt = `---
type: konspekt
course: os
lecture: 8
date: 2026-10-24
status: черновик
---

# RCU: читатели ничего не делают

## Идея
Текст.
`;

const cards = JSON.stringify({
  questions: [
    { id: "q1", type: "open", prompt: "Почему читатели RCU не берут блокировку?", reference: "…", rubric: ["a", "b"] },
    {
      id: "q2",
      type: "mcq",
      prompt: "Когда можно освободить память?",
      options: ["сразу", "после grace period"],
      answer: 1,
      explain: "…",
    },
    { id: "q3", type: "open", prompt: "Что такое grace period?", reference: "…", rubric: ["a"] },
  ],
  sections: { q1: "Идея" },
});

function setup(runner: Runner = async () => ({ result: cards })) {
  const root = mkdtempSync(join(tmpdir(), "vault-"));
  const learningDir = join(root, "learning");
  cpSync(resolve(import.meta.dirname, "../../examples"), learningDir, { recursive: true });
  mkdirSync(join(root, "lectures", "os"), { recursive: true });
  writeFileSync(join(root, "lectures", "os", "README.md"), "# Операционные системы\n");
  writeFileSync(join(root, "lectures", "os", "08-rcu.md"), konspekt);
  writeFileSync(join(root, "lectures", "os", "notes.md"), "не конспект");
  const jobs = new JobManager({ runner });
  const app = createApp({ learningDir, agent: { jobs, status: { configured: true, model: "m" } } });
  const post = (path: string, body: unknown) =>
    app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { root, learningDir, app, jobs, post };
}

describe("лекции и общая колода", () => {
  it("отдаёт текст только известных конспектов без служебной шапки", async () => {
    const { app } = setup();
    const note = (key: string) => app.request(`/api/lectures/note?key=${encodeURIComponent(key)}`);
    const res = await note("os/08-rcu");
    expect(await res.json()).toEqual({ markdown: "# RCU: читатели ничего не делают\n\n## Идея\nТекст." });
    for (const key of ["os/notes", "os/08-rcu/more", "../.env", "os/99-missing"]) {
      expect((await note(key)).status).toBe(404);
    }
  });

  it("lecture-cards пишет колоду, лекция видна в списке, вопросы попадают в сессию как новые", async () => {
    const { learningDir, app, jobs, post } = setup();
    let list = (await (await app.request("/api/lectures")).json()) as LecturesResponse;
    expect(list.courses).toHaveLength(1);
    expect(list.courses[0]?.title).toBe("Операционные системы");
    expect(list.courses[0]?.lectures.map((l) => [l.key, l.title, l.deck])).toEqual([
      ["os/08-rcu", "RCU: читатели ничего не делают", undefined],
    ]);

    const res = await post("/api/agent/jobs", { kind: "lecture-cards", lecture: "os/08-rcu" });
    expect(res.status).toBe(202);
    const { id } = (await res.json()) as { id: string };
    await jobs.settled(id);
    expect(jobs.get(id)?.status).toBe("done");
    expect(existsSync(join(learningDir, "_lectures", "os", "08-rcu.json"))).toBe(true);

    list = (await (await app.request("/api/lectures")).json()) as LecturesResponse;
    expect(list.courses[0]?.lectures[0]?.deck).toMatchObject({ questions: 3, stale: false });

    const session = (await (await app.request("/api/review")).json()) as ReviewSessionResponse;
    const lectureCards = session.cards.filter((c) => c.source.kind === "lecture");
    expect(lectureCards.map((c) => c.id)).toEqual(["l:os/08-rcu/q1", "l:os/08-rcu/q2", "l:os/08-rcu/q3"]);
    expect(lectureCards[0]?.source).toMatchObject({
      key: "os/08-rcu",
      section: "Идея",
      lectureTitle: "RCU: читатели ничего не делают",
    });
    expect(session.lectures).toBe(3);
  });

  it("ответы: mcq проверяется сам, open требует оценку; курс и лекция пишут в свои файлы", async () => {
    const { learningDir, post, jobs } = setup();
    const { id } = (await (await post("/api/agent/jobs", { kind: "lecture-cards", lecture: "os/08-rcu" })).json()) as {
      id: string;
    };
    await jobs.settled(id);

    const mcq = await post("/api/review/answer", { card: "l:os/08-rcu/q2", answer: 1 });
    expect(((await mcq.json()) as ReviewAnswerResponse).result).toBe("correct");
    expect((await post("/api/review/answer", { card: "l:os/08-rcu/q1", answer: "текст" })).status).toBe(422);
    const open = (await (
      await post("/api/review/answer", { card: "l:os/08-rcu/q1", answer: "текст", grade: "partial" })
    ).json()) as ReviewAnswerResponse;
    expect(open).toMatchObject({ result: "partial", days: 1 });
    const lp = JSON.parse(readFileSync(join(learningDir, "_lectures", "progress.json"), "utf8"));
    expect(lp.attempts).toHaveLength(2);

    const course = await post("/api/review/answer", { card: "c:solana:program-types/01/q1", answer: 0 });
    expect(course.status).toBe(200);
    const cp = JSON.parse(readFileSync(join(learningDir, "solana", "progress.json"), "utf8"));
    expect(cp.attempts.at(-1)).toMatchObject({ question: "program-types/01/q1", answer: 0 });

    expect((await post("/api/review/answer", { card: "x:bad", answer: 0 })).status).toBe(400);
    expect((await post("/api/review/answer", { card: "l:os/08-rcu/q9", answer: 0 })).status).toBe(404);
  });

  it("уверенность из повторения сохраняется в попытках курса и лекции; без неё — как раньше", async () => {
    const { learningDir, post, jobs } = setup();
    const { id } = (await (await post("/api/agent/jobs", { kind: "lecture-cards", lecture: "os/08-rcu" })).json()) as {
      id: string;
    };
    await jobs.settled(id);
    const courseProgress = () => JSON.parse(readFileSync(join(learningDir, "solana", "progress.json"), "utf8"));
    const lectureProgress = () => JSON.parse(readFileSync(join(learningDir, "_lectures", "progress.json"), "utf8"));

    // Курс: уверен, но неверно → source review, в очереди sure_wrong.
    expect(
      (await post("/api/review/answer", { card: "c:solana:program-types/01/q1", answer: 0, confidence: "sure" }))
        .status,
    ).toBe(200);
    let cp = courseProgress();
    expect(cp.attempts.at(-1)).toMatchObject({ confidence: "sure", source: "review", result: "wrong" });
    expect(cp.reviewQueue.find((r: { question: string }) => r.question === "program-types/01/q1")).toMatchObject({
      reason: "sure_wrong",
      intervalDays: 1,
    });

    // Старый клиент без уверенности: заглушка unsure без source.
    await post("/api/review/answer", { card: "c:solana:program-types/01/q1", answer: 1 });
    cp = courseProgress();
    expect(cp.attempts.at(-1)).toMatchObject({ confidence: "unsure", result: "correct" });
    expect(cp.attempts.at(-1).source).toBeUndefined();

    // Лекция: уверенность пишется в попытку, без неё — поля нет.
    await post("/api/review/answer", { card: "l:os/08-rcu/q1", answer: "текст", grade: "wrong", confidence: "sure" });
    await post("/api/review/answer", { card: "l:os/08-rcu/q2", answer: 1 });
    const lp = lectureProgress();
    expect(lp.attempts[0]).toMatchObject({ question: "os/08-rcu/q1", confidence: "sure", result: "wrong" });
    expect(lp.attempts[1].confidence).toBeUndefined();
    expect(lp.reviewQueue[0]).toMatchObject({ question: "os/08-rcu/q1", reason: "sure_wrong" });

    expect((await post("/api/review/answer", { card: "l:os/08-rcu/q2", answer: 1, confidence: "maybe" })).status).toBe(
      400,
    );
  });

  it("сессия включает просроченные вопросы курсов, уверенно неверные первыми", async () => {
    const { app } = setup();
    const session = (await (await app.request("/api/review")).json()) as ReviewSessionResponse;
    const course = session.cards.filter((c) => c.source.kind === "course");
    expect(course.length).toBeGreaterThan(0);
    expect(course[0]?.id).toBe("c:solana:program-types/01/q1");
    expect(course[0]?.source).toMatchObject({ courseTitle: "Solana" });
  });

  it("кривой JSON от агента — задача с ошибкой, колода не пишется", async () => {
    const { learningDir, post, jobs } = setup(async () => ({ result: "вот вопросы: нет" }));
    const { id } = (await (await post("/api/agent/jobs", { kind: "lecture-cards", lecture: "os/08-rcu" })).json()) as {
      id: string;
    };
    await jobs.settled(id);
    expect(jobs.get(id)?.status).toBe("error");
    expect(existsSync(join(learningDir, "_lectures", "os", "08-rcu.json"))).toBe(false);
  });

  it("check — только для открытых вопросов, промпт с эталоном и ответом", async () => {
    let prompt = "";
    const { post, jobs } = setup(async (spec) => {
      prompt = spec.prompt;
      return {
        result: prompt.includes("ВЕРДИКТ") && prompt.includes("Ответ ученика") ? "ВЕРДИКТ: partial\n\nок" : cards,
      };
    });
    const { id } = (await (await post("/api/agent/jobs", { kind: "lecture-cards", lecture: "os/08-rcu" })).json()) as {
      id: string;
    };
    await jobs.settled(id);
    expect((await post("/api/agent/jobs", { kind: "check", card: "l:os/08-rcu/q2", answer: "сразу" })).status).toBe(
      422,
    );
    const res = await post("/api/agent/jobs", { kind: "check", card: "l:os/08-rcu/q1", answer: "потому что" });
    expect(res.status).toBe(202);
    const job = (await res.json()) as { id: string };
    await jobs.settled(job.id);
    expect(prompt).toContain("> потому что");
    expect(prompt).toContain("08-rcu.md");
    expect(jobs.get(job.id)?.result).toContain("ВЕРДИКТ: partial");
  });
});
