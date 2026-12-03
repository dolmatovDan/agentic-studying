import { type RefObject, useEffect, useState } from "react";

const MAX_QUOTE = 2000;

/** Выделенный текст внутри контейнера (или undefined). */
export function selectedTextIn(container: HTMLElement | null): string | undefined {
  const sel = window.getSelection();
  if (!container || !sel || sel.isCollapsed || sel.rangeCount === 0) return undefined;
  const range = sel.getRangeAt(0);
  if (!container.contains(range.commonAncestorContainer)) return undefined;
  const text = sel.toString().replace(/\s+\n/g, "\n").trim();
  return text ? text.slice(0, MAX_QUOTE) : undefined;
}

/**
 * Плавающая кнопка «Спросить» у выделенного на слайде текста.
 * Нажатие передаёт цитату в панель вопросов.
 */
export function SelectionAsk({
  containerRef,
  onAsk,
}: {
  containerRef: RefObject<HTMLElement | null>;
  onAsk: (quote: string) => void;
}) {
  const [at, setAt] = useState<{ x: number; y: number; text: string }>();

  useEffect(() => {
    const update = () => {
      const text = selectedTextIn(containerRef.current);
      if (!text) return setAt(undefined);
      const rect = window.getSelection()?.getRangeAt(0).getBoundingClientRect();
      if (!rect) return setAt(undefined);
      setAt({ x: rect.left + rect.width / 2, y: rect.top, text });
    };
    const hide = () => setAt(undefined);
    document.addEventListener("selectionchange", update);
    const scroller = containerRef.current;
    scroller?.addEventListener("scroll", hide, { passive: true });
    return () => {
      document.removeEventListener("selectionchange", update);
      scroller?.removeEventListener("scroll", hide);
    };
  }, [containerRef]);

  if (!at) return null;
  return (
    <button
      type="button"
      // mousedown не должен снимать выделение до клика
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        onAsk(at.text);
        window.getSelection()?.removeAllRanges();
        setAt(undefined);
      }}
      title="Спросить про выделенное (Q)"
      style={{ left: at.x, top: Math.max(at.y - 44, 8) }}
      className="fixed z-50 -translate-x-1/2 rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-white shadow-studio hover:opacity-90"
    >
      ? Спросить
    </button>
  );
}
