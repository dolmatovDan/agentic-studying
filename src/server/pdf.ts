import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { appDir, resolvePath } from "./workspace.ts";

export function pdfTools(app = appDir, env = process.env) {
  const local = join(app, ".data", "pdf2md-venv");
  const legacy = join(homedir(), ".cache", "pdf2md-venv");
  const executable = process.platform === "win32" ? "Scripts/python.exe" : "bin/python";
  let venv = local;
  if (env.PDF2MD_VENV) venv = resolvePath(env.PDF2MD_VENV, app);
  else if (!existsSync(local) && existsSync(join(legacy, executable))) venv = legacy;
  const skill = join(app, "skills", "pdf2md");
  return { venv, python: join(venv, executable), skill, scripts: join(skill, "scripts") };
}

export async function checkPdfTools() {
  const { python } = pdfTools();
  await promisify(execFile)(python, ["-c", "import pymupdf, pymupdf4llm"], { timeout: 30000 });
}
