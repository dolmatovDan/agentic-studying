/**
 * Конспекты лекций из `VAULT/lectures/<курс>/NN-slug.md` (их собирает скил konspekt)
 * и колоды вопросов к ним в `LEARNING_DIR/_lectures/`. Конспекты только читаем.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { LECTURES_DIR, LectureDeck, LectureStem } from "../schema/index.ts";
import { readJson } from "./courses.ts";

export type LectureInfo = {
  course: string;
  stem: string;
  /** Номер из шапки (`lecture`) или из имени файла. */
  number: string;
  title: string;
  date?: string;
  status?: string;
  /** Абсолютный путь конспекта. */
  path: string;
  /** Путь от корня vault. */
  source: string;
  modifiedAt: string;
};

export type LectureCourseInfo = { id: string; title: string; lectures: LectureInfo[] };

/** Простейший разбор frontmatter `key: value`. */
export function frontmatter(md: string): Record<string, string> {
  const m = md.match(/^---\n([\s\S]*?)\n---/);
  const out: Record<string, string> = {};
  for (const line of m?.[1]?.split("\n") ?? []) {
    const kv = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (kv) out[kv[1] as string] = (kv[2] as string).replace(/^["']|["']$/g, "").trim();
  }
  return out;
}

const heading = (md: string) => md.match(/^# (.+)$/m)?.[1]?.trim();

/** Все курсы лекций и их конспекты (файлы `NN-slug.md` с `type: konspekt` или без шапки). */
export function listLectures(lecturesDir: string): LectureCourseInfo[] {
  if (!existsSync(lecturesDir)) return [];
  const courses: LectureCourseInfo[] = [];
  for (const id of readdirSync(lecturesDir).sort()) {
    const dir = join(lecturesDir, id);
    if (id.startsWith(".") || id.startsWith("_") || !statSync(dir).isDirectory()) continue;
    const readme = join(dir, "README.md");
    const title = (existsSync(readme) && heading(readFileSync(readme, "utf8"))) || id;
    const lectures: LectureInfo[] = [];
    for (const file of readdirSync(dir).sort()) {
      const stem = file.replace(/\.md$/, "");
      if (!file.endsWith(".md") || !LectureStem.safeParse(stem).success) continue;
      const path = join(dir, file);
      const md = readFileSync(path, "utf8");
      const fm = frontmatter(md);
      if (fm.type && fm.type !== "konspekt") continue;
      lectures.push({
        course: id,
        stem,
        number: fm.lecture ?? stem.split("-")[0] ?? "",
        title: heading(md) ?? stem,
        date: fm.date,
        status: fm.status,
        path,
        source: `lectures/${id}/${file}`,
        modifiedAt: statSync(path).mtime.toISOString(),
      });
    }
    if (lectures.length) courses.push({ id, title, lectures });
  }
  return courses;
}

export function deckFile(learningDir: string, course: string, stem: string): string {
  return join(learningDir, LECTURES_DIR, course, `${stem}.json`);
}

/** Все колоды лекций (битые пропускаются). */
export async function readDecks(learningDir: string): Promise<LectureDeck[]> {
  const root = join(learningDir, LECTURES_DIR);
  if (!existsSync(root)) return [];
  const decks: LectureDeck[] = [];
  for (const course of readdirSync(root)) {
    const dir = join(root, course);
    if (!statSync(dir).isDirectory()) continue;
    for (const file of readdirSync(dir)) {
      if (!file.endsWith(".json")) continue;
      const res = await readJson(join(dir, file), LectureDeck, `${course}/${file}`);
      if (res.ok) decks.push(res.data);
    }
  }
  return decks;
}

export function buildLectureCardsPrompt(l: LectureInfo, existing?: LectureDeck): string {
  return [
    "Ученик хочет повторять лекцию по своему конспекту. Сделай вопросы для интервального повторения.",
    "",
    `Конспект: ${l.path}`,
    `Лекция: «${l.title}» (курс ${l.course}, лекция ${l.number})`,
    `Рядом могут быть материалы: ${l.path.replace(/\/[^/]+\.md$/, `/_src/${l.stem}/`)} (slides.md, notes.md) — по желанию.`,
    ...(existing
      ? [
          "",
          "Вопросы по этой лекции уже были — сделай новый набор, можно оставить удачные (с теми же id):",
          ...existing.questions.map((q) => `- ${q.id}: ${q.prompt.slice(0, 140)}`),
        ]
      : []),
    "",
    "Прочитай конспект целиком и составь 6–10 вопросов:",
    "- по главным идеям, механизмам и причинам («почему», «что будет, если», «чем отличается»),",
    "  а не по мелким фактам и датам; каждый вопрос — одна мысль, ответ в 1–3 предложения;",
    "- примерно 2/3 открытых (`open`: `reference` — образцовый ответ, `rubric` — 2–3 проверяемых пункта),",
    "  остальные `mcq` (3–4 варианта, дистракторы — реальные заблуждения; `explain` — почему верный",
    "  верен и почему остальные нет; `answer` — индекс верного с 0);",
    "- markdown и формулы `$…$` можно; id вопросов — q1, q2, …;",
    "- `sections`: id вопроса → заголовок раздела конспекта (как в файле, без `#`), откуда вопрос.",
    "",
    "Выведи только JSON без пояснений и без ``` вокруг, вида:",
    '{"questions":[{"id":"q1","type":"open","prompt":"…","reference":"…","rubric":["…","…"]},',
    '{"id":"q2","type":"mcq","prompt":"…","options":["…","…","…"],"answer":1,"explain":"…"}],',
    '"sections":{"q1":"…","q2":"…"}}',
  ].join("\n");
}

/** Разобрать ответ агента в колоду. Бросает понятную ошибку, если JSON кривой. */
export function parseLectureCards(text: string, l: LectureInfo, now: Date): LectureDeck {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("агент не вернул JSON с вопросами");
  let raw: { questions?: unknown; sections?: unknown };
  try {
    raw = JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new Error("агент вернул некорректный JSON");
  }
  const res = LectureDeck.safeParse({
    schemaVersion: 1,
    course: l.course,
    stem: l.stem,
    source: l.source,
    title: l.title,
    generatedAt: now.toISOString(),
    questions: raw.questions,
    sections: raw.sections ?? {},
  });
  if (!res.success) {
    const first = res.error.issues[0];
    throw new Error(`вопросы не прошли схему: ${first?.path.join(".")} — ${first?.message}`);
  }
  const ids = res.data.questions.map((q) => q.id);
  if (new Set(ids).size !== ids.length) throw new Error("у вопросов повторяются id");
  return res.data;
}
