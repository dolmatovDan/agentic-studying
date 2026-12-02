const intl = new Map<number, Intl.NumberFormat>();

/** Число в формате ru-RU: пробелы между разрядами, запятая; точность зависит от величины. */
export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  const digits = abs >= 100 ? 0 : abs >= 1 ? 2 : 6;
  let f = intl.get(digits);
  if (!f) {
    f = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: digits });
    intl.set(digits, f);
  }
  // −0 после округления показываем как 0.
  return f.format(value).replace(/^-(0(,0*)?)$/, "$1");
}

/** Подставляет результат в шаблон `format` из схемы: `{result}` → число в ru-RU формате. */
export function formatCalcResult(format: string, result: number): string {
  return format.replaceAll("{result}", formatNumber(result));
}
