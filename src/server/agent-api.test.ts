import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { AgentJob, AgentStatusResponse, ApiError } from "../lib/api.ts";
import { JobManager, type Runner } from "./agent/jobs.ts";
import { createApp } from "./app.ts";

const learningDir = resolve(import.meta.dirname, "../../examples");
const status: AgentStatusResponse = { configured: true, model: "claude-opus-5-5" };

function setup() {
  let release: (() => void) | undefined;
  const runner: Runner = ({ onEvent, signal }) =>
    new Promise((res, rej) => {
      onEvent({ type: "tool", text: "читаю course.json" });
      signal.addEventListener("abort", () => rej(new Error("aborted")));
      release = () => {
        onEvent({ type: "tool", text: "пишу program-types/03.json" });
        res({ result: "Готов шаг 3", costUsd: 0.5 });
      };
    });
  const jobs = new JobManager({ runner });
  const app = createApp({ learningDir, agent: { jobs, status } });
  const post = (body: unknown) =>
    app.request("/api/agent/jobs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  return { app, jobs, post, release: () => release?.() };
}

describe("агент: ручки", () => {
  it("без агента — 503 и статус с причиной", async () => {
    const app = createApp({ learningDir });
    expect((await (await app.request("/api/agent/status")).json()) as AgentStatusResponse).toMatchObject({
      configured: false,
    });
    const res = await app.request("/api/agent/jobs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "review", course: "solana" }),
    });
    expect(res.status).toBe(503);
  });

  it("валидация, 404 курса, 409 при занятом курсе", async () => {
    const { post, release } = setup();
    expect((await post({ kind: "review", course: "../etc" })).status).toBe(400);
    expect((await post({ kind: "launch-missiles" })).status).toBe(400);
    expect((await post({ kind: "review", course: "nope" })).status).toBe(404);
    expect((await post({ kind: "next-step", course: "solana" })).status).toBe(202);
    const busy = await post({ kind: "review", course: "solana" });
    expect(busy.status).toBe(409);
    expect(((await busy.json()) as ApiError).error).toContain("Следующий шаг");
    release();
  });

  it("SSE: снимок, события, финальный снимок", async () => {
    const { app, post, jobs, release } = setup();
    const job = (await (await post({ kind: "next-step", course: "solana" })).json()) as AgentJob;
    const res = await app.request(`/api/agent/jobs/${job.id}/events`);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    setTimeout(release, 10);
    const text = await res.text(); // поток закрывается, когда задача закончилась
    const events = [...text.matchAll(/event: (\w+)\ndata: (.*)\n/g)].map((m) => [m[1], JSON.parse(m[2] as string)]);
    expect(events.map(([e]) => e)).toEqual(["job", "event", "job"]);
    expect(events[0]?.[1]).toMatchObject({ status: "running", events: [{ text: "читаю course.json" }] });
    expect(events[1]?.[1]).toMatchObject({ text: "пишу program-types/03.json" });
    expect(events[2]?.[1]).toMatchObject({ status: "done", result: "Готов шаг 3", costUsd: 0.5 });
    await jobs.settled(job.id);
    const list = (await (await app.request("/api/agent/jobs?course=solana")).json()) as AgentJob[];
    expect(list.map((j) => j.id)).toEqual([job.id]);
  });

  it("отмена", async () => {
    const { app, post, jobs } = setup();
    const job = (await (await post({ kind: "review", course: "solana" })).json()) as AgentJob;
    expect((await app.request(`/api/agent/jobs/${job.id}`, { method: "DELETE" })).status).toBe(200);
    await jobs.settled(job.id);
    expect(((await (await app.request(`/api/agent/jobs/${job.id}`)).json()) as AgentJob).status).toBe("cancelled");
    expect((await app.request("/api/agent/jobs/nope", { method: "DELETE" })).status).toBe(404);
  });
});
