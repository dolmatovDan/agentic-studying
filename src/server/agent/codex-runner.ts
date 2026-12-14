import { spawn } from "node:child_process";
import { access, constants, mkdir, realpath } from "node:fs/promises";
import { delimiter, dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { pdfTools } from "../pdf.ts";
import { studyContext } from "../workspace.ts";
import type { Runner, RunSpec } from "./jobs.ts";

type Options = { learningDir: string; appDir: string; extraReadRoots: string[]; env: NodeJS.ProcessEnv };

// Homebrew связывает Node и Python с библиотеками из отдельных пакетов.
function runtimeRoots(executable: string) {
  const roots = [dirname(dirname(executable))];
  const cellar = executable.indexOf("/Cellar/");
  if (process.platform === "darwin" && cellar > 0) {
    const prefix = executable.slice(0, cellar);
    roots.push(join(prefix, "Cellar"), join(prefix, "opt"), join(prefix, "etc/openssl@3/openssl.cnf"));
  }
  return roots;
}

async function filesystemPolicy(o: Options, binary: string, writing: boolean) {
  const paths = new Map<string, string>([[":minimal", "read"]]);
  for (const root of [
    dirname(o.learningDir),
    o.appDir,
    ...runtimeRoots(process.execPath),
    dirname(binary),
    ...o.extraReadRoots,
  ])
    paths.set(root, "read");
  if (writing) {
    // Интерпретатор venv часто лежит вне самой venv (framework Python на macOS).
    const tools = pdfTools(o.appDir, o.env);
    const python = await realpath(tools.python).catch(() => undefined);
    if (python) {
      paths.set(tools.venv, "read");
      for (const root of runtimeRoots(python)) paths.set(root, "read");
    }
  }
  for (const root of [o.learningDir, ":tmpdir", ":slash_tmp"]) paths.set(root, writing ? "write" : "read");
  paths.set(join(o.appDir, ".env"), "deny");
  paths.set(join(o.appDir, ".agent-home"), "deny");
  const rules = Array.from(paths, ([path, access]) => `${JSON.stringify(path)}=${JSON.stringify(access)}`);
  return `permissions.player={filesystem={${rules.join(",")}},network={enabled=false}}`;
}

async function locateCodex(env: NodeJS.ProcessEnv): Promise<string> {
  for (const dir of (env.PATH ?? "").split(delimiter).filter(Boolean)) {
    const path = join(dir, process.platform === "win32" ? "codex.exe" : "codex");
    try {
      await access(path, constants.X_OK);
      return await realpath(path);
    } catch {}
  }
  throw new Error("Codex CLI не найден в PATH");
}

function instructions(o: Options, mode: RunSpec["mode"]) {
  const paths = `APP = ${o.appDir}\nLEARN = ${o.learningDir}\nVAULT = ${dirname(o.learningDir)}`;
  if (mode === "answer") return `${paths}\nОтветь в формате задания. Файлы доступны только для чтения.`;
  const node = `"${process.execPath}" --import "${import.meta.resolve("tsx")}"`;
  return `${studyContext(o.appDir, o.learningDir)}
Запрос из учебного плеера. Для /lesson или /review прочитай и выполни соответствующую инструкцию APP/skills/<lesson или review>/SKILL.md и её ссылки. Используй APP, LEARN и VAULT выше.
Для npm-команд из инструкции используй Node.js плеера напрямую, с абсолютными путями:
lesson:context — ${node} "${join(o.appDir, "scripts", "lesson-context.ts")}" <папка курса> [шаг]
validate — ${node} "${join(o.appDir, "scripts", "validate.ts")}" <папка курса>
review:pending и review:apply — ${node} "${join(o.appDir, "scripts", "review.ts")}" pending|apply <аргументы>
Если Node недоступен, сообщи точную ошибку, пропусти эту команду и продолжи подготовку урока.
Запиши результат в LEARN, пройди проверку из инструкции. Уточнений у пользователя не запрашивай. Заверши кратким отчётом по-русски.`;
}

export function createCodexRunner(o: Options): Runner {
  return async ({ prompt, mode, effort, signal, onEvent }) => {
    signal.throwIfAborted();
    if (mode === "skill") await mkdir(o.learningDir, { recursive: true });
    const binary = await locateCodex(o.env);
    const args = [
      "exec",
      "--ephemeral",
      "--json",
      "--skip-git-repo-check",
      "--ignore-user-config",
      "--ignore-rules",
      "-c",
      'approval_policy="never"',
      "-c",
      'default_permissions="player"',
      "-c",
      await filesystemPolicy(o, binary, mode === "skill"),
      "-c",
      'web_search="live"',
      "-c",
      `model_reasoning_effort="${effort}"`,
      "-c",
      'shell_environment_policy.inherit="core"',
      "-c",
      `developer_instructions=${JSON.stringify(instructions(o, mode))}`,
    ];
    if (o.env.CODEX_MODEL) args.push("--model", o.env.CODEX_MODEL);
    args.push("-");
    // npm может запускать нативный CLI через Node-обёртку. Отменяем всю группу.
    const processGroup = process.platform !== "win32";
    const child = spawn(binary, args, {
      cwd: dirname(o.learningDir),
      env: o.env,
      stdio: "pipe",
      detached: processGroup,
    });
    const closed = new Promise<number | null>((resolve, reject) => {
      child.once("error", reject);
      child.once("close", resolve);
    });
    let stderr = "";
    child.stderr.setEncoding("utf8").on("data", (chunk) => {
      stderr = (stderr + chunk).slice(-2000);
    });
    // Ранний выход CLI (например, неверный флаг) может закрыть stdin до записи промпта.
    child.stdin.on("error", () => {});
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    function terminate(signal: NodeJS.Signals) {
      if (!processGroup || !child.pid) {
        child.kill(signal);
        return;
      }
      try {
        process.kill(-child.pid, signal);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ESRCH") throw e;
      }
    }
    function stop() {
      terminate("SIGTERM");
      killTimer ??= setTimeout(() => terminate("SIGKILL"), 2000).unref();
    }
    signal.addEventListener("abort", stop, { once: true });
    if (signal.aborted) stop();
    child.stdin.end(prompt);
    let result = "";
    let failure = "";
    let completed = false;
    async function readEvents() {
      for await (const line of lines) {
        if (!line.trim()) continue;
        const event = JSON.parse(line);
        const item = event.item;
        if (event.type === "item.completed" && item?.type === "agent_message") {
          result = item.text;
          onEvent({ type: "text", text: result });
        } else if (event.type === "item.started" && item) {
          if (item.type === "command_execution") onEvent({ type: "tool", text: String(item.command).slice(0, 240) });
          if (item.type === "web_search") onEvent({ type: "tool", text: "Поиск источников" });
        } else if (event.type === "item.completed" && item?.type === "file_change") {
          onEvent({ type: "tool", text: "Обновлены файлы урока" });
        } else if (event.type === "turn.completed") {
          completed = true;
          if (event.usage)
            onEvent({
              type: "info",
              text: `Токены: вход ${event.usage.input_tokens}, выход ${event.usage.output_tokens}`,
            });
        } else if (event.type === "turn.failed" || event.type === "error") {
          failure = event.error?.message || event.message || "Ошибка Codex";
          onEvent({ type: "error", text: failure });
        }
      }
    }
    try {
      const [code] = await Promise.all([closed, readEvents()]);
      signal.throwIfAborted();
      if (code !== 0 || !completed || !result.trim())
        throw new Error(failure || stderr.trim() || "Codex завершился без ответа");
      return { result };
    } finally {
      if (child.exitCode === null && child.signalCode === null && child.pid) stop();
      await closed.catch(() => {});
      clearTimeout(killTimer);
      signal.removeEventListener("abort", stop);
      lines.close();
    }
  };
}
