import type { ReactNode } from "react";
import { cn } from "@/lib/utils.ts";

export type SideTab = "questions" | "transcript";

const TABS: { id: SideTab; label: string; key: string }[] = [
  { id: "questions", label: "Вопросы", key: "Q" },
  { id: "transcript", label: "Текст", key: "T" },
];

/** Правая панель плеера: вкладки «Вопросы» и «Текст озвучки». */
export function SidePanel({
  tab,
  onTab,
  onClose,
  questionCount,
  children,
}: {
  tab: SideTab;
  onTab: (t: SideTab) => void;
  onClose: () => void;
  /** Сколько вопросов на текущем слайде (бейдж на вкладке). */
  questionCount: number;
  children: ReactNode;
}) {
  return (
    <aside className="flex min-h-0 flex-col border-l border-line bg-surface">
      <div className="flex items-center gap-1 border-b border-line px-3 py-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => onTab(t.id)}
            title={`${t.label} (${t.key})`}
            aria-pressed={tab === t.id}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm text-muted hover:text-text",
              tab === t.id && "bg-surface-2 font-medium text-text",
            )}
          >
            {t.label}
            {t.id === "questions" && questionCount > 0 && (
              <span className="ml-1.5 rounded-full bg-accent-soft px-1.5 text-xs text-accent">{questionCount}</span>
            )}
          </button>
        ))}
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
