import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Attempt, Progress, Question, Step } from "../../../schema/index.ts";
import { api } from "../../lib/api.ts";
import { useAgentJob, useAgentStatus } from "../../lib/use-agent-job.ts";
import { cn } from "../../lib/utils.ts";
import { AgentJobPanel } from "../AgentJobPanel.tsx";
import { AddCard, CardMark } from "../CardMark.tsx";
import { Markdown } from "../content/Markdown.tsx";
import { AddStepAfter } from "./AddStepAfter.tsx";
import { hasAttempts, lastAttempts, plural, type ReviewedQuestion, summarize } from "./quiz-data.ts";

export type QuizFlowProps = {
  courseId: string;
  step: Step;
  progress: Progress;
  /** Вызывается с новым Progress после каждой записи на сервер. */
  onProgress: (progress: Progress) => void;
  /** Ученик закончил разбор и хочет дальше (к следующему шагу). */
  onFinish: () => void;
  /** Есть ли уже раздел этого шага в konspekt.md курса. */
  inKonspekt: boolean;
};

type Confidence = Attempt["confidence"];
type Draft = { answer?: number | string; confidence?: Confidence };

const CONFIDENCE: [Confidence, string][] = [
  ["sure", "Уверен"],
  ["unsure", "Не уверен"],
  ["guess", "Угадал"],
];
const KEYS = "ABCDEF";

/**
 * Квиз шага (ответы + уверенность) → сдача → разбор (verdict, эталон, rubric, вопрос по шагу).
 * Если шаг уже сдавали, сразу показывается разбор последней попытки.
 */
export function QuizFlow(props: QuizFlowProps) {
  // Новый шаг — новое состояние квиза.
  return <QuizFlowInner key={`${props.courseId}/${props.step.subtopic}/${props.step.id}`} {...props} />;
}

function QuizFlowInner({ courseId, step, progress, onProgress, onFinish, inKonspekt }: QuizFlowProps) {
  const [current, setCurrent] = useState(progress);
  useEffect(() => setCurrent(progress), [progress]);
  const [mode, setMode] = useState<"quiz" | "review">(() => (hasAttempts(progress, step) ? "review" : "quiz"));
  const top = useRef<HTMLElement>(null);

  const apply = (p: Progress) => {
    setCurrent(p);
    onProgress(p);
  };
  const switchTo = (m: "quiz" | "review") => {
    setMode(m);
    top.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  };

  return (
    <section
      ref={top}
      className="relative min-h-[460px] animate-in rounded-xl bg-surface px-12 py-10 shadow-studio duration-300 fade-in slide-in-from-bottom-2"
    >
      {mode === "quiz" ? (
        <QuizScreen
          courseId={courseId}
          step={step}
          canCancel={hasAttempts(current, step)}
          onCancel={() => switchTo("review")}
          onSubmitted={(p) => {
            apply(p);
            switchTo("review");
          }}
        />
      ) : (
        <ReviewScreen
          courseId={courseId}
          step={step}
          progress={current}
          onProgress={apply}
          onRetake={() => switchTo("quiz")}
          onFinish={onFinish}
          inKonspekt={inKonspekt}
        />
      )}
    </section>
  );
}

/* ================================================================
   Квиз
   ================================================================ */

function QuizScreen({
  courseId,
  step,
  canCancel,
  onCancel,
  onSubmitted,
}: {
  courseId: string;
  step: Step;
  canCancel: boolean;
  onCancel: () => void;
  onSubmitted: (p: Progress) => void;
}) {
  // Черновик ответов живёт в localStorage: переход к слайдам или перезагрузка его не теряют.
  const draftKey = `quiz-draft:${courseId}:${step.subtopic}/${step.id}`;
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(draftKey) ?? "{}") as Record<string, Draft>;
      // Шаг могли перегенерировать: берём только ответы на вопросы, которые есть сейчас.
      const ids = new Set(step.quiz.map((q) => q.id));
      return Object.fromEntries(Object.entries(saved).filter(([id]) => ids.has(id)));
    } catch {
      return {};
    }
  });
  useEffect(() => {
    if (Object.keys(drafts).length) localStorage.setItem(draftKey, JSON.stringify(drafts));
  }, [draftKey, drafts]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();

  const set = (id: string, patch: Draft) => setDrafts((d) => ({ ...d, [id]: { ...d[id], ...patch } }));
  const answered = (q: Question) => {
    const a = drafts[q.id]?.answer;
    return q.type === "mcq" ? typeof a === "number" : typeof a === "string" && a.trim() !== "";
  };
  const ready = step.quiz.every((q) => answered(q) && drafts[q.id]?.confidence);

  const submit = async () => {
    setSending(true);
    setError(undefined);
    try {
      const answers = step.quiz.map((q) => {
        const d = drafts[q.id] ?? {};
        return { question: q.id, answer: d.answer ?? "", confidence: d.confidence ?? "guess" };
      });
      const p = await api.submitQuiz(courseId, step.subtopic, step.id, { answers });
      localStorage.removeItem(draftKey);
      onSubmitted(p);
    } catch (e) {
      setError((e as Error).message);
      setSending(false);
    }
  };

  return (
    <>
      <div className="mb-1.5 flex items-baseline justify-between">
        <Kicker>Квиз</Kicker>
        <span className="rounded-full bg-accent-soft px-[9px] py-0.5 text-xs font-semibold text-accent">
          {plural(step.quiz.length, ["вопрос", "вопроса", "вопросов"])}
        </span>
      </div>
      <Title>Проверим понимание</Title>

      {step.quiz.map((q, qi) => {
        const d = drafts[q.id] ?? {};
        return (
          <QuestionBlock key={q.id}>
            <div className="mb-2 flex flex-wrap gap-2">
              <Tag>{q.type === "mcq" ? "Выбор" : "Своими словами"}</Tag>
              {q.origin && <Tag className="bg-warn-soft text-warn">{`↺ ${q.origin.label}`}</Tag>}
            </div>
            <Prompt n={qi + 1}>{q.prompt}</Prompt>
            {q.type === "mcq" ? (
              <div className="grid gap-2.5">
                {q.options.map((o, i) => (
                  <Option
                    key={o}
                    letter={KEYS[i] ?? String(i + 1)}
                    state={d.answer === i ? "sel" : undefined}
                    onClick={() => set(q.id, { answer: i })}
                  >
                    <Markdown className="min-w-0 flex-1 [&_p]:m-0">{o}</Markdown>
                  </Option>
                ))}
              </div>
            ) : (
              <textarea
                className={textareaClass}
                placeholder="Объясни своими словами…"
                aria-label={`Ответ на вопрос ${qi + 1}`}
                value={typeof d.answer === "string" ? d.answer : ""}
                onChange={(e) => set(q.id, { answer: e.target.value })}
              />
            )}
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-muted">
              Уверенность:
              {CONFIDENCE.map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={d.confidence === k}
                  onClick={() => set(q.id, { confidence: k })}
                  className={cn(
                    "cursor-pointer rounded-full border border-line bg-surface px-3 py-1 text-[13px] text-text transition-colors hover:border-muted",
                    d.confidence === k && "border-text bg-text text-surface hover:border-text",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </QuestionBlock>
        );
      })}

      {error && <ErrorNote>{error}</ErrorNote>}
      <Actions>
        <span className="mr-auto text-sm text-muted">
          {ready ? "Готово — можно проверять." : "Ответь на все вопросы и отметь, насколько уверен в каждом ответе."}
        </span>
        {canCancel && (
          <SecondaryButton onClick={onCancel} disabled={sending}>
            К разбору
          </SecondaryButton>
        )}
        <PrimaryButton onClick={submit} disabled={!ready || sending}>
          {sending ? "Проверяем…" : "Проверить"}
        </PrimaryButton>
      </Actions>
    </>
  );
}

/* ================================================================
   Разбор
   ================================================================ */

function ReviewScreen({
  courseId,
  step,
  progress,
  onProgress,
  onRetake,
  onFinish,
  inKonspekt,
}: {
  courseId: string;
  step: Step;
  progress: Progress;
  onProgress: (p: Progress) => void;
  onRetake: () => void;
  onFinish: () => void;
  inKonspekt: boolean;
}) {
  const items = lastAttempts(progress, step);
  const s = summarize(items);
  const status = useAgentStatus();
  // Проверка закончилась и прогресс обновлён — можно разбирать ошибки «уверен, но ошибся» в open.
  const [gradeSettled, setGradeSettled] = useState(false);
  const grade = useAgentJob({
    course: courseId,
    kinds: ["grade"],
    onDone: async () => {
      onProgress((await api.course(courseId)).progress);
      setGradeSettled(true);
    },
  });
  const started = useRef(false);
  // Непроверенные открытые ответы (сразу после отправки или оставшиеся с прошлого раза)
  // проверяются автоматически — один раз за открытие разбора.
  // biome-ignore lint/correctness/useExhaustiveDependencies: один запуск на открытие разбора
  useEffect(() => {
    if (started.current || !status?.configured || s.pending === 0 || grade.job) return;
    started.current = true;
    grade.start({ kind: "grade", course: courseId, step: `${step.subtopic}/${step.id}` });
  }, [status?.configured, s.pending]);
  const grading = grade.running;
  const mistake = useAgentJob({
    course: courseId,
    kinds: ["mistake"],
    onDone: async () => onProgress((await api.course(courseId)).progress),
  });
  const mistakeStarted = useRef(false);
  const unexplained = items.filter(
    (i) => i.attempt?.confidence === "sure" && i.attempt.result === "wrong" && !i.attempt.mistake,
  ).length;
  // Open становится wrong только после проверки: ждём grade, чтобы разобрать всё одним запросом.
  const gradeDone = s.pending === 0 || gradeSettled || (!!grade.error && !grade.job);
  // biome-ignore lint/correctness/useExhaustiveDependencies: один запуск на открытие разбора
  useEffect(() => {
    if (mistakeStarted.current || !status?.configured || !unexplained || grading || !gradeDone || mistake.job) return;
    mistakeStarted.current = true;
    mistake.start({ kind: "mistake", course: courseId, step: `${step.subtopic}/${step.id}` });
  }, [status?.configured, unexplained, grading, gradeDone]);
  const explaining = mistake.running;
  // Вопрос, заданный здесь: его ответ показываем раскрытым, остальные свёрнуты.
  const [justAsked, setJustAsked] = useState<string>();
  const [asking, setAsking] = useState(false);

  return (
    <>
      <Kicker>Разбор</Kicker>
      <Title>Как прошло</Title>
      <div className="mt-1.5 mb-5 grid grid-cols-3 gap-3">
        <Stat value={`${s.mcqOk} / ${s.mcqTotal}`} label="тестовых вопросов верно" />
        <Stat
          value={String(s.pending)}
          label={grading ? "открытых — агент проверяет…" : "открытых ждут проверки — сверь с эталоном"}
        />
        <Stat value={String(s.sureWrong)} label="«уверен, но ошибся» → в повторение первым делом" />
      </div>

      {grade.job && grade.job.status !== "done" && (
        <div className="mb-5">
          <AgentJobPanel job={grade.job} onCancel={grade.cancel} onDismiss={grade.dismiss} />
        </div>
      )}
      {mistake.job && mistake.job.status !== "done" && (
        <div className="mb-5">
          <AgentJobPanel job={mistake.job} onCancel={mistake.cancel} onDismiss={mistake.dismiss} />
        </div>
      )}
      {!grading && <ReviewAgent courseId={courseId} step={step} progress={progress} onProgress={onProgress} />}
      <KonspektAgent courseId={courseId} step={step} initial={inKonspekt} />

      {items.map((item, qi) => (
        <QuestionBlock key={item.question.id}>
          {item.question.origin && (
            <div className="mb-2 flex gap-2">
              <Tag className="bg-warn-soft text-warn">{`↺ ${item.question.origin.label}`}</Tag>
            </div>
          )}
          <Prompt n={qi + 1}>{item.question.prompt}</Prompt>
          {item.question.type === "mcq" ? (
            <McqReview item={item} question={item.question} explaining={explaining} />
          ) : (
            <OpenReview
              courseId={courseId}
              item={item}
              question={item.question}
              onProgress={onProgress}
              grading={grading}
              explaining={explaining}
            />
          )}
        </QuestionBlock>
      ))}

      <ExplainYourself courseId={courseId} step={step} progress={progress} onProgress={onProgress} />
      <div className="mt-[26px] border-t border-line pt-5">
        <h3 className="mb-1 text-[1.05em] font-semibold">Добавить шаг после этого</h3>
        <p className="mb-2.5 text-[15px] text-muted">
          Повторить то, что не улеглось, или изучить что-то дополнительно. Шаг встанет в план сразу за текущим.
        </p>
        <AddStepAfter courseId={courseId} after={{ subtopic: step.subtopic, step: step.id }} />
      </div>

      <LearnerQuestions
        courseId={courseId}
        progress={progress}
        step={step}
        onProgress={onProgress}
        asking={asking}
        justAsked={justAsked}
      />
      <AskQuestion
        courseId={courseId}
        step={step}
        onProgress={onProgress}
        onAsked={setJustAsked}
        onRunning={setAsking}
      />

      <Actions>
        <SecondaryButton onClick={onRetake}>Пройти квиз заново</SecondaryButton>
        <PrimaryButton onClick={onFinish}>Дальше →</PrimaryButton>
      </Actions>
    </>
  );
}

function McqReview({
  item,
  question,
  explaining,
}: {
  item: ReviewedQuestion;
  question: Extract<Question, { type: "mcq" }>;
  explaining: boolean;
}) {
  const a = item.attempt;
  if (!a) return <Verdict kind="pend">Нет ответа в последней попытке</Verdict>;
  const ok = a.result === "correct";
  return (
    <>
      <Verdict kind={ok ? "ok" : "bad"}>
        {ok ? "✓ Верно" : "✗ Неверно"}
        {!ok && a.confidence === "sure" && <span className="font-normal text-muted">· ты был уверен</span>}
        {ok && a.confidence === "guess" && <span className="font-normal text-muted">· угадал — стоит повторить</span>}
      </Verdict>
      <MistakeNote attempt={a} explaining={explaining} />
      <div className="grid gap-2.5">
        {question.options.map((o, i) => (
          <Option
            key={o}
            letter={KEYS[i] ?? String(i + 1)}
            state={i === question.answer ? "right" : i === a.answer ? "wrong" : undefined}
          >
            <Markdown className="min-w-0 flex-1 [&_p]:m-0">{o}</Markdown>
          </Option>
        ))}
      </div>
      <Ref kind="explain">
        <Markdown>{question.explain}</Markdown>
      </Ref>
    </>
  );
}

const VERDICT = {
  correct: ["ok", "✓ Верно · проверил агент"],
  partial: ["pend", "◐ Частично · проверил агент"],
  wrong: ["bad", "✗ Неверно · проверил агент"],
} as const;

function OpenReview({
  courseId,
  item,
  question,
  onProgress,
  grading,
  explaining,
}: {
  courseId: string;
  item: ReviewedQuestion;
  question: Extract<Question, { type: "open" }>;
  onProgress: (p: Progress) => void;
  grading: boolean;
  explaining: boolean;
}) {
  const a = item.attempt;
  // Свои отметки ученика; пока их нет — отметки агента из проверки (rubricMet).
  const agentMet = a?.review?.rubricMet ?? [];
  // Пустые свои отметки не перекрывают агента (раньше [] писалось и без касания галочек).
  const mine = a?.selfRubric?.length ? a.selfRubric : undefined;
  const saved = mine ?? agentMet;
  const [own, setOwn] = useState<number[]>();
  const ticks = own ?? saved;
  const setTicks = setOwn;
  const [error, setError] = useState<string>();
  const seq = useRef(0);

  const toggle = async (i: number) => {
    if (!a) return;
    const next = ticks.includes(i) ? ticks.filter((t) => t !== i) : [...ticks, i].sort((x, y) => x - y);
    setTicks(next);
    setError(undefined);
    const my = ++seq.current;
    try {
      const p = await api.setSelfRubric(courseId, item.index, { selfRubric: next });
      if (my === seq.current) onProgress(p);
    } catch (e) {
      if (my === seq.current) {
        setTicks(undefined);
        setError((e as Error).message);
      }
    }
  };

  const review = a?.review;
  return (
    <>
      {review ? (
        <Verdict kind={VERDICT[review.verdict][0]}>{VERDICT[review.verdict][1]}</Verdict>
      ) : (
        <Verdict kind="pend">{grading ? "● Агент проверяет ответ…" : "● Ждёт проверки — пока сверь сам"}</Verdict>
      )}
      <div className="py-2 text-[15px] text-muted">
        <b className="text-text">Твой ответ:</b>{" "}
        {typeof a?.answer === "string" && a.answer ? (
          <span className="whitespace-pre-wrap">{a.answer}</span>
        ) : (
          <i>пусто</i>
        )}
      </div>
      {review && (
        <Ref kind="explain">
          <Markdown>{review.feedback}</Markdown>
        </Ref>
      )}
      {a && <MistakeNote attempt={a} explaining={explaining} />}
      <Ref kind="ok">
        <b>Эталон:</b>
        <Markdown>{question.reference}</Markdown>
      </Ref>
      <div className="mt-3 text-xs text-muted">
        {review && !mine && own === undefined
          ? "Что должно быть в ответе — галочки поставил агент при проверке, поправь, если не согласен:"
          : "Что должно быть в ответе — отметь, что у тебя было (для себя, на оценку не влияет):"}
      </div>
      <ul className="mt-1.5 grid list-none gap-1.5 pl-0 text-[14.5px]">
        {question.rubric.map((r, i) => (
          <li key={r}>
            <label className="flex cursor-pointer items-start gap-2">
              <input
                type="checkbox"
                className="mt-[5px] accent-ok"
                checked={ticks.includes(i)}
                disabled={!a}
                onChange={() => toggle(i)}
              />
              <span className="min-w-0">
                <Markdown className="inline [&_p]:inline [&_p]:m-0">{r}</Markdown>
                {review && agentMet.includes(i) && (
                  <span className="ml-2 whitespace-nowrap text-xs text-ok" title="Агент засчитал этот пункт">
                    ✓ агент
                  </span>
                )}
              </span>
            </label>
          </li>
        ))}
      </ul>
      {error && <ErrorNote>{error}</ErrorNote>}
    </>
  );
}

/** «Где ошибка в рассуждении»: персональный разбор ответа «уверен, но ошибся» (задача `mistake`). */
function MistakeNote({ attempt, explaining }: { attempt: Attempt; explaining: boolean }) {
  if (attempt.mistake) {
    return (
      <div className="mt-2 rounded-r-lg border-l-[3px] border-bad bg-bad-soft px-3.5 py-2.5 text-[15px] [&_p]:m-0">
        <b>Где ошибка в рассуждении:</b>
        <Markdown>{attempt.mistake.text}</Markdown>
      </div>
    );
  }
  if (!explaining || attempt.confidence !== "sure" || attempt.result !== "wrong") return null;
  return <div className="mt-1 mb-2 text-sm text-bad">● Агент разбирает ошибку…</div>;
}

/** «Проверить сейчас»: разбор оставшихся ответов и вопросов агентом (скил /review) с экрана разбора. */
function ReviewAgent({
  courseId,
  step,
  progress,
  onProgress,
}: {
  courseId: string;
  step: Step;
  progress: Progress;
  onProgress: (p: Progress) => void;
}) {
  const status = useAgentStatus();
  const agent = useAgentJob({
    course: courseId,
    kinds: ["review"],
    onDone: async () => onProgress((await api.course(courseId)).progress),
  });
  const key = `${step.subtopic}/${step.id}`;
  const pending = lastAttempts(progress, step).filter((i) => i.attempt?.result === "pending").length;
  const unanswered = progress.questions.filter((q) => q.step === key && !q.answer).length;

  if (agent.job) {
    return (
      <div className="mb-5">
        <AgentJobPanel job={agent.job} onCancel={agent.cancel} onDismiss={agent.dismiss} />
      </div>
    );
  }
  if (!status?.configured || pending + unanswered === 0) return null;
  return (
    <div className="mb-5 flex items-center gap-3 rounded-lg border border-warn/40 bg-warn-soft px-4 py-3 text-[15px]">
      <span className="flex-1">
        {[
          pending > 0 && `Открытых ответов без проверки: ${pending}.`,
          unanswered > 0 && `Твоих вопросов без ответа: ${unanswered}.`,
        ]
          .filter(Boolean)
          .join(" ")}
      </span>
      <SecondaryButton onClick={() => agent.start({ kind: "review", course: courseId })}>
        {pending > 0 ? "Проверить сейчас" : "Ответить сейчас"}
      </SecondaryButton>
      {agent.error && <ErrorNote>{agent.error}</ErrorNote>}
    </div>
  );
}

/** Необязательный конспект шага: раздел в `learning/<курс>/konspekt.md`. */
function KonspektAgent({ courseId, step, initial }: { courseId: string; step: Step; initial: boolean }) {
  const status = useAgentStatus();
  const [saved, setSaved] = useState(initial);
  const agent = useAgentJob({
    course: courseId,
    kinds: ["notes"],
    onDone: (j) => j.status === "done" && setSaved(true),
  });
  const key = `${step.subtopic}/${step.id}`;
  if (!status?.configured) return null;
  if (agent.job && (agent.job.status !== "done" || agent.error)) {
    return (
      <div className="mb-5">
        <AgentJobPanel job={agent.job} onCancel={agent.cancel} onDismiss={agent.dismiss} />
      </div>
    );
  }
  return (
    <div className="mb-5 flex items-center gap-3 rounded-lg border border-line px-4 py-3 text-[15px]">
      <span className="flex-1 text-muted">
        {saved ? (
          <>
            Шаг есть в конспекте курса: <code className="font-mono text-[13px]">learning/{courseId}/konspekt.md</code>
          </>
        ) : (
          "Добавить этот шаг в конспект курса в Obsidian?"
        )}
      </span>
      <SecondaryButton onClick={() => agent.start({ kind: "notes", course: courseId, step: key })}>
        {saved ? "Переписать раздел" : "В конспект"}
      </SecondaryButton>
      {agent.error && <ErrorNote>{agent.error}</ErrorNote>}
    </div>
  );
}

/**
 * «Объясни сам» (метод Фейнмана): ученик объясняет главную идею шага своими словами, агент
 * отвечает, что верно и где пробелы, и делает карточки повторения на пробелы.
 */
function ExplainYourself({
  courseId,
  step,
  progress,
  onProgress,
}: {
  courseId: string;
  step: Step;
  progress: Progress;
  onProgress: (p: Progress) => void;
}) {
  const key = `${step.subtopic}/${step.id}`;
  const status = useAgentStatus();
  const saved = progress.explanations[key];
  const refresh = async () => onProgress((await api.course(courseId)).progress);
  const agent = useAgentJob({ course: courseId, kinds: ["explain"], onDone: refresh });
  const [editing, setEditing] = useState(false);
  // Без отзыва (агент не ответил) — подставляем прошлый текст, с отзывом — объяснять заново с чистого листа.
  const [text, setText] = useState(saved && !saved.feedback ? saved.text : "");
  const [prompts, setPrompts] = useState<Record<string, string>>({});
  // Новое объяснение или отзыв пришли — форма закрывается (при ошибке запуска текст остаётся).
  // biome-ignore lint/correctness/useExhaustiveDependencies: только при смене сохранённого объяснения
  useEffect(() => {
    if (!saved) return;
    setEditing(false);
    setText(saved.feedback ? "" : saved.text);
  }, [saved?.at, saved?.feedback?.at]);

  const cardIds = saved?.cards ?? [];
  const cardsKey = cardIds.join(",");
  // biome-ignore lint/correctness/useExhaustiveDependencies: перечитываем при смене набора карточек
  useEffect(() => {
    if (!cardIds.length) return;
    api.cards(courseId).then(
      (c) => setPrompts(Object.fromEntries(c.cards.map((x) => [x.id, x.question.prompt]))),
      () => {},
    );
  }, [courseId, cardsKey]);

  if (!status?.configured && !saved) return null;
  const running = agent.running;
  const showForm = status?.configured && (!saved || editing || !saved.feedback) && !running;

  const send = async () => {
    const t = text.trim();
    if (t.length < 2) return;
    await agent.start({ kind: "explain", course: courseId, step: key, text: t });
    await refresh(); // объяснение сервер сохранил до ответа агента
  };

  return (
    <div className="mt-[26px] border-t border-line pt-5">
      <h3 className="mb-1 text-[1.05em] font-semibold">Объясни главную идею шага своими словами</h3>
      <p className="mb-2.5 text-[15px] text-muted">
        Как будто рассказываешь другу без слайдов. Агент скажет, что верно и где пробелы, а пробелы вернутся в
        повторении.
      </p>

      {saved && !(editing && !running) && (
        <>
          <div className="rounded-lg bg-surface-2 px-3.5 py-2.5 text-[15px] whitespace-pre-wrap">{saved.text}</div>
          {saved.feedback ? (
            <>
              <Ref kind="ok">
                <b>Верно:</b>
                <Markdown>{saved.feedback.correct}</Markdown>
              </Ref>
              <Ref kind="explain">
                <b>Пробелы:</b>
                <Markdown>{saved.feedback.gaps}</Markdown>
              </Ref>
              {cardIds.map((id) => (
                <div key={id} className="mt-2 text-[14px]">
                  {prompts[id] && <Markdown className="text-muted [&_p]:m-0">{prompts[id]}</Markdown>}
                  <CardMark courseId={courseId} card={id} onProgress={onProgress} />
                </div>
              ))}
            </>
          ) : (
            !running && (
              <div className="mt-1.5 text-sm text-warn">● Отзыва нет — агент не ответил. Отправь ещё раз.</div>
            )
          )}
        </>
      )}

      {agent.job && agent.job.status !== "done" && (
        <div className="mt-3">
          <AgentJobPanel job={agent.job} onCancel={agent.cancel} onDismiss={agent.dismiss} />
        </div>
      )}

      {showForm ? (
        <>
          <textarea
            className={cn(textareaClass, "mt-3")}
            placeholder="Главная идея шага в том, что…"
            aria-label="Объяснение шага своими словами"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <div className="mt-2 flex items-center justify-end gap-3">
            {editing && <SecondaryButton onClick={() => setEditing(false)}>Отмена</SecondaryButton>}
            <SecondaryButton onClick={send} disabled={text.trim().length < 2}>
              Проверить объяснение
            </SecondaryButton>
          </div>
        </>
      ) : (
        saved?.feedback &&
        !running &&
        status?.configured && (
          <div className="mt-3 flex justify-end">
            <SecondaryButton onClick={() => setEditing(true)}>Объяснить заново</SecondaryButton>
          </div>
        )
      )}
      {agent.error && <ErrorNote>{agent.error}</ErrorNote>}
    </div>
  );
}

function LearnerQuestions({
  courseId,
  progress,
  step,
  onProgress,
  asking,
  justAsked,
}: {
  courseId: string;
  progress: Progress;
  step: Step;
  onProgress: (p: Progress) => void;
  asking: boolean;
  justAsked?: string;
}) {
  const key = `${step.subtopic}/${step.id}`;
  const qs = progress.questions.filter((q) => q.step === key);
  if (qs.length === 0) return null;
  return (
    <div className="mt-[26px] border-t border-line pt-5">
      <h3 className="mb-3 text-[1.05em] font-semibold">Твои вопросы по шагу</h3>
      <div className="grid gap-4">
        {qs.map((q) => (
          <div key={q.at + q.text}>
            <div className="text-[15px] font-medium">
              {q.slide !== undefined && (
                <span className="mr-2 rounded bg-surface-2 px-1.5 py-0.5 text-xs font-normal text-muted">
                  слайд {q.slide + 1}
                </span>
              )}
              {q.text}
            </div>
            {q.answer ? (
              <details className="group mt-1.5" open={q.text === justAsked || undefined}>
                <summary className="cursor-pointer list-none text-sm text-accent select-none hover:underline [&::-webkit-details-marker]:hidden">
                  <span className="group-open:hidden">▸ Показать ответ</span>
                  <span className="hidden group-open:inline">▾ Скрыть ответ</span>
                </summary>
                <div className="mt-2 rounded-r-lg border-l-[3px] border-accent bg-accent-soft px-3.5 py-2.5 text-[15px]">
                  <Markdown>{q.answer}</Markdown>
                </div>
                {!q.card && (
                  <AddCard courseId={courseId} question={progress.questions.indexOf(q)} onProgress={onProgress} />
                )}
              </details>
            ) : (
              <div className="mt-1 text-sm text-warn">
                {asking ? "● Агент отвечает…" : "● Ответа пока нет — нажми кнопку вверху разбора"}
              </div>
            )}
            {q.answer && q.card && <CardMark courseId={courseId} card={q.card} onProgress={onProgress} />}
          </div>
        ))}
      </div>
    </div>
  );
}

function AskQuestion({
  courseId,
  step,
  onProgress,
  onAsked,
  onRunning,
}: {
  courseId: string;
  step: Step;
  onProgress: (p: Progress) => void;
  onAsked: (text: string) => void;
  onRunning: (running: boolean) => void;
}) {
  const [text, setText] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "saved">("idle");
  const [error, setError] = useState<string>();
  const status = useAgentStatus();
  const refresh = async () => onProgress((await api.course(courseId)).progress);
  const agent = useAgentJob({ course: courseId, kinds: ["ask"], onDone: refresh });
  const live = !!status?.configured;
  // biome-ignore lint/correctness/useExhaustiveDependencies: сообщаем родителю только смену состояния
  useEffect(() => onRunning(agent.running), [agent.running]);
  useEffect(() => setError(agent.error), [agent.error]);

  const send = async () => {
    const t = text.trim();
    const key = `${step.subtopic}/${step.id}`;
    setState("sending");
    setError(undefined);
    try {
      if (live) {
        // Агент отвечает сразу; вопрос сервер записывает в урок до ответа.
        await agent.start({ kind: "ask", course: courseId, step: key, text: t });
        await refresh();
      } else {
        onProgress(await api.askQuestion(courseId, { step: key, text: t }));
      }
      onAsked(t);
      setText("");
      setState("saved");
    } catch (e) {
      setError((e as Error).message);
      setState("idle");
    }
  };

  return (
    <div className="mt-[26px] border-t border-line pt-5">
      <h3 className="mb-1 text-[1.05em] font-semibold">Остались вопросы по шагу?</h3>
      <p className="mb-2.5 text-[15px] text-muted">
        {live
          ? "Агент ответит сразу, вопрос и ответ сохранятся в урок."
          : "Агент не подключён: вопрос сохранится в урок, ответ появится после разбора с навыком review."}
      </p>
      <textarea
        className={cn(textareaClass, "min-h-[70px]")}
        placeholder="Например: чем Token-2022 отличается от Token?"
        aria-label="Вопрос по шагу"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          if (state === "saved") setState("idle");
        }}
      />
      <div className="mt-2 flex items-center justify-end gap-3">
        {state === "saved" && !live && <span className="text-sm text-ok">✓ Сохранено</span>}
        <SecondaryButton onClick={send} disabled={!text.trim() || state === "sending" || agent.running}>
          {state === "sending" || agent.running ? "Отвечаю…" : live ? "Спросить" : "Сохранить вопрос"}
        </SecondaryButton>
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
    </div>
  );
}

/* ================================================================
   Мелкие элементы (стили из design/prototype.html)
   ================================================================ */

const textareaClass =
  "block min-h-24 w-full resize-y rounded-lg border-[1.5px] border-line bg-surface px-3.5 py-3 text-[15px] text-text placeholder:text-muted/70 focus:border-accent focus:outline-none";

function Kicker({ children }: { children: ReactNode }) {
  return <div className="mb-2.5 text-xs font-semibold tracking-[.08em] text-accent uppercase">{children}</div>;
}

function Title({ children }: { children: ReactNode }) {
  return <h1 className="mb-[22px] text-[1.9rem] leading-[1.15] font-[650] tracking-[-0.01em]">{children}</h1>;
}

function Tag({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "rounded bg-surface-2 px-2 py-0.5 text-[11px] font-bold tracking-[.06em] text-muted uppercase",
        className,
      )}
    >
      {children}
    </span>
  );
}

function QuestionBlock({ children }: { children: ReactNode }) {
  return <div className="border-t border-line pt-[22px] pb-1.5 first-of-type:border-t-0">{children}</div>;
}

function Prompt({ n, children }: { n: number; children: string }) {
  return (
    <div className="mb-3 flex gap-[0.35em] text-[1.08em] leading-[1.45] font-semibold">
      <span>{n}.</span>
      <Markdown className="min-w-0 flex-1 [&_p]:m-0">{children}</Markdown>
    </div>
  );
}

function Option({
  letter,
  state,
  onClick,
  children,
}: {
  letter: string;
  state?: "sel" | "right" | "wrong";
  onClick?: () => void;
  children: ReactNode;
}) {
  const className = cn(
    "flex w-full items-center gap-3 rounded-[10px] border-[1.5px] border-line bg-surface px-4 py-3 text-left transition-colors",
    onClick && "cursor-pointer hover:border-accent",
    state === "sel" && "border-accent bg-accent-soft",
    state === "right" && "border-ok bg-ok-soft",
    state === "wrong" && "border-bad bg-bad-soft",
  );
  const key = (
    <span
      className={cn(
        "grid size-6 flex-none place-items-center rounded-md bg-surface-2 text-xs font-bold text-muted",
        state === "sel" && "bg-accent text-white",
        state === "right" && "bg-ok text-bg",
        state === "wrong" && "bg-bad text-bg",
      )}
    >
      {letter}
    </span>
  );
  if (!onClick) {
    return (
      <div className={className} data-state={state}>
        {key}
        {children}
      </div>
    );
  }
  return (
    <button type="button" className={className} aria-pressed={state === "sel"} onClick={onClick}>
      {key}
      {children}
    </button>
  );
}

function Verdict({ kind, children }: { kind: "ok" | "bad" | "pend"; children: ReactNode }) {
  return (
    <div
      className={cn(
        "mt-2.5 mb-2 flex items-center gap-2.5 text-[15px] font-semibold",
        kind === "ok" && "text-ok",
        kind === "bad" && "text-bad",
        kind === "pend" && "text-warn",
      )}
    >
      {children}
    </div>
  );
}

function Ref({ kind, children }: { kind: "ok" | "explain"; children: ReactNode }) {
  return (
    <div
      className={cn(
        "mt-2 rounded-r-lg border-l-[3px] px-3.5 py-2.5 text-[15px] [&_p]:m-0",
        kind === "ok" ? "border-ok bg-ok-soft" : "border-accent bg-accent-soft",
      )}
    >
      {children}
    </div>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-xl bg-surface-2 px-4 py-3.5">
      <b className="block text-[1.6em] leading-[1.2] font-semibold">{value}</b>
      <span className="block text-[13px] leading-snug text-muted">{label}</span>
    </div>
  );
}

function Actions({ children }: { children: ReactNode }) {
  return <div className="mt-8 flex flex-wrap items-center justify-end gap-3">{children}</div>;
}

type ButtonProps = { onClick: () => void; disabled?: boolean; children: ReactNode };

function PrimaryButton({ onClick, disabled, children }: ButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="h-10 cursor-pointer rounded-lg bg-accent px-6 text-[15px] font-semibold text-white transition-colors hover:bg-accent/90 disabled:cursor-not-allowed disabled:opacity-45"
    >
      {children}
    </button>
  );
}

function SecondaryButton({ onClick, disabled, children }: ButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="h-10 cursor-pointer rounded-lg border border-line bg-surface px-5 text-[15px] font-medium transition-colors hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-45"
    >
      {children}
    </button>
  );
}

function ErrorNote({ children }: { children: ReactNode }) {
  return <div className="mt-3 rounded-lg bg-bad-soft px-3.5 py-2.5 text-sm text-bad">{children}</div>;
}
