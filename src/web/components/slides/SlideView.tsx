import type { Slide } from "../../../schema/index.ts";

export type SlideViewProps = {
  slide: Slide;
  /** Выбранный вариант в pretest-слайде (если уже выбран). */
  pretestChoice?: number;
  onPretestChoice: (option: number) => void;
};

/**
 * ЗАГЛУШКА. Владелец — агент «render»: отрисовка всех видов слайдов (карточка слайда
 * целиком: kicker, заголовок, содержимое, источник). Сигнатуру не менять: её использует плеер.
 */
export function SlideView({ slide }: SlideViewProps) {
  return (
    <section className="rounded-xl bg-surface p-10 shadow-studio">
      <div className="text-xs font-semibold tracking-wider text-accent uppercase">{slide.kicker ?? slide.kind}</div>
      <h1 className="mt-2 text-[1.9rem] font-[650]">{slide.title}</h1>
    </section>
  );
}
