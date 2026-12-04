/** Курсы изменились (агент сгенерировал шаг или курс) — список слева перезагружается. */
const EVENT = "courses:changed";

export function notifyCoursesChanged() {
  window.dispatchEvent(new Event(EVENT));
}

/** Очередь повторения изменилась (ответ в повторении, квиз, удалённая карточка) — счётчик слева перечитывается. */
const REVIEW_EVENT = "review:changed";

export function notifyReviewChanged() {
  window.dispatchEvent(new Event(REVIEW_EVENT));
}

export function onReviewChanged(fn: () => void): () => void {
  window.addEventListener(REVIEW_EVENT, fn);
  return () => window.removeEventListener(REVIEW_EVENT, fn);
}

export function onCoursesChanged(fn: () => void): () => void {
  window.addEventListener(EVENT, fn);
  return () => window.removeEventListener(EVENT, fn);
}
