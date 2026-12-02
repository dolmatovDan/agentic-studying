import { Calc } from "../content/Calc.tsx";
import { Formula } from "../content/Formula.tsx";
import { Markdown } from "../content/Markdown.tsx";
import type { SlideOf } from "./types.ts";

export function FormulaSlide({ slide }: { slide: SlideOf<"formula"> }) {
  return (
    <>
      <Formula tex={slide.tex} />
      {slide.terms.length > 0 && (
        <div className="grid grid-cols-3 gap-3 max-sm:grid-cols-1">
          {slide.terms.map((t) => (
            <div key={t.name} className="text-sm text-muted">
              <b className="block text-[15px] font-semibold text-text">{t.name}</b>
              {t.body}
            </div>
          ))}
        </div>
      )}
      {slide.calc && <Calc calc={slide.calc} />}
      {slide.body && <Markdown className="mt-[18px]">{slide.body}</Markdown>}
    </>
  );
}
