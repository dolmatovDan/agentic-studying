import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { CourseListResponse, DeleteCourseResponse } from "../lib/api.ts";
import { JobManager } from "./agent/jobs.ts";
import { createApp } from "./app.ts";

function scratch() {
  const dir = mkdtempSync(join(tmpdir(), "learning-"));
  cpSync(resolve(import.meta.dirname, "../../examples"), dir, { recursive: true });
  return dir;
}

describe("удаление курса", () => {
  it("переносит папку в .trash и убирает курс из списка", async () => {
    const dir = scratch();
    const app = createApp({ learningDir: dir });
    const res = await app.request("/api/courses/solana", { method: "DELETE" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as DeleteCourseResponse;
    expect(body.trash).toMatch(/^\.trash\/solana-/);
    expect(existsSync(join(dir, "solana"))).toBe(false);
    expect(existsSync(join(dir, body.trash, "course.json"))).toBe(true);
    const list = (await (await app.request("/api/courses")).json()) as CourseListResponse;
    expect(list.courses.map((c) => c.id)).not.toContain("solana");
    expect(readdirSync(join(dir, ".trash"))).toHaveLength(1);
  });

  it("404 для несуществующего курса", async () => {
    const app = createApp({ learningDir: scratch() });
    expect((await app.request("/api/courses/nope", { method: "DELETE" })).status).toBe(404);
  });

  it("409, пока по курсу идёт задача агента", async () => {
    const dir = scratch();
    const jobs = new JobManager({ runner: () => new Promise(() => {}) });
    jobs.start({ kind: "next-step", course: "solana" });
    const app = createApp({ learningDir: dir, agent: { jobs, status: { configured: true, model: "m" } } });
    expect((await app.request("/api/courses/solana", { method: "DELETE" })).status).toBe(409);
    expect(existsSync(join(dir, "solana", "course.json"))).toBe(true);
  });
});

describe("переименование курса", () => {
  const rename = (app: ReturnType<typeof createApp>, id: string, body: unknown) =>
    app.request(`/api/courses/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  it("меняет только title в course.json", async () => {
    const dir = scratch();
    const before = JSON.parse(readFileSync(join(dir, "solana", "course.json"), "utf8"));
    const app = createApp({ learningDir: dir });
    const res = await rename(app, "solana", { title: "  Solana с нуля  " });
    expect(res.status).toBe(200);
    const after = JSON.parse(readFileSync(join(dir, "solana", "course.json"), "utf8"));
    expect(after).toEqual({ ...before, title: "Solana с нуля" });
    const list = (await (await app.request("/api/courses")).json()) as CourseListResponse;
    expect(list.courses.find((c) => c.id === "solana")?.title).toBe("Solana с нуля");
  });

  it("пустое название — 400, нет курса — 404, идёт задача — 409", async () => {
    const dir = scratch();
    const jobs = new JobManager({ runner: () => new Promise(() => {}) });
    const app = createApp({ learningDir: dir, agent: { jobs, status: { configured: true, model: "m" } } });
    expect((await rename(app, "solana", { title: "   " })).status).toBe(400);
    expect((await rename(app, "nope", { title: "X" })).status).toBe(404);
    jobs.start({ kind: "next-step", course: "solana" });
    expect((await rename(app, "solana", { title: "X" })).status).toBe(409);
  });
});

describe("конспект шага (notes)", () => {
  it("ответ агента становится разделом konspekt.md, курс видит шаг в konspekt", async () => {
    const dir = scratch();
    let prompt = "";
    const jobs = new JobManager({
      runner: async (spec) => {
        prompt = spec.prompt;
        return { result: "## Модель аккаунтов\n\nВсё — аккаунты.", costUsd: 0.02 };
      },
    });
    const app = createApp({ learningDir: dir, agent: { jobs, status: { configured: true, model: "m" } } });
    const res = await app.request("/api/agent/jobs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "notes", course: "solana", step: "program-types/01" }),
    });
    expect(res.status).toBe(202);
    const job = (await res.json()) as { id: string };
    await jobs.settled(job.id);
    expect(jobs.get(job.id)?.status).toBe("done");
    expect(prompt).toContain("program-types/01.json");
    const md = readFileSync(join(dir, "solana", "konspekt.md"), "utf8");
    expect(md).toContain("<!-- step: program-types/01 -->\n## Модель аккаунтов");
    const detail = (await (await app.request("/api/courses/solana")).json()) as { konspekt: string[] };
    expect(detail.konspekt).toEqual(["program-types/01"]);
  });
});
