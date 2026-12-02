import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { validateCourseDir } from "./validate.ts";

const example = join(import.meta.dirname, "..", "examples", "solana");

describe("validateCourseDir", () => {
  let tmp: string | undefined;
  afterEach(() => {
    if (tmp) rmSync(tmp, { recursive: true, force: true });
    tmp = undefined;
  });

  /** Копия примера во временной папке с тем же именем, чтобы id совпадал. */
  const copy = () => {
    tmp = mkdtempSync(join(tmpdir(), "agentic-studying-"));
    const dir = join(tmp, "solana");
    cpSync(example, dir, { recursive: true });
    return dir;
  };
  const edit = (file: string, fn: (json: Record<string, unknown>) => void) => {
    const json = JSON.parse(readFileSync(file, "utf8"));
    fn(json);
    writeFileSync(file, JSON.stringify(json));
  };

  it("пример Solana проходит без ошибок", () => {
    const res = validateCourseDir(example);
    expect(res.errors).toEqual([]);
    expect(res.warnings).toEqual([]);
    expect(res).toMatchObject({ generated: 2, planned: 4 });
  });

  it("находит ошибки в сломанной копии", () => {
    const dir = copy();
    // Схема: у шага пропало обязательное поле.
    edit(join(dir, "program-types", "01.json"), (s) => {
      delete s.goal;
    });
    // Связи: id шага не совпадает с именем файла, индекс ответа за пределами вариантов.
    edit(join(dir, "program-types", "02.json"), (s) => {
      s.id = "03";
    });
    // Прогресс ссылается на шаг, которого нет в плане.
    edit(join(dir, "progress.json"), (p) => {
      (p.steps as Record<string, unknown>)["program-types/09"] = {
        status: "done",
        startedAt: "2026-12-01T20:10:00+03:00",
      };
    });
    writeFileSync(join(dir, "stray.txt"), "");

    const { errors, warnings } = validateCourseDir(dir);
    const find = (file: string, where: string) => errors.find((e) => e.file === file && e.where.startsWith(where));

    expect(find("program-types/01.json", "goal")).toBeDefined();
    expect(find("program-types/02.json", "id")?.msg).toMatch(/ожидалось «02»/);
    expect(find("progress.json", "steps.program-types/09")?.msg).toMatch(/нет в плане/);
    expect(warnings.map((w) => w.file)).toContain("stray.txt");
  });

  it("битый JSON и отсутствие course.json", () => {
    const dir = copy();
    writeFileSync(join(dir, "course.json"), "{ не json");
    expect(validateCourseDir(dir).errors[0]?.msg).toMatch(/не читается как JSON/);

    rmSync(join(dir, "course.json"));
    expect(validateCourseDir(dir).errors).toEqual([{ file: "course.json", where: "", msg: "файл не найден" }]);
  });
});
