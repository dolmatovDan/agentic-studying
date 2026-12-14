import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { UploadMaterialsResponse } from "../lib/api.ts";
import { JobManager } from "./agent/jobs.ts";
import { createApp } from "./app.ts";
import { safeName } from "./materials.ts";
import { checkPdfTools } from "./pdf.ts";

vi.mock("./pdf.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./pdf.ts")>()),
  checkPdfTools: vi.fn(async () => {}),
}));

function setup(markdown?: string) {
  const root = mkdtempSync(join(tmpdir(), "vault-"));
  const learningDir = join(root, "learning");
  const uploadsDir = join(root, "uploads");
  cpSync(resolve(import.meta.dirname, "../../examples"), learningDir, { recursive: true });
  mkdirSync(uploadsDir);
  let prompt = "";
  let budget: number | undefined;
  const jobs = new JobManager({
    runner: async (spec) => {
      prompt = spec.prompt;
      budget = spec.budgetUsd;
      if (markdown !== undefined) {
        const id = readdirSync(uploadsDir)[0] as string;
        const dir = join(learningDir, "_materials", id);
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, "Lecture-5.md"), markdown);
      }
      return { result: "ok" };
    },
  });
  const app = createApp({
    learningDir,
    uploadsDir,
    agent: { jobs, status: { configured: true, model: "m" }, maxBudgetUsd: 3 },
  });
  const upload = (files: File[]) => {
    const form = new FormData();
    for (const f of files) form.append("files", f);
    return app.request("/api/materials", { method: "POST", body: form });
  };
  const post = (body: unknown) =>
    app.request("/api/agent/jobs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  return { learningDir, uploadsDir, jobs, upload, post, prompt: () => prompt, budget: () => budget };
}

describe("материалы", () => {
  it("safeName: без пути и мусора, кириллица остаётся", () => {
    expect(safeName("../../Лекция 5 (слайды).PDF")).toBe("Лекция-5-слайды.pdf");
    expect(safeName(".hidden.md")).toBe("hidden.md");
  });

  it("PDF — во временную папку, md — в learning/_materials; задача получает pdf2md, PDF потом удаляется", async () => {
    const t = setup("# Лекция 5");
    const res = await t.upload([
      new File(["%PDF-1.4"], "Lecture 5.pdf", { type: "application/pdf" }),
      new File(["# заметки"], "notes.md"),
    ]);
    expect(res.status).toBe(200);
    const { files } = (await res.json()) as UploadMaterialsResponse;
    expect(files.map((f) => f.kind)).toEqual(["pdf", "file"]);
    expect(files[0]?.ref).toMatch(/^upload:\d{4}-\d{2}-\d{2}-[0-9a-f]{6}\/Lecture-5\.pdf$/);
    expect(files[1]?.ref).toMatch(/^vault:learning\/_materials\/.+\/notes\.md$/);
    expect(readdirSync(t.uploadsDir)).toHaveLength(1);

    const job = await t.post({
      kind: "add-goal",
      course: "solana",
      goal: "лекция 5: CPI",
      materials: { urls: ["https://example.com/article"], files: files.map((f) => f.ref) },
    });
    expect(job.status).toBe(202);
    const { id } = (await job.json()) as { id: string };
    await t.jobs.settled(id);
    expect(t.jobs.get(id)?.status).toBe("done");
    expect(t.prompt()).toContain("/lesson solana хочу ещё разобраться в: лекция 5: CPI");
    expect(t.prompt()).toContain("skills/pdf2md/SKILL.md");
    expect(t.prompt()).not.toContain(".claude/");
    expect(t.prompt()).toMatch(/learning\/_materials\/.+\/Lecture-5\.md/);
    expect(t.prompt()).toContain("https://example.com/article");
    expect(t.prompt()).toContain("notes.md");
    expect(t.budget()).toBe(5);
    expect(readdirSync(t.uploadsDir)).toHaveLength(0);
  });

  it.each([undefined, "---\npages: 1\n---\n  "])(
    "сохраняет PDF, если Markdown пуст или отсутствует (%s)",
    async (markdown) => {
      const t = setup(markdown);
      const files = [new File(["pdf"], "Lecture 5.pdf")];
      const uploaded = (await (await t.upload(files)).json()) as UploadMaterialsResponse;
      const job = await t.post({
        kind: "new-course",
        topic: "Сети",
        materials: { files: uploaded.files.map((f) => f.ref) },
      });
      const { id } = (await job.json()) as { id: string };
      await t.jobs.settled(id);
      expect(t.jobs.get(id)).toMatchObject({ status: "error", error: expect.stringContaining("Markdown") });
      expect(readdirSync(t.uploadsDir)).toHaveLength(1);
    },
  );

  it("проверяет PDF до загрузки и исключает перезапись одноимённого Markdown", async () => {
    const t = setup();
    vi.mocked(checkPdfTools).mockRejectedValueOnce(new Error("python missing"));
    const pdf = new File(["pdf"], "file.pdf");
    expect(await (await t.upload([pdf])).text()).toContain("npm run setup");
    expect((await t.upload([pdf, new File(["notes"], "File.md")])).status).toBe(422);
    expect(readdirSync(t.uploadsDir)).toHaveLength(0);
  });

  it("чужие пути и неизвестные типы отклоняются", async () => {
    const t = setup();
    expect((await t.upload([new File(["x"], "run.sh")])).status).toBe(422);
    const bad = await t.post({
      kind: "add-goal",
      course: "solana",
      goal: "тема",
      materials: { files: ["upload:../../etc/passwd.pdf"] },
    });
    expect(bad.status).toBe(422);
    const bad2 = await t.post({
      kind: "add-goal",
      course: "solana",
      goal: "тема",
      materials: { files: ["vault:llm_wiki/x.md"] },
    });
    expect(bad2.status).toBe(422);
    expect(existsSync(join(t.learningDir, "_materials"))).toBe(false);
  });

  it("дополнительный шаг: материалы попадают в промпт, шаг не из плана — 422", async () => {
    const t = setup();
    const body = { kind: "insert-step", course: "solana", topic: "повторить PDA" };
    expect((await t.post({ ...body, after: "program-types/99" })).status).toBe(422);
    const res = await t.post({ ...body, after: "program-types/01", materials: { urls: ["https://example.com/pda"] } });
    expect(res.status).toBe(202);
    await t.jobs.settled(((await res.json()) as { id: string }).id);
    expect(t.prompt()).toContain("/lesson solana добавь шаг сразу после program-types/01: повторить PDA");
    expect(t.prompt()).toContain("https://example.com/pda");
  });

  it("без материалов — обычный промпт без лимита", async () => {
    const t = setup();
    const { id } = (await (await t.post({ kind: "add-goal", course: "solana", goal: "тема" })).json()) as {
      id: string;
    };
    await t.jobs.settled(id);
    expect(t.prompt()).toBe("/lesson solana хочу ещё разобраться в: тема");
    expect(t.budget()).toBeUndefined();
  });
});
