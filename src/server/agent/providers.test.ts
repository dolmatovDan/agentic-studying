import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { RunSpec } from "./jobs.ts";
import { connectAgent } from "./providers.ts";

let root: string;
let learning: string;
let env: NodeJS.ProcessEnv;

async function cli(body: string) {
  const path = join(root, "codex");
  await writeFile(path, `#!${process.execPath}\n${body}`);
  await chmod(path, 0o755);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "provider-"));
  learning = join(root, "courses");
  env = { PATH: root, AGENT_READ_ROOTS: "", AGENT_MODEL: "old-claude" };
});
afterEach(() => rm(root, { recursive: true, force: true }));

const spec = (mode: RunSpec["mode"]): RunSpec => ({
  mode,
  prompt: "/lesson Текст с переносом\nи кавычками",
  effort: "high",
  signal: new AbortController().signal,
  onEvent: () => {},
});

describe("выбор и запуск агента", () => {
  it.each(["answer", "skill"] as const)("по умолчанию Codex, режим %s, поток и итог", async (mode) => {
    await cli(`
      if (process.argv[2] === "login") process.exit(0);
      const fs = require("node:fs");
      fs.writeFileSync("invocation.json", JSON.stringify({args: process.argv.slice(2), prompt: fs.readFileSync(0,"utf8")}));
      const emit = e => console.log(JSON.stringify(e));
      emit({type:"item.started", item:{type:"command_execution",command:"pwd"}});
      emit({type:"item.completed",item:{type:"agent_message",text:"промежуточный текст"}});
      emit({type:"item.completed",item:{type:"agent_message",text:"результат"}});
      emit({type:"turn.completed",usage:{input_tokens:100,output_tokens:10}});
    `);
    const { status, runner } = await connectAgent(root, learning, env);
    expect(status).toMatchObject({ provider: "codex", configured: true });
    const input = spec(mode);
    const events: string[] = [];
    const result = await runner?.({ ...input, onEvent: (event) => events.push(event.type) });
    expect(result).toEqual({ result: "результат" });
    expect(events).toEqual(["tool", "text", "text", "info"]);
    const invocation = JSON.parse(await readFile(join(root, "invocation.json"), "utf8"));
    expect(invocation.prompt).toBe(input.prompt);
    expect(invocation.args).toContain('default_permissions="player"');
    expect(invocation.args.join(" ")).toContain(`${JSON.stringify(learning)}="${mode === "skill" ? "write" : "read"}"`);
    expect(invocation.args).not.toContain("old-claude");
  });

  it("ошибка CLI не подменяется промежуточным ответом", async () => {
    await cli(`if(process.argv[2] === "login") process.exit(0);
      console.log(JSON.stringify({type:"turn.failed", error:{message:"quota"}})); process.exitCode = 1;`);
    const { runner } = await connectAgent(root, learning, env);
    await expect(runner?.(spec("answer"))).rejects.toThrow("quota");
  });

  it("отмена останавливает выполняющийся CLI", async () => {
    await cli(`if(process.argv[2] === "login") process.exit(0);
      console.log(JSON.stringify({type:"item.started",item:{type:"command_execution",command:"pwd"}}));
      setInterval(()=>{},1000);`);
    const { runner } = await connectAgent(root, learning, env);
    const abort = new AbortController();
    await expect(runner?.({ ...spec("answer"), signal: abort.signal, onEvent: () => abort.abort() })).rejects.toThrow();
  });

  it("Claude использует прежние настройки и не требует Codex CLI", async () => {
    await mkdir(learning);
    const connection = await connectAgent(root, learning, {
      ...env,
      AGENT_PROVIDER: "claude",
      ANTHROPIC_API_KEY: "test",
    });
    expect(connection.status).toMatchObject({ configured: true, provider: "claude", model: "old-claude" });
    expect(connection.maxBudgetUsd).toBe(3);
    expect(connection.runner).toBeTypeOf("function");
  });

  it("нет CLI или неизвестный провайдер: агент выключен, другой провайдер не запускается", async () => {
    const missing = await connectAgent(root, learning, { ...env, ANTHROPIC_API_KEY: "test" });
    expect(missing.status).toMatchObject({ configured: false, provider: "codex" });
    expect(missing.status.reason).toContain("Установи");
    expect(missing.runner).toBeUndefined();
    const unknown = await connectAgent(root, learning, { ...env, AGENT_PROVIDER: "invalid" });
    expect(unknown.status.reason).toContain("codex, claude");
    expect(unknown.runner).toBeUndefined();
  });
});
