/**
 * Материалы ученика к теме: ссылки и файлы.
 * - PDF не храним: кладём во временную папку загрузок, агент переводит его скилом /pdf2md
 *   в markdown в `LEARNING_DIR/_materials/<id>/`, после проверки результата удаляется временная копия PDF;
 * - md/txt/картинки сразу кладём в `LEARNING_DIR/_materials/<id>/`.
 * Клиент получает `ref` (`upload:<id>/<файл>` или `vault:learning/_materials/<id>/<файл>`)
 * и передаёт его в задачу агента.
 */
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, rmdir, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
import type { Materials, UploadedMaterial } from "../lib/api.ts";

import { pdfTools } from "./pdf.ts";

export const MATERIALS_DIR = "_materials";
export const MAX_MATERIAL_BYTES = 50 * 1024 * 1024;
const ALLOWED = new Set([".pdf", ".md", ".txt", ".png", ".jpg", ".jpeg", ".webp"]);

/** Имя файла для vault: без пути, пробелы → дефис, только буквы/цифры/.-_ */
export function safeName(name: string): string {
  const ext = extname(name).toLowerCase();
  const stem = basename(name, extname(name))
    .normalize("NFC")
    .replace(/\s+/g, "-")
    .replace(/[^\p{L}\p{N}._-]/gu, "")
    .replace(/^[.-]+/, "")
    .slice(0, 80);
  return `${stem || "file"}${ext}`;
}

const newId = (now: Date) => `${now.toISOString().slice(0, 10)}-${randomBytes(3).toString("hex")}`;

export class MaterialError extends Error {}

export async function saveMaterials(
  files: File[],
  dirs: { learningDir: string; uploadsDir: string },
  now = new Date(),
): Promise<UploadedMaterial[]> {
  if (files.length === 0) throw new MaterialError("нет файлов");
  for (const f of files) {
    if (!ALLOWED.has(extname(f.name).toLowerCase())) {
      throw new MaterialError(`«${f.name}»: можно PDF, md, txt и картинки`);
    }
    if (f.size > MAX_MATERIAL_BYTES) throw new MaterialError(`«${f.name}» больше 50 МБ`);
  }
  // Два одинаковых имени или пара slides.pdf/Slides.md не должны затереть друг друга.
  const targets = new Set<string>();
  const out: UploadedMaterial[] = [];
  for (const f of files) {
    const name = safeName(f.name);
    const target = name.toLowerCase().replace(/\.pdf$/, ".md");
    if (targets.has(target)) throw new MaterialError(`Повтор имени «${name}». Переименуй файл и загрузи заново.`);
    targets.add(target);
  }
  const id = newId(now);
  for (const f of files) {
    const name = safeName(f.name);
    const pdf = name.endsWith(".pdf");
    const dir = pdf ? join(dirs.uploadsDir, id) : join(dirs.learningDir, MATERIALS_DIR, id);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, name), Buffer.from(await f.arrayBuffer()));
    out.push({
      name,
      kind: pdf ? "pdf" : "file",
      ref: pdf ? `upload:${id}/${name}` : `vault:${basename(dirs.learningDir)}/${MATERIALS_DIR}/${id}/${name}`,
      size: f.size,
    });
  }
  return out;
}

export type ResolvedMaterials = {
  urls: string[];
  /** PDF во временной папке и куда положить markdown. */
  pdfs: { pdf: string; md: string }[];
  /** Готовые файлы в vault (абсолютные пути). */
  files: string[];
};

const inside = (p: string, root: string) => p === root || p.startsWith(root + sep);

/** Проверить ref-ы из запроса: файлы существуют и лежат там, где должны. */
export function resolveMaterials(
  m: Materials | undefined,
  dirs: { learningDir: string; uploadsDir: string },
): ResolvedMaterials {
  const res: ResolvedMaterials = { urls: m?.urls ?? [], pdfs: [], files: [] };
  const vault = resolve(dirs.learningDir, "..");
  const materialsRoot = resolve(dirs.learningDir, MATERIALS_DIR);
  const uploads = resolve(dirs.uploadsDir);
  for (const ref of m?.files ?? []) {
    const [kind, rest = ""] = [ref.slice(0, ref.indexOf(":")), ref.slice(ref.indexOf(":") + 1)];
    if (kind === "upload") {
      const pdf = resolve(uploads, rest);
      if (!inside(pdf, uploads) || !pdf.endsWith(".pdf") || !existsSync(pdf)) {
        throw new MaterialError(`файл ${rest} не найден — загрузи заново`);
      }
      const id = relative(uploads, dirname(pdf));
      res.pdfs.push({ pdf, md: join(materialsRoot, id, `${basename(pdf, ".pdf")}.md`) });
    } else {
      const file = resolve(vault, rest);
      if (!inside(file, materialsRoot) || !existsSync(file)) throw new MaterialError(`файл ${rest} не найден`);
      res.files.push(file);
    }
  }
  return res;
}

/** Проверяем всю партию до очистки. В папке могут оставаться PDF из других задач. */
export async function finishPdfs(pdfs: ResolvedMaterials["pdfs"]) {
  for (const { pdf, md } of pdfs) {
    const content = await readFile(md, "utf8").catch(() => "");
    if (!content.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, "").trim()) {
      throw new MaterialError(`Для ${basename(pdf)} не получен Markdown. Проверь npm run setup и повтори загрузку.`);
    }
  }
  for (const { pdf } of pdfs) {
    await rm(pdf, { force: true });
    await rmdir(dirname(pdf)).catch((e) => {
      if (!["ENOTEMPTY", "ENOENT"].includes(e.code)) console.warn("Ошибка очистки загрузки", e);
    });
  }
}

/** Блок промпта для /lesson: что приложил ученик и как с этим работать. */
export function materialsPrompt(m: ResolvedMaterials, vaultDir: string): string {
  if (!m.urls.length && !m.pdfs.length && !m.files.length) return "";
  const rel = (p: string) => relative(vaultDir, p).split(sep).join("/");
  const tools = pdfTools();
  return [
    "",
    "",
    "Материалы ученика к этой теме (главный источник — строй урок прежде всего по ним):",
    ...m.pdfs.map(
      (p) =>
        `- PDF ${p.pdf} — сначала переведи в markdown скилом /pdf2md и запиши результат в ${p.md} (картинки — в папку рядом, как велит скил). PDF временный, его удалят после задачи: дальше работай только с markdown; источник — kind "vault", путь ${rel(p.md)}.`,
    ),
    ...m.files.map((f) => `- файл ${f} — источник kind "vault", путь ${rel(f)}`),
    ...m.urls.map((u) => `- ссылка ${u} — открой страницу; источник kind "web"`),
    ...(m.pdfs.length
      ? [
          `Инструкция /pdf2md: прочитай ${join(tools.skill, "SKILL.md")}.`,
          `PY = ${tools.python}`,
          `SCRIPTS = ${tools.scripts}`,
          "Запускай скрипты по абсолютным путям в кавычках. Окружение уже установлено.",
          "Черновики и рендеры для сверки держи во временной папке. Проверь текст, формулы, код и схемы по изображениям страниц.",
          "В итоговом Markdown используй Mermaid или PNG рядом с результатом. Если конвертация не удалась, остановись и укажи причину.",
        ]
      : []),
    "Запиши эти материалы в источники плана (см. «Материалы ученика» в скиле), чтобы следующие шаги тоже на них опирались.",
  ].join("\n");
}
