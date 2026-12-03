import type { ReactNode } from "react";

/** Правая панель плеера: вопросы по слайду. */
export function SidePanel({
  onClose,
  questionCount,
  width,
  onResize,
  onResizing,
  onResetWidth,
  children,
}: {
  onClose: () => void;
  /** Сколько вопросов на текущем слайде (бейдж на вкладке). */
  questionCount: number;
  width: number;
  onResize: (w: number) => void;
  onResizing: (on: boolean) => void;
  onResetWidth: () => void;
  children: ReactNode;
}) {
  return (
    <aside className="relative flex min-h-0 flex-col border-l border-line bg-surface">
      {/* Ручка ширины: тянуть за левый край, двойной клик — сбросить. */}
      {/* biome-ignore lint/a11y/useSemanticElements: перетаскиваемый разделитель — паттерн ARIA splitter, <hr> для него не подходит */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Ширина панели"
        aria-valuenow={width}
        title="Потяни, чтобы изменить ширину · двойной клик — сбросить"
        onDoubleClick={onResetWidth}
        onPointerDown={(e) => {
          e.preventDefault();
          const startX = e.clientX;
          const startW = width;
          const max = () => Math.min(1000, Math.round(window.innerWidth * 0.65));
          onResizing(true);
          const move = (ev: PointerEvent) => onResize(Math.max(300, Math.min(max(), startW + startX - ev.clientX)));
          const up = () => {
            onResizing(false);
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
          };
          window.addEventListener("pointermove", move);
          window.addEventListener("pointerup", up);
        }}
        className="absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize after:absolute after:inset-y-0 after:left-[3px] after:w-0.5 after:bg-accent after:opacity-0 after:transition-opacity hover:after:opacity-100"
      />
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
