/**
 * Свои карточки повторения курса (`<курс>/cards.json`): из вопросов ученика (ask) и из отзыва
 * на объяснение своими словами (explain). Агент дописывает в конец ответа блок в строгом формате,
 * сервер вырезает его из текста для ученика, сохраняет карточку и ставит её в очередь повторения.
 * Здесь — разбор блока и чистые функции над прогрессом и карточками; запись — progress-store.ts.
 */
import { randomBytes } from "node:crypto";
import { type CourseCard, type CourseCards, OpenQuestion, type Progress, SCHEMA_VERSION } from "../schema/index.ts";
import { localDate, ProgressError } from "./progress.ts";

export const CARDS_FILE = "cards.json";

/** Черновик карточки из ответа агента. */
export type CardDraft = { prompt: string; reference: string; rubric: string[] };

/** Требование к агенту: как оформить карточку (общая часть промптов ask и explain). */
export const CARD_FORMAT = [
  "=== КАРТОЧКА ===",
  "ВОПРОС: вопрос на понимание — не пересказ вопроса ученика, а проверка, что он теперь понял суть",
  "ЭТАЛОН: правильный ответ в 1–3 предложениях",
  "КРИТЕРИИ:",
  "- что обязательно должно быть в ответе (2–3 пункта)",
  "- …",
  "=== КОНЕЦ ===",
];
export const NO_CARD = "=== КАРТОЧКИ НЕТ ===";

const START = /^[ \t>]*`*\s*=+\s*КАРТОЧКА\s*=+\s*`*[ \t]*$/im;
const END = /^[ \t>]*`*\s*=+\s*КОНЕЦ(?:\s+КАРТОЧКИ)?\s*=+\s*`*[ \t]*$/im;
const NONE = /^[ \t>]*`*\s*=+\s*КАРТОЧ(?:КИ|ЕК)\s+НЕТ\s*=+\s*`*[ \t]*$/gim;
const FIELD = /^\s*[*_]*\s*(ВОПРОС|ЭТАЛОН|КРИТЕРИИ)\s*[*_]*\s*:\s*[*_]*\s*(.*)$/i;
const BULLET = /^\s*(?:[-*•]|\d+[.)])\s+/;

/** Поля блока; null — блок битый (нет вопроса, эталона или критериев). */
function parseBlock(body: string): CardDraft | null {
  const fields: Record<string, string[]> = {};
  let cur: string | undefined;
  for (const line of body.split("\n")) {
    const m = line.match(FIELD);
    if (m) {
      cur = (m[1] ?? "").toUpperCase();
      fields[cur] = m[2]?.trim() ? [m[2].trim()] : [];
    } else if (cur) fields[cur]?.push(line);
  }
  const join = (k: string) => (fields[k] ?? []).join("\n").trim();
  const prompt = join("ВОПРОС");
  const reference = join("ЭТАЛОН");
  const rubric = (fields.КРИТЕРИИ ?? [])
    .map((l) => l.replace(BULLET, "").trim())
    .filter(Boolean)
    .slice(0, 5);
  if (!prompt || !reference || rubric.length === 0) return null;
  return { prompt, reference, rubric };
}

/**
 * Вырезает из ответа агента блоки карточек и маркер «карточки нет». Возвращает текст для ученика
 * и до `max` разобранных карточек. Битый блок (нет конца или полей) вырезается, но карточки не даёт;
 * нет блока — текст как есть.
 */
export function extractCards(text: string, max: number): { text: string; cards: CardDraft[] } {
  let rest = text;
  const cards: CardDraft[] = [];
  for (;;) {
    const s = rest.match(START);
    if (s?.index === undefined) break;
    const after = rest.slice(s.index + s[0].length);
    const e = after.match(END);
    const body = e?.index === undefined ? after : after.slice(0, e.index);
    const tail = e?.index === undefined ? "" : after.slice(e.index + e[0].length);
    const card = e ? parseBlock(body) : null;
    if (card && cards.length < max) cards.push(card);
    rest = `${rest.slice(0, s.index)}\n${tail}`;
  }
  rest = rest
    .replace(NONE, "")
    // остатки обёрток вокруг вырезанного блока: пустой ```-блок и разделитель в конце
    .replace(/```\w*\s*```/g, "")
    .replace(/(\n\s*(?:---+|\*\*\*+)\s*)+$/, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { text: rest, cards };
}

export const emptyCards = (course: string): CourseCards => ({ schemaVersion: SCHEMA_VERSION, course, cards: [] });

export const newCardId = () => `x-${randomBytes(4).toString("hex")}`;

/** Ключ карточки в очереди повторения: `<подтема>/<NN>/<id>`. */
export const cardKey = (c: Pick<CourseCard, "step" | "id">) => `${c.step}/${c.id}`;

/**
 * Добавить карточки: в cards.json и в очередь повторения с первой датой — завтра.
 * Черновики, не прошедшие схему вопроса, пропускаются.
 */
export function addCards(
  progress: Progress,
  store: CourseCards,
  drafts: CardDraft[],
  ctx: { step: string; from: CourseCard["from"] },
  now: Date,
  newId: () => string = newCardId,
): { progress: Progress; cards: CourseCards; ids: string[] } {
  const taken = new Set(store.cards.map((c) => c.id));
  const added: CourseCard[] = [];
  for (const d of drafts) {
    let id = newId();
    while (taken.has(id)) id = newId();
    const q = OpenQuestion.safeParse({ id, type: "open", ...d });
    if (!q.success) continue;
    taken.add(id);
    added.push({ id, step: ctx.step, from: ctx.from, question: q.data, createdAt: now.toISOString() });
  }
  if (!added.length) return { progress, cards: store, ids: [] };
  return {
    progress: {
      ...progress,
      reviewQueue: [
        ...progress.reviewQueue,
        ...added.map((c) => ({
          question: cardKey(c),
          reason: ctx.from.kind,
          due: localDate(now, 1),
          intervalDays: 1,
        })),
      ],
    },
    cards: { ...store, cards: [...store.cards, ...added] },
    ids: added.map((c) => c.id),
  };
}

/** Убрать карточку: из cards.json, из очереди и ссылки на неё из вопросов и объяснений. */
export function removeCard(
  progress: Progress,
  store: CourseCards,
  id: string,
): { progress: Progress; cards: CourseCards } {
  const card = store.cards.find((c) => c.id === id);
  if (!card) throw new ProgressError(404, `карточки ${id} нет`);
  const key = cardKey(card);
  return {
    cards: { ...store, cards: store.cards.filter((c) => c.id !== id) },
    progress: {
      ...progress,
      reviewQueue: progress.reviewQueue.filter((r) => r.question !== key),
      questions: progress.questions.map((q) => {
        if (q.card !== id) return q;
        const { card: _card, ...rest } = q;
        return rest;
      }),
      explanations: Object.fromEntries(
        Object.entries(progress.explanations).map(([k, e]) => [k, { ...e, cards: e.cards.filter((c) => c !== id) }]),
      ),
    },
  };
}
