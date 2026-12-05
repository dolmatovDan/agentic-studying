import { cn } from "@/lib/utils.ts";
import { IconButton, NavButton } from "./ui.tsx";

export function Dock({
  view,
  slide,
  slideCount,
  onPrev,
  onNext,
  onBackToSlides,
  askOpen,
  onAsk,
}: {
  view: "slides" | "quiz";
  slide: number;
  slideCount: number;
  onPrev: () => void;
  onNext: () => void;
  onBackToSlides: () => void;
  /** Открыто ли поле вопроса по слайду. */
  askOpen: boolean;
  onAsk: () => void;
}) {
  const isLast = slide === slideCount - 1;

  return (
    <footer className="col-span-full border-t border-line bg-surface">
      <div className="grid grid-cols-[auto_1fr_auto] items-center gap-[18px] px-5 py-2.5">
        <div className="flex items-center gap-3">
          {view === "slides" && (
            <IconButton
              className={cn("text-xs", askOpen && "border-accent text-text")}
              title="Задать вопрос по слайду (Q, Shift+Q — сразу в поле)"
              aria-pressed={askOpen}
              onClick={onAsk}
            >
              Спросить
            </IconButton>
          )}
        </div>

        <div />

        <div className="flex items-center gap-2">
          {view === "slides" ? (
            <>
              <span className="text-[11px] text-muted" title="← → или ⌥↑ ⌥↓ (работает и в чате) — слайды">
                ← → · ⌥↑↓
              </span>
              <NavButton disabled={slide === 0} onClick={onPrev}>
                Назад
              </NavButton>
              <span className="min-w-[52px] text-center text-[13px] text-muted">
                {slide + 1} из {slideCount}
              </span>
              <NavButton primary onClick={onNext}>
                {isLast ? "К квизу →" : "Далее"}
              </NavButton>
            </>
          ) : (
            <NavButton onClick={onBackToSlides}>← К слайдам</NavButton>
          )}
        </div>
      </div>
    </footer>
  );
}
