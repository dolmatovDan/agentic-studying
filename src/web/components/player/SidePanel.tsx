import type { ReactNode } from "react";

/** Правая панель плеера: вопросы по слайду. */
export function SidePanel({
  onClose,
  questionCount,
  children,
}: {
  onClose: () => void;
  /** Сколько вопросов на текущем слайде (бейдж на вкладке). */
  questionCount: number;
  children: ReactNode;
}) {
  return (
    <aside className="flex min-h-0 flex-col border-l border-line bg-surface">
      <div className="flex items-center gap-1 border-b border-line px-3 py-2">
        <span className="px-2 py-1.5 text-sm font-medium" title="Вопросы по слайду (Q)">
          Вопросы
          {questionCount > 0 && (
            <span className="ml-1.5 rounded-full bg-accent-soft px-1.5 text-xs text-accent">{questionCount}</span>
          )}
        </span>
        <span className="flex-1" />
        <button
          type="button"
          onClick={onClose}
          title="Закрыть панель"
          aria-label="Закрыть панель"
          className="grid size-7 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-text"
        >
          ✕
        </button>
      </div>
      <div className="min-h-0 flex-1">{children}</div>
    </aside>
  );
}
