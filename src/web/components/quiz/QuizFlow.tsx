import type { Progress, Step } from "../../../schema/index.ts";

export type QuizFlowProps = {
  courseId: string;
  step: Step;
  progress: Progress;
  /** Вызывается с новым Progress после каждой записи на сервер. */
  onProgress: (progress: Progress) => void;
  /** Ученик закончил разбор и хочет дальше (к следующему шагу). */
  onFinish: () => void;
};

/**
 * ЗАГЛУШКА. Владелец — агент «quiz»: квиз шага (ответы + уверенность) → сдача →
 * экран разбора (verdict, эталон, rubric, вопрос по шагу). Свои кнопки «Проверить»
 * и «Дальше» — внутри компонента. Сигнатуру не менять: её использует плеер.
 */
export function QuizFlow({ step }: QuizFlowProps) {
  return (
    <section className="rounded-xl bg-surface p-10 shadow-studio">
      <h1 className="text-[1.9rem] font-[650]">Квиз · {step.quiz.length} вопроса</h1>
    </section>
  );
}
