import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { connectAgent } from "../src/server/agent/providers.ts";
import { pdfTools } from "../src/server/pdf.ts";
import { appDir, loadWorkspace } from "../src/server/workspace.ts";

const { values } = parseArgs({
  options: { "skip-pdf": { type: "boolean" }, profile: { type: "string" } },
});
if (Number(process.versions.node.split(".")[0]) < 24) throw new Error("Установи Node.js 24 или новее.");
const learning = loadWorkspace();
mkdirSync(learning, { recursive: true });
console.log(`Курсы: ${learning}`);
const profile = join(learning, "learner.md");
if (values.profile?.trim()) {
  if (existsSync(profile)) console.log(`Профиль уже существует. Отредактируй его в ${profile}`);
  else writeFileSync(profile, `${values.profile.trim()}\n`, { flag: "wx" });
}
if (!existsSync(profile)) console.log(`По желанию опиши свой опыт, цели и стиль объяснений в ${profile}`);

const { status } = await connectAgent(appDir, learning);
if (status.configured) console.log(`Агент: ${status.provider}, ${status.auth}`);
else {
  console.error(status.reason);
  process.exitCode = 1;
}

if (!values["skip-pdf"]) {
  const { venv, python, skill } = pdfTools();
  const check = () => execFileSync(python, ["-c", "import pymupdf, pymupdf4llm"], { stdio: "ignore" });
  try {
    if (!existsSync(python)) {
      execFileSync(process.platform === "win32" ? "python" : "python3", ["-m", "venv", venv], { stdio: "inherit" });
    }
    try {
      check();
    } catch {
      execFileSync(
        python,
        ["-m", "pip", "install", "--disable-pip-version-check", "-r", join(skill, "requirements.txt")],
        { stdio: "inherit" },
      );
      check();
    }
    console.log("PDF готов.");
  } catch (e) {
    console.error(
      `PDF недоступен. Проверь Python 3, venv и pip. Для запуска без PDF выполни npm run setup -- --skip-pdf.\n${(e as Error).message}`,
    );
    process.exitCode = 1;
  }
}
if (!process.exitCode) console.log("Запусти npm run dev");
