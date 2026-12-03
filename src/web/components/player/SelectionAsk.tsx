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

/** Точка конца выделения (там, где отпустили мышь или курсор клавиатуры). */
function selectionEnd(): { x: number; y: number } | undefined {
  const sel = window.getSelection();
  if (!sel?.focusNode) return undefined;
  const r = document.createRange();
  r.setStart(sel.focusNode, sel.focusOffset);
  r.collapse(true);
  const rect = r.getClientRects()[0] ?? r.getBoundingClientRect();
  if (!rect || (rect.x === 0 && rect.y === 0)) return undefined;
  return { x: rect.right, y: rect.bottom };
}

/**
 * Маленькая кнопка «?» у конца выделенного на слайде текста.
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
    const el = containerRef.current;
    let pointer: { x: number; y: number } | undefined;
    const show = () => {
      const text = selectedTextIn(el);
      const p = pointer ?? selectionEnd();
      setAt(text && p ? { ...p, text } : undefined);
    };
    // Мышь: кнопка там, где отпустили. Клавиатура (Shift+стрелки): у конца выделения.
    const onUp = (e: MouseEvent) => {
      pointer = { x: e.clientX, y: e.clientY };
      setTimeout(show, 0);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.shiftKey || e.key === "Shift") {
        pointer = undefined;
        show();
      }
    };
    const onChange = () => {
      if (!selectedTextIn(el)) setAt(undefined);
    };
    const hide = () => setAt(undefined);
    document.addEventListener("mouseup", onUp);
    document.addEventListener("keyup", onKeyUp);
    document.addEventListener("selectionchange", onChange);
    el?.addEventListener("scroll", hide, { passive: true });
    return () => {
      document.removeEventListener("mouseup", onUp);
      document.removeEventListener("keyup", onKeyUp);
      document.removeEventListener("selectionchange", onChange);
      el?.removeEventListener("scroll", hide);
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
      aria-label="Спросить про выделенное"
      style={{ left: Math.min(at.x + 8, window.innerWidth - 40), top: Math.min(at.y + 8, window.innerHeight - 40) }}
      className="fixed z-50 grid size-8 place-items-center rounded-full bg-accent text-[15px] font-bold text-white shadow-studio hover:scale-105 hover:opacity-95"
    >
      ?
    </button>
  );
}
