/**
 * Что агенту из плеера можно делать на моём компьютере. Проверка вызывается
 * PreToolUse-хуком перед КАЖДЫМ вызовом инструмента — независимо от правил
 * разрешений в ~/.claude/settings.json.
 *
 * - читать — только внутри readRoots (vault, код, временная папка);
 * - писать файлы — только внутри writeRoots (~/brain/learning, временная папка);
 * - Bash — только команды из белого списка: чтение, git только на чтение
 *   и npm-скрипты приложения (validate, lesson:context, review:*).
 */
import { homedir } from "node:os";
import { isAbsolute, join, resolve, sep } from "node:path";

export type GuardConfig = {
  /** Рабочая папка агента: относительно неё разрешаются относительные пути. */
  cwd: string;
  readRoots: string[];
  writeRoots: string[];
  /** Скил pdf2md из vault: папки его скриптов (в vault и через симлинк в .agent-home) и python из его venv. */
  pdf2md?: { scripts: string | string[]; python: string };
};

export type Verdict = { ok: true } | { ok: false; reason: string };

const OK: Verdict = { ok: true };
const no = (reason: string): Verdict => ({ ok: false, reason });

export function expandPath(p: string, cwd: string): string {
  if (p === "~") return homedir();
  if (p.startsWith("~/")) return resolve(homedir(), p.slice(2));
  return isAbsolute(p) ? resolve(p) : resolve(cwd, p);
}

export function within(path: string, roots: string[]): boolean {
  return roots.some((r) => {
    const root = resolve(r);
    return path === root || path.startsWith(root.endsWith(sep) ? root : root + sep);
  });
}

const READ_TOOLS = new Set(["Read", "Grep", "Glob"]);
const WRITE_TOOLS = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);
const FREE_TOOLS = new Set(["WebFetch", "WebSearch", "Skill", "TodoWrite", "ToolSearch"]);

export function checkTool(name: string, input: unknown, cfg: GuardConfig): Verdict {
  const args = (input ?? {}) as Record<string, unknown>;
  const str = (k: string) => (typeof args[k] === "string" ? (args[k] as string) : undefined);

  if (FREE_TOOLS.has(name)) return OK;

  if (READ_TOOLS.has(name)) {
    const p = str("file_path") ?? str("path") ?? str("notebook_path");
    if (!p) return OK; // по умолчанию — cwd, а он внутри readRoots
    const abs = expandPath(p, cfg.cwd);
    return within(abs, cfg.readRoots) ? OK : no(`чтение вне разрешённых папок: ${abs}`);
  }

  if (WRITE_TOOLS.has(name)) {
    const p = str("file_path") ?? str("notebook_path");
    if (!p) return no("не указан путь файла");
    const abs = expandPath(p, cfg.cwd);
    return within(abs, cfg.writeRoots)
      ? OK
      : no(`запись разрешена только в ${cfg.writeRoots.join(", ")}; а тут ${abs}`);
  }

  if (name === "Bash") {
    const cmd = str("command");
    return cmd ? checkBash(cmd, cfg) : no("пустая команда");
  }

  return no(`инструмент ${name} в плеере не разрешён`);
}

/* ---------------- Bash ---------------- */

const READ_ONLY = new Set([
  "ls",
  "cat",
  "head",
  "tail",
  "wc",
  "grep",
  "rg",
  "date",
  "pwd",
  "echo",
  "test",
  "jq",
  "sort",
  "uniq",
  "cut",
  "tr",
  "basename",
  "dirname",
  "realpath",
  "tree",
  "cd",
  "true",
  "file",
  "stat",
  "diff",
]);
const GIT_READ = new Set([
  "log",
  "show",
  "rev-parse",
  "ls-files",
  "status",
  "diff",
  "blame",
  "branch",
  "ls-tree",
  "cat-file",
  "describe",
]);
const NPM_SCRIPTS = new Set(["validate", "lesson:context", "review:pending", "review:apply", "schema:export"]);

const BASH_HINT =
  "Разрешены: чтение (ls, cat, grep, find без -exec/-delete, sed -n, git log/show/…), mkdir -p в разрешённых папках " +
  "и npm run -s validate | lesson:context | review:pending | review:apply. Файлы пиши инструментом Write.";

export function checkBash(command: string, cfg: GuardConfig): Verdict {
  // Безобидные перенаправления stderr убираем, остальные запрещены (пиши через Write).
  const cleaned = command.replace(/\s2>\s*\/dev\/null/g, " ").replace(/\s2>&1/g, " ");
  if (/[`]|\$\(|>|<\(/.test(cleaned)) return no(`подстановки и перенаправления запрещены. ${BASH_HINT}`);

  const segments = cleaned
    .split(/&&|\|\||;|\||\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const seg of segments) {
    const v = checkSegment(seg, cfg);
    if (!v.ok) return v;
  }
  return OK;
}

function tokenize(seg: string): string[] {
  // Простое разбиение с учётом кавычек — нам нужны только имя команды и флаги.
  return (seg.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map((t) => t.replace(/^(["'])(.*)\1$/, "$2"));
}

function checkSegment(seg: string, cfg: GuardConfig): Verdict {
  const tokens = tokenize(seg);
  // Ведущие присваивания окружения (FOO=bar cmd) запрещаем — незачем.
  const [cmd, ...rest] = tokens;
  if (!cmd) return OK;
  if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(cmd)) return no(`переменные окружения в команде запрещены. ${BASH_HINT}`);

  if (READ_ONLY.has(cmd)) return OK;

  if (cmd === "find") {
    return rest.some((t) => /^-(exec|execdir|delete|ok|okdir|fprint|fprintf|fls)$/.test(t))
      ? no(`find без -exec/-delete. ${BASH_HINT}`)
      : OK;
  }
  if (cmd === "sed") {
    if (rest.some((t) => t === "-i" || t.startsWith("-i") || t === "--in-place"))
      return no(`sed -i запрещён. ${BASH_HINT}`);
    return rest.includes("-n") ? OK : no(`только sed -n. ${BASH_HINT}`);
  }
  if (cmd === "git") {
    let i = 0;
    while (rest[i] === "-C" || rest[i] === "--no-pager") i += rest[i] === "-C" ? 2 : 1;
    const sub = rest[i];
    return sub && GIT_READ.has(sub) ? OK : no(`git только на чтение (${[...GIT_READ].join(", ")}). ${BASH_HINT}`);
  }
  if (cmd === "mkdir") {
    const paths = rest.filter((t) => !t.startsWith("-"));
    const bad = paths.map((p) => expandPath(p, cfg.cwd)).filter((p) => !within(p, cfg.writeRoots));
    return bad.length ? no(`mkdir вне разрешённых папок: ${bad.join(", ")}`) : OK;
  }
  if (cfg.pdf2md) {
    const v = checkPdf2md(cmd, rest, cfg, cfg.pdf2md);
    if (v) return v;
  }
  if (cmd === "npm") {
    const run = rest.indexOf("run");
    const script = rest.slice(run + 1).find((t) => !t.startsWith("-"));
    const before = rest.slice(0, run);
    const onlyPrefix = before.every((t, i) => t === "--prefix" || before[i - 1] === "--prefix" || t === "-s");
    return run !== -1 && onlyPrefix && script && NPM_SCRIPTS.has(script)
      ? OK
      : no(`из npm разрешены только скрипты ${[...NPM_SCRIPTS].join(", ")}. ${BASH_HINT}`);
  }
  return no(`команда «${cmd}» не разрешена. ${BASH_HINT}`);
}

/**
 * Скрипты скила pdf2md: `sh <scripts>/venv.sh` и `<venv python> <scripts>/{probe,draft,crop}.py …`.
 * Входной PDF — из разрешённых на чтение папок, результат (draft: md, crop: png) — только в папки записи.
 * Возвращает undefined, если команда не про pdf2md.
 */
function checkPdf2md(
  cmd: string,
  rest: string[],
  cfg: GuardConfig,
  p: NonNullable<GuardConfig["pdf2md"]>,
): Verdict | undefined {
  const abs = (t: string) => expandPath(t, cfg.cwd);
  const dirs = Array.isArray(p.scripts) ? p.scripts : [p.scripts];
  const inScripts = (t: string) => {
    const d = dirs.find((x) => abs(t).startsWith(`${x}/`));
    return d ? abs(t).slice(d.length + 1) : "";
  };
  if (cmd === "sh" && rest.length === 1 && inScripts(rest[0] as string) === "venv.sh") return OK;
  if (abs(cmd) !== p.python) return undefined;
  const [script = "", pdf = "", ...args] = rest;
  const name = inScripts(script);
  if (!["probe.py", "draft.py", "crop.py"].includes(name)) return no(`python — только скрипты pdf2md. ${BASH_HINT}`);
  if (!within(abs(pdf), cfg.readRoots)) return no(`pdf2md: PDF вне разрешённых папок: ${pdf}`);
  const out = name === "draft.py" ? args[0] : name === "crop.py" ? args[1] : undefined;
  if (name !== "probe.py" && (!out || !within(abs(out), cfg.writeRoots))) {
    return no(`pdf2md: результат можно писать только в ${cfg.writeRoots.join(", ")}`);
  }
  return OK;
}
