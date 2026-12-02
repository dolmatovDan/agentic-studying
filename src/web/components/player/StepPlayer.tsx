import { MotionConfig, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api.ts";
import { useSpeech } from "@/lib/speech.ts";
import { useAgentJob } from "@/lib/use-agent-job.ts";
import { useFetch } from "@/lib/use-fetch.ts";
import { courseHref, stepHref } from "@/lib/use-hash-route.ts";
import type { StepProgressPatch } from "../../../lib/api.ts";
import type { Course, Progress, Step } from "../../../schema/index.ts";
import { ErrorBox } from "../ErrorBox.tsx";
import { QuizFlow } from "../quiz/QuizFlow.tsx";
import { SlideView } from "../slides/SlideView.tsx";
import { Dock, Transcript } from "./Dock.tsx";
import { applyStepPatch, nextPlannedStep, resumeSlide, type StepRef, stepKey } from "./logic.ts";
import { Outline } from "./Outline.tsx";
import { SidePanel, type SideTab } from "./SidePanel.tsx";
import { SlideQuestions } from "./SlideQuestions.tsx";
import { Topbar } from "./Topbar.tsx";

const QUIZ_NARRATION = "Ответь на вопросы и отметь, насколько уверен в каждом ответе.";
const OUTLINE_KEY = "player-outline";
const SIDE_KEY = "player-side";
/** Уже этого правая панель и оглавление вместе не помещаются — оглавление сворачивается. */
const NARROW = "(max-width: 1599px)";

function useMediaQuery(query: string): boolean {
  const [match, setMatch] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMatch(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [query]);
  return match;
}

/** Страница шага: загрузка курса и шага, затем плеер. */
export function StepPlayer({ courseId, subtopic, step }: { courseId: string } & StepRef) {
  const [state] = useFetch(
    () => Promise.all([api.course(courseId), api.step(courseId, subtopic, step)]),
    [courseId, subtopic, step],
  );

  if (state.status === "loading") return <p className="p-10 text-muted">Загрузка шага…</p>;
  if (state.status === "error") {
    return (
      <div className="mx-auto grid max-w-[900px] gap-4 p-10">
        <ErrorBox error={state.error} />
        <a href={courseHref(courseId)} className="text-sm text-accent">
          ← К плану курса
        </a>
      </div>
    );
  }

  const [detail, stepData] = state.data;
  return (
    <Player
      key={`${courseId}/${subtopic}/${step}`}
      courseId={courseId}
      at={{ subtopic, step }}
      course={detail.course}
      generated={detail.generated}
      step={stepData}
      initialProgress={detail.progress}
      inKonspekt={detail.konspekt.includes(`${subtopic}/${step}`)}
    />
  );
}

function useOutlinePref(): [boolean, () => void] {
  const [open, setOpen] = useState(() => localStorage.getItem(OUTLINE_KEY) !== "0");
  const toggle = useCallback(() => {
    setOpen((o) => {
      localStorage.setItem(OUTLINE_KEY, o ? "0" : "1");
      return !o;
    });
  }, []);
  return [open, toggle];
}

/** Фокус в поле ввода — клавиши плеера не перехватываем. */
function isTypingTarget(t: EventTarget | null): boolean {
  return (
    t instanceof Element &&
    t.closest("input, textarea, select, [contenteditable]:not([contenteditable=false])") !== null
  );
}

function Player({
  courseId,
  at,
  course,
  generated,
  step,
  initialProgress,
  inKonspekt,
}: {
  courseId: string;
  at: StepRef;
  course: Course;
  generated: string[];
  step: Step;
  initialProgress: Progress;
  inKonspekt: boolean;
}) {
  const key = stepKey(at);
  const total = step.slides.length;
  const subtopic = course.subtopics.find((s) => s.id === at.subtopic);
  const gen = new Set(generated);

  const [progress, setProgress] = useState(initialProgress);
  const [slide, setSlide] = useState(() => resumeSlide(initialProgress, key, total));
  const [view, setView] = useState<"slides" | "quiz">("slides");
  const [outlinePref, toggleOutlinePref] = useOutlinePref();
  const stageRef = useRef<HTMLElement>(null);

  // Запись прогресса: сначала локально, потом на сервер. Ответ сервера принимаем,
  // только если это ответ на последнюю запись. Ошибки не ломают плеер.
  const writeSeq = useRef(0);
  const save = useCallback(
    (patch: StepProgressPatch) => {
      setProgress((p) => applyStepPatch(p, key, patch, new Date().toISOString()));
      const seq = ++writeSeq.current;
      api.updateStepProgress(courseId, at.subtopic, at.step, patch).then(
        (p) => seq === writeSeq.current && setProgress(p),
        (e: unknown) => console.warn("Не удалось сохранить прогресс шага", key, e),
      );
    },
    [courseId, at.subtopic, at.step, key],
  );

  /** Прогресс от квиза новее любой незавершённой записи слайда. */
  const acceptProgress = useCallback((p: Progress) => {
    writeSeq.current++;
    setProgress(p);
  }, []);

  // Ответ агента на вопрос по слайду. Хук здесь, а не в панели вопросов: панель могут
  // закрыть или переключить на «Текст», пока агент думает, — ответ всё равно подтянется.
  const askJob = useAgentJob({
    course: courseId,
    kinds: ["ask"],
    onDone: () => {
      api.course(courseId).then(
        (c) => acceptProgress(c.progress),
        () => {},
      );
    },
  });

  // Открытие шага: отмечаем, где ученик.
  // biome-ignore lint/correctness/useExhaustiveDependencies: только при открытии шага
  useEffect(() => save({ slide }), []);

  const narration = view === "slides" ? (step.slides[slide]?.narration ?? "") : QUIZ_NARRATION;
  const speech = useSpeech(narration);

  // biome-ignore lint/correctness/useExhaustiveDependencies: прокрутка наверх при смене экрана
  useEffect(() => {
    stageRef.current?.scrollTo({ top: 0 });
  }, [slide, view]);

  const goTo = useCallback(
    (n: number) => {
      setSlide(n);
      save({ slide: n });
    },
    [save],
  );
  const next = useCallback(() => {
    if (view !== "slides") return;
    if (slide < total - 1) goTo(slide + 1);
    else setView("quiz");
  }, [view, slide, total, goTo]);
  const prev = useCallback(() => {
    if (view === "quiz") setView("slides");
    else if (slide > 0) goTo(slide - 1);
  }, [view, slide, goTo]);

  const onFinish = useCallback(() => {
    // Несгенерированный следующий шаг — в план курса: там подсказка, как его сгенерировать.
    const nxt = nextPlannedStep(course, generated, at);
    window.location.hash = nxt?.generated ? stepHref(courseId, nxt.ref.subtopic, nxt.ref.step) : courseHref(courseId);
  }, [course, generated, at, courseId]);

  // Правая панель: «Вопросы» (Q) и «Текст» (T). Повторное нажатие закрывает.
  const [side, setSide] = useState<SideTab | null>(() => {
    const v = localStorage.getItem(SIDE_KEY);
    return v === "questions" || v === "transcript" ? v : null;
  });
  useEffect(() => localStorage.setItem(SIDE_KEY, side ?? ""), [side]);
  const toggleSide = useCallback((t: SideTab) => setSide((cur) => (cur === t ? null : t)), []);
  const askRef = useRef<HTMLTextAreaElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: фокус в поле при открытии вкладки и смене слайда
  useEffect(() => {
    if (side === "questions" && view === "slides") askRef.current?.focus({ preventScroll: true });
  }, [side, view, slide]);

  // На ноутбуке оглавление уступает место правой панели.
  const narrow = useMediaQuery(NARROW);
  const sideShown = side !== null && view === "slides";
  const outlineOpen = outlinePref && !(sideShown && narrow);
  const toggleOutline = useCallback(() => {
    if (sideShown && narrow) {
      // Пользователь явно хочет оглавление — уступает панель.
      setSide(null);
      if (!outlinePref) toggleOutlinePref();
    } else toggleOutlinePref();
  }, [sideShown, narrow, outlinePref, toggleOutlinePref]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;
      if (e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft") prev();
      else if (e.key === " ") speech.toggle();
      else if (e.code === "KeyO") toggleOutline();
      else if (e.code === "KeyT") toggleSide("transcript");
      else if (e.code === "KeyQ" && view === "slides") toggleSide("questions");
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, prev, speech.toggle, toggleOutline, toggleSide, view]);

  if (!subtopic) return <ErrorBox error={new Error(`В курсе нет подтемы ${at.subtopic}`)} />;
  const current = step.slides[slide];

  return (
    <MotionConfig reducedMotion="user">
      <div
        className="grid h-full grid-rows-[auto_minmax(0,1fr)_auto]"
        style={{ gridTemplateColumns: `${outlineOpen ? "280px" : "0"} minmax(0,1fr) ${sideShown ? "380px" : "0"}` }}
      >
        <Topbar
          course={course}
          subtopic={subtopic}
          stepId={at.step}
          stepTitle={step.title}
          generated={gen}
          progress={progress}
          outlineOpen={outlineOpen}
          onToggleOutline={toggleOutline}
        />
        <Outline
          open={outlineOpen}
          course={course}
          subtopic={subtopic}
          stepId={at.step}
          estMinutes={step.estMinutes}
          generated={gen}
          progress={progress}
          slide={slide}
          slideCount={total}
          inQuiz={view === "quiz"}
        />
        <main ref={stageRef} className="flex justify-center overflow-y-auto px-8 pt-9 pb-6">
          <motion.div
            key={view === "slides" ? `slide-${slide}` : "quiz"}
            className="w-full max-w-[900px]"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}
          >
            {view === "slides" && current ? (
              <SlideView
                slide={current}
                pretestChoice={progress.steps[key]?.pretest[current.id]}
                onPretestChoice={(i) => save({ pretest: { [current.id]: i } })}
              />
            ) : (
              <QuizFlow
                courseId={courseId}
                step={step}
                progress={progress}
                onProgress={acceptProgress}
                onFinish={onFinish}
                inKonspekt={inKonspekt}
              />
            )}
          </motion.div>
        </main>
        {sideShown ? (
          <SidePanel
            tab={side}
            onTab={setSide}
            onClose={() => setSide(null)}
            questionCount={progress.questions.filter((q) => q.step === key && q.slide === slide).length}
          >
            {side === "questions" ? (
              <SlideQuestions
                courseId={courseId}
                step={step}
                slide={slide}
                progress={progress}
                onProgress={acceptProgress}
                agent={askJob}
                onClose={() => setSide(null)}
                inputRef={askRef}
              />
            ) : (
              <div className="h-full overflow-y-auto px-5 py-4">
                <Transcript speech={speech} text={narration} />
              </div>
            )}
          </SidePanel>
        ) : (
          <div />
        )}
        <Dock
          speech={speech}
          text={narration}
          view={view}
          slide={slide}
          slideCount={total}
          onPrev={prev}
          onNext={next}
          onBackToSlides={() => setView("slides")}
          transcript={sideShown && side === "transcript"}
          onToggleTranscript={() => toggleSide("transcript")}
          askOpen={sideShown && side === "questions"}
          onAsk={() => toggleSide("questions")}
        />
      </div>
    </MotionConfig>
  );
}
