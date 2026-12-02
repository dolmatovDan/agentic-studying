/** Диапазон строк [с, по], нумерация с 1, обе границы включительно (как `LineRange` в схеме). */
export type LineRange = readonly [number, number];

/** Попадает ли строка (нумерация с 1) в один из диапазонов. */
export function isLineHighlighted(line: number, ranges: readonly LineRange[]): boolean {
  return ranges.some(([from, to]) => line >= from && line <= to);
}

/** Подпись диапазона для аннотации: «строка 3» или «строки 9–12». */
export function lineRangeLabel([from, to]: LineRange): string {
  return from === to ? `строка ${from}` : `строки ${from}–${to}`;
}

/** Разбивает код на строки; завершающий перевод строки не даёт лишней пустой строки. */
export function splitLines(code: string): string[] {
  const lines = code.replace(/\r\n?/g, "\n").split("\n");
  if (lines.length > 1 && lines.at(-1) === "") lines.pop();
  return lines;
}
