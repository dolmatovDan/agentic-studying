import { cn } from "@/lib/utils";
import { Markdown } from "../content/Markdown.tsx";
import type { SlideOf } from "./types.ts";

const KEYS = "ABCDEF";

type Props = {
  slide: SlideOf<"pretest">;
  choice?: number;
  onChoice: (option: number) => void;
};

/** «Угадай до объяснения»: выбор подсвечивается, правильный ответ здесь не раскрывается. */
export function PretestSlide({ slide, choice, onChoice }: Props) {
  const chosen = choice !== undefined;
  return (
    <>
      <div className="mt-5 grid gap-2.5">
        {slide.options.map((option, i) => {
          const sel = choice === i;
          return (
            <button
              // biome-ignore lint/suspicious/noArrayIndexKey: варианты статичны, индекс — это и есть ответ
              key={i}
              type="button"
              aria-pressed={sel}
              onClick={() => onChoice(i)}
              className={cn(
                "flex items-center gap-3 rounded-[10px] border-[1.5px] border-line bg-surface px-4 py-3 text-left transition-colors duration-150 hover:border-accent",
                sel && "border-accent bg-accent-soft",
              )}
            >
              <span
                className={cn(
                  "grid size-6 flex-none place-items-center rounded-md bg-surface-2 text-xs font-bold text-muted",
                  sel && "bg-accent text-white",
                )}
              >
                {KEYS[i]}
              </span>
              <Markdown className="min-w-0 flex-1 [&_p]:m-0">{option}</Markdown>
            </button>
          );
        })}
      </div>
      {chosen && slide.afterNote && (
        <Markdown className="mt-[18px] rounded-lg bg-surface-2 px-4 py-3 text-[15px] text-muted">
          {slide.afterNote}
        </Markdown>
      )}
    </>
  );
}
