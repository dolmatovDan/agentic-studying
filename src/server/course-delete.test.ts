import { cpSync, existsSync, mkdtempSync, readdirSync } from "node:fs";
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
