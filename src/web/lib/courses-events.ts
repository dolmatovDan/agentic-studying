/** Курсы изменились (агент сгенерировал шаг или курс) — список слева перезагружается. */
const EVENT = "courses:changed";

export function notifyCoursesChanged() {
  window.dispatchEvent(new Event(EVENT));
}

export function onCoursesChanged(fn: () => void): () => void {
  window.addEventListener(EVENT, fn);
  return () => window.removeEventListener(EVENT, fn);
}
