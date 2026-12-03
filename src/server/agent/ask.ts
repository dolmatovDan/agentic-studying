/**
 * Вопрос ученика по слайду → промпт для агента в режиме «answer» (только чтение).
 * Агент получает текущий слайд целиком, оглавление шага, прошлые вопросы по шагу
 * и пути к файлу шага и источникам — чтобы отвечать в рамках урока.
 */
import type { Course, Progress, Slide, Source, Step } from "../../schema/index.ts";

export type AskContext = {
  course: Course;
  step: Step;
  /** Абсолютный путь к файлу шага. */
  stepFile: string;
  /** Папка vault (для путей источников vault). */
  vaultDir: string;
  slide?: number;
  text: string;
  /** Фрагмент слайда, который ученик выделил. */
  quote?: string;
  quoteFrom?: "slide" | "answer";
  /** Абсолютные пути к картинкам, которые приложил ученик. */
  images?: string[];
  progress: Progress;
};

function sourceLine(s: Source, vaultDir: string): string {
  if (s.kind === "web") return `- ${s.label}: ${s.url}`;
  if (s.kind === "vault") return `- ${s.label}: ${vaultDir}/${s.path}`;
  return `- ${s.label}: ${s.path}${s.lines ? ` (строки ${s.lines[0]}–${s.lines[1]})` : ""}`;
}

/** Слайд без служебных полей — то, что видел ученик. */
function slideForPrompt(slide: Slide): string {
  const { id: _id, sources: _sources, ...rest } = slide;
  return JSON.stringify(rest, null, 2);
}

export function buildAskPrompt(c: AskContext): string {
  const key = `${c.step.subtopic}/${c.step.id}`;
  const slide = c.slide === undefined ? undefined : c.step.slides[c.slide];
  const sources = [
    ...new Map(
      (slide ? slide.sources : c.step.slides.flatMap((s) => s.sources)).map((s) => [JSON.stringify(s), s]),
    ).values(),
  ];
  const earlier = c.progress.questions.filter((q) => q.step === key && q.answer);

  const out: string[] = [
    "Ученик проходит урок в плеере и задал вопрос. Ответь ему.",
    "",
    `Курс «${c.course.title}»: ${c.course.description}`,
  ];
  if (c.course.goals.length) out.push(`Цели ученика: ${c.course.goals.map((g) => `«${g}»`).join("; ")}`);
  out.push(
    "",
    `Шаг «${c.step.title}» — цель шага: ${c.step.goal}`,
    `Файл шага (все слайды, квиз, источники): ${c.stepFile}`,
    "Слайды шага:",
    ...c.step.slides.map((s, i) => `${i === c.slide ? "→" : " "} ${i + 1}. ${s.title}`),
  );
  if (slide && c.slide !== undefined) {
    out.push(
      "",
      `Вопрос задан на слайде ${c.slide + 1} (${slide.kind}). Его содержимое:`,
      "```json",
      slideForPrompt(slide),
      "```",
    );
  }
  if (sources.length) out.push("", "Источники:", ...sources.map((s) => sourceLine(s, c.vaultDir)));
  if (earlier.length) {
    out.push("", "Раньше по этому шагу ученик спрашивал (не повторяй, но можешь опираться):");
    for (const q of earlier) out.push(`- В: ${q.text}`, `  О: ${(q.answer ?? "").replace(/\s+/g, " ").slice(0, 400)}`);
  }
  if (c.quote?.trim()) {
    out.push(
      "",
      c.quoteFrom === "answer"
        ? "Ученик процитировал фрагмент твоего прошлого ответа (см. «Раньше по этому шагу…») и спрашивает именно про него:"
        : "Ученик выделил на слайде этот фрагмент и спрашивает именно про него:",
      ...c.quote
        .trim()
        .split("\n")
        .map((l) => `> ${l}`),
    );
  }
  if (c.images?.length) {
    out.push(
      "",
      "Ученик приложил картинки (скриншоты) — открой каждую инструментом Read и учти в ответе:",
      ...c.images.map((p) => `- ${p}`),
    );
  }
  out.push(
    "",
    "Вопрос ученика:",
    ...c.text
      .trim()
      .split("\n")
      .map((l) => `> ${l}`),
    "",
    "Как отвечать:",
    "- по-русски, на «ты», по существу: 1–3 коротких абзаца markdown; формулы `$…$`, короткий код в блоках — можно;",
    "- опирайся на слайд и шаг; если нужно — открой файл шага, источники или документацию. Не уверен — скажи прямо;",
    "- если вопрос тянет на отдельную тему, в конце одной строкой предложи добавить её целью курса;",
    "- выведи только сам ответ ученику, без вступлений о том, что ты читал или делал.",
  );
  return out.join("\n");
}
