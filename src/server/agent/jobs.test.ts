import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { describe as describeJob, JobConflict, JobManager, type Runner } from "./jobs.ts";

/** Runner, который ждёт команды из теста. */
function controllable() {
  const runs: {
    prompt: string;
    signal: AbortSignal;
    emit: (t: string) => void;
    finish: (r?: string) => void;
    fail: (m: string) => void;
  }[] = [];
  const runner: Runner = ({ prompt, signal, onEvent }) =>
    new Promise((resolve, reject) => {
      signal.addEventListener("abort", () => reject(new Error("aborted")));
      runs.push({
        prompt,
        signal,
        emit: (text) => onEvent({ type: "tool", text }),
        finish: (result = "ok") => resolve({ result, costUsd: 0.42 }),
        fail: (m) => reject(new Error(m)),
      });
    });
  return { runner, runs };
}

describe("describe", () => {
  it("промпты скилов", () => {
    expect(describeJob({ kind: "next-step", course: "git" }).prompt).toBe("/lesson git");
    expect(describeJob({ kind: "review", course: "git" }).prompt).toBe("/review git");
    expect(describeJob({ kind: "add-goal", course: "git", goal: "rebase" }).prompt).toContain(
      "/lesson git хочу ещё разобраться в: rebase",
    );
    expect(
      describeJob({ kind: "insert-step", course: "git", after: "basics/01", topic: "ещё раз rebase" }).prompt,
    ).toBe("/lesson git добавь шаг сразу после basics/01: ещё раз rebase");
    expect(describeJob({ kind: "new-course", topic: "TCP", goals: ["handshake"] }).prompt).toBe(
      "/lesson TCP\n\nЧто хочу уметь в итоге:\n- handshake",
    );
  });
});

describe("JobManager", () => {
  it("лог, результат и стоимость", async () => {
    const { runner, runs } = controllable();
    const m = new JobManager({ runner });
    const job = m.start({ kind: "next-step", course: "git" });
    const seen: string[] = [];
    m.subscribe(job.id, (msg) => seen.push(msg.type === "event" ? msg.event.text : `job:${msg.job.status}`));
    runs[0]?.emit("читаю course.json");
    runs[0]?.finish("готово");
    await m.settled(job.id);
    expect(seen).toEqual(["читаю course.json", "job:done"]);
    expect(m.get(job.id)).toMatchObject({ status: "done", result: "готово", costUsd: 0.42, course: "git" });
    expect(m.get(job.id)?.events).toHaveLength(1);
  });

  it("дописывает расход завершённых задач в usageFile", async () => {
    const { runner, runs } = controllable();
    const usageFile = join(mkdtempSync(join(tmpdir(), "usage-")), "nested", "agent-usage.jsonl");
    const m = new JobManager({ runner, usageFile, now: () => new Date("2026-12-02T10:00:00Z") });
    const a = m.start({ kind: "next-step", course: "git" });
    const b = m.start({ kind: "review", course: "solana" });
    runs[0]?.finish();
    await m.settled(a.id);
    runs[1]?.fail("упал");
    await m.settled(b.id);
    const lines = readFileSync(usageFile, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));
    expect(lines).toEqual([
      { at: "2026-12-02T10:00:00.000Z", kind: "next-step", course: "git", status: "done", costUsd: 0.42 },
      { at: "2026-12-02T10:00:00.000Z", kind: "review", course: "solana", status: "error" },
    ]);
  });

  it("одна задача на курс", async () => {
    const { runner, runs } = controllable();
    const m = new JobManager({ runner });
    m.start({ kind: "next-step", course: "git" });
    expect(() => m.start({ kind: "review", course: "git" })).toThrow(JobConflict);
    const other = m.start({ kind: "review", course: "solana" }); // другой курс — можно
    expect(other.status).toBe("running");
    runs[0]?.finish();
    runs[1]?.finish();
  });

  it("ошибка и отмена", async () => {
    const { runner, runs } = controllable();
    const m = new JobManager({ runner });
    const a = m.start({ kind: "next-step", course: "a" });
    const b = m.start({ kind: "next-step", course: "b" });
    runs[0]?.fail("billing_error");
    expect(m.cancel(b.id)).toBe(true);
    await m.settled(a.id);
    await m.settled(b.id);
    expect(m.get(a.id)).toMatchObject({ status: "error", error: "billing_error" });
    expect(m.get(b.id)?.status).toBe("cancelled");
    expect(m.cancel(b.id)).toBe(false);
  });

  it("new-course узнаёт id созданного курса", async () => {
    const { runner, runs } = controllable();
    const ids = ["git"];
    const m = new JobManager({ runner, courseIds: () => [...ids] });
    const job = m.start({ kind: "new-course", topic: "TCP" });
    expect(() => m.start({ kind: "new-course", topic: "UDP" })).toThrow(JobConflict);
    ids.push("tcp");
    runs[0]?.finish();
    await m.settled(job.id);
    expect(m.get(job.id)?.course).toBe("tcp");
    expect(m.list({ course: "tcp" })).toHaveLength(1);
  });
});
