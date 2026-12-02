/** Чистые функции для субтитров озвучки: слова, текущее слово, фразы для синтеза. */

export type Word = { text: string; start: number; end: number };

/** Слова текста с позициями символов (`end` — не включительно). */
export function splitWords(text: string): Word[] {
  return Array.from(text.matchAll(/\S+/g), (m) => ({ text: m[0], start: m.index, end: m.index + m[0].length }));
}

/** Индекс слова, на котором стоит `charIndex`: последнее слово, начавшееся не позже него. −1, если таких нет. */
export function wordIndexAt(words: Word[], charIndex: number): number {
  let lo = 0;
  let hi = words.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if ((words[mid] as Word).start <= charIndex) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

export type Chunk = { start: number; text: string };

/**
 * Делит текст начиная с `from` на фразы для отдельных utterance. Короткие фразы
 * не дают Chrome оборвать длинную озвучку и позволяют продолжать с середины.
 */
export function sentenceChunks(text: string, from = 0): Chunk[] {
  const out: Chunk[] = [];
  for (const m of text.slice(from).matchAll(/[^.!?…]+[.!?…]*/g)) {
    const lead = m[0].length - m[0].trimStart().length;
    const body = m[0].trim();
    if (body) out.push({ start: from + m.index + lead, text: body });
  }
  return out;
}

export type SubtitleWindow = {
  /** Начало текста обрезано («… »). */
  clipped: boolean;
  before: string;
  current: string;
  after: string;
};

/**
 * Окно субтитров вокруг текущего слова: до `keep` слов перед ним, само слово и остаток.
 * Нужно, чтобы подсвеченное слово не уезжало за край однострочной панели.
 */
export function subtitleWindow(words: Word[], index: number, keep = 6): SubtitleWindow {
  if (index < 0 || index >= words.length) {
    return { clipped: false, before: "", current: "", after: words.map((w) => w.text).join(" ") };
  }
  const from = Math.max(0, index - keep);
  const join = (ws: Word[]) => ws.map((w) => w.text).join(" ");
  return {
    clipped: from > 0,
    before: join(words.slice(from, index)),
    current: (words[index] as Word).text,
    after: join(words.slice(index + 1)),
  };
}

/** Скорости озвучки по кругу. */
export const SPEECH_RATES = [0.75, 1, 1.25, 1.5] as const;

export function nextRate(rate: number): number {
  const i = (SPEECH_RATES as readonly number[]).indexOf(rate);
  return SPEECH_RATES[(i + 1) % SPEECH_RATES.length] as number;
}

type VoiceLike = { lang: string; localService: boolean; default?: boolean };

/** Русский голос: локальный предпочтительнее сетевого. */
export function pickRussianVoice<V extends VoiceLike>(voices: readonly V[]): V | undefined {
  const ru = voices.filter((v) => v.lang.toLowerCase().replace("_", "-").startsWith("ru"));
  return ru.find((v) => v.localService) ?? ru[0];
}
