import { useRef, useState } from "react";
import { api } from "@/lib/api.ts";
import { notifyCoursesChanged } from "@/lib/courses-events.ts";
import { useAgentJob, useAgentStatus } from "@/lib/use-agent-job.ts";
import { useFetch } from "@/lib/use-fetch.ts";
import { homeHref, stepHref } from "@/lib/use-hash-route.ts";
import { cn } from "@/lib/utils.ts";
import type { Course, Progress } from "../../schema/index.ts";
import { useTitle } from "../lib/use-title.ts";
import { AgentJobPanel } from "./AgentJobPanel.tsx";
import { ErrorBox } from "./ErrorBox.tsx";
import { emptyMaterials, MaterialsInput, toMaterials } from "./MaterialsInput.tsx";
import { AddStepAfter } from "./quiz/AddStepAfter.tsx";

type StepStatus = "done" | "in_progress" | "not_started" | "not_generated";

const STATUS_LABEL: Record<StepStatus, string> = {
  done: "пройден",
  in_progress: "в процессе",
  not_started: "не начат",
  not_generated: "не сгенерирован",
};

function stepStatus(key: string, generated: Set<string>, progress: Progress): StepStatus {
  const p = progress.steps[key];
  if (p) return p.status;
  return generated.has(key) ? "not_started" : "not_generated";
}

export function CoursePlan({ courseId }: { courseId: string }) {
  const [state, reload] = useFetch(() => api.course(courseId), [courseId]);
  useTitle(state.status === "ok" ? state.data.course.title : courseId);

  if (state.status === "loading") return <p className="text-muted">Загрузка…</p>;
  if (state.status === "error") return <ErrorBox error={state.error} />;

  const { course, progress, generated } = state.data;
  const gen = new Set(generated);
  const planned = course.subtopics.reduce((n, s) => n + s.steps.length, 0);
  // Первый по плану несгенерированный шаг — подсказка, как продолжить курс.
  const nextToGenerate = course.subtopics
    .flatMap((sub) => sub.steps.map((step) => ({ sub, step })))
    .find(({ sub, step }) => !gen.has(`${sub.id}/${step.id}`));

  return (
    <div className="max-w-[900px]">
      <CourseTitle
        courseId={courseId}
        title={course.title}
        onRenamed={() => {
          reload();
          notifyCoursesChanged();
        }}
      />
      <p className="mt-2 text-muted">{course.description}</p>
      <p className="mt-1 text-sm text-muted">
        Шагов сгенерировано {generated.length} из {planned}
      </p>

      {course.goals.length > 0 && (
        <section className="mt-6">
          <h3 className="mb-2 text-xs font-semibold tracking-wider text-accent uppercase">Цели</h3>
          <ul className="grid gap-1.5 text-[15px]">
            {course.goals.map((g) => (
              <li key={g} className="flex gap-2">
                <span className="text-accent">→</span>
                {g}
              </li>
            ))}
          </ul>
        </section>
      )}

      <CourseAgent
        course={course}
        progress={progress}
        nextTitle={nextToGenerate?.step.title}
        onChanged={() => {
          reload();
          notifyCoursesChanged();
        }}
      />

      {course.subtopics.map((sub) => (
        <section key={sub.id} className="mt-8 rounded-xl bg-surface p-5 shadow-studio">
          <h3 className="mb-1 text-[15px] font-[650]">{sub.title}</h3>
          <p className="mb-4 text-[13px] text-muted">{sub.summary}</p>
          <ol className="grid gap-1">
            {sub.steps.map((step, i) => {
              const status = stepStatus(`${sub.id}/${step.id}`, gen, progress);
              const rowClass = cn(
                "grid grid-cols-[26px_1fr_auto] items-start gap-2 rounded-lg p-2 text-sm leading-snug",
                status === "in_progress" && "bg-accent-soft",
                status === "not_generated" && "text-muted",
              );
              const row = (
                <>
                  <span
                    className={cn(
                      "grid size-[22px] place-items-center rounded-full bg-surface-2 text-xs font-semibold text-muted",
                      status === "done" && "bg-ok-soft text-ok",
                      status === "in_progress" && "bg-accent text-white",
                    )}
                  >
                    {status === "done" ? "✓" : i + 1}
                  </span>
                  <div>
                    <div className="font-medium">{step.title}</div>
                    <div className="mt-0.5 text-[13px] text-muted">{step.summary}</div>
                  </div>
                  <StatusPill status={status} />
                </>
              );
              return (
                <li key={step.id}>
                  {status === "not_generated" ? (
                    <div className={rowClass}>{row}</div>
                  ) : (
                    <a
                      href={stepHref(courseId, sub.id, step.id)}
                      className={cn(rowClass, status !== "in_progress" && "hover:bg-surface-2")}
                    >
                      {row}
                    </a>
                  )}
                  {status === "done" && (
                    <AddStepRow courseId={courseId} subtopic={sub.id} step={step.id} onAdded={reload} />
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      ))}

      <DeleteCourse courseId={courseId} title={course.title} />
    </div>
  );
}

/** Под пройденным шагом: «+ Шаг после этого» раскрывает форму дополнительного шага. */
function AddStepRow({
  courseId,
  subtopic,
  step,
  onAdded,
}: {
  courseId: string;
  subtopic: string;
  step: string;
  onAdded: () => void;
}) {
  const [open, setOpen] = useState(false);
  const status = useAgentStatus();
  if (!status?.configured) return null;
  return (
    <div className="pb-2 pl-[42px]">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="text-[13px] text-accent hover:underline"
      >
        {open ? "− Скрыть" : "+ Шаг после этого"}
      </button>
      {open && (
        <div className="mt-2">
          <AddStepAfter courseId={courseId} after={{ subtopic, step }} onAdded={onAdded} />
        </div>
      )}
    </div>
  );
}

/** Удаление с подтверждением прямо на странице: курс переезжает в learning/.trash/. */
function DeleteCourse({ courseId, title }: { courseId: string; title: string }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const remove = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await api.deleteCourse(courseId);
      notifyCoursesChanged();
      window.location.hash = homeHref();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <section className="mt-12 border-t border-line pt-5 pb-8 text-sm">
      {confirming ? (
        <div className="grid gap-3 rounded-xl border border-bad/50 bg-bad-soft px-5 py-4">
          <p>
            Удалить курс «{title}»? Шаги, ответы и вопросы переедут в{" "}
            <code className="font-mono text-[13px]">learning/.trash/</code> — оттуда курс можно вернуть, перенеся папку
            обратно.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={remove}
              disabled={busy}
              className="rounded-lg bg-bad px-4 py-1.5 font-semibold text-white hover:opacity-90 disabled:opacity-50"
            >
              {busy ? "Удаляю…" : "Удалить"}
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              disabled={busy}
              className="rounded-lg px-4 py-1.5 text-muted hover:text-text"
            >
              Отмена
            </button>
            {error && <span className="text-bad">{error}</span>}
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setConfirming(true)} className="text-muted hover:text-bad">
          Удалить курс…
        </button>
      )}
    </section>
  );
}

function StatusPill({ status }: { status: StepStatus }) {
  return (
    <span
      className={cn(
        "rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap",
        status === "done" && "bg-ok-soft text-ok",
        status === "in_progress" && "bg-accent text-white",
        status === "not_started" && "bg-surface-2 text-text",
        status === "not_generated" && "bg-surface-2 text-muted",
      )}
    >
      {STATUS_LABEL[status]}
    </span>
  );
}

/** Кнопки агента на странице курса: следующий шаг, разбор ответов, новая цель. */
function CourseAgent({
  course,
  progress,
  nextTitle,
  onChanged,
}: {
  course: Course;
  progress: Progress;
  nextTitle: string | undefined;
  onChanged: () => void;
}) {
  const status = useAgentStatus();
  const agent = useAgentJob({
    course: course.id,
    kinds: ["next-step", "add-goal", "insert-step", "review"],
    onDone: onChanged,
  });
  const [goal, setGoal] = useState("");
  const [materials, setMaterials] = useState(emptyMaterials);
  const pending = progress.attempts.filter((a) => a.result === "pending").length;
  const unanswered = progress.questions.filter((q) => !q.answer).length;
  const reviewLabel = [
    pending > 0 && `Проверить ответы (${pending})`,
    unanswered > 0 && `${pending > 0 ? "ответить" : "Ответить"} на вопросы (${unanswered})`,
  ]
    .filter(Boolean)
    .join(" и ");

  if (agent.job) {
    return (
      <div className="mt-6">
        <AgentJobPanel job={agent.job} onCancel={agent.cancel} onDismiss={agent.dismiss} />
      </div>
    );
  }

  if (!status?.configured) {
    return nextTitle ? (
      <div className="mt-6 rounded-xl border border-accent/40 bg-accent-soft px-5 py-4 text-sm leading-relaxed">
        Следующий шаг <b>«{nextTitle}»</b> ещё не сгенерирован. Попроси агента выполнить:{" "}
        <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[13px]">
          skills/lesson/SKILL.md для {course.id}
        </code>
        {status?.reason && <div className="mt-1 text-muted">Кнопкой из плеера — когда {status.reason}.</div>}
      </div>
    ) : null;
  }

  const btn = "rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50";
  const btn2 =
    "rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium hover:bg-surface-2 disabled:opacity-50";

  return (
    <div className="mt-6 grid gap-3 rounded-xl border border-accent/40 bg-accent-soft px-5 py-4 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        {nextTitle ? (
          <>
            <span className="flex-1">
              Следующий шаг <b>«{nextTitle}»</b> ещё не сгенерирован.
            </span>
            <button type="button" className={btn} onClick={() => agent.start({ kind: "next-step", course: course.id })}>
              Сгенерировать шаг
            </button>
          </>
        ) : (
          <span className="flex-1">Все шаги плана сгенерированы.</span>
        )}
        {reviewLabel && (
          <button type="button" className={btn2} onClick={() => agent.start({ kind: "review", course: course.id })}>
            {reviewLabel}
          </button>
        )}
      </div>
      <form
        className="grid gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!goal.trim()) return;
          agent.start({ kind: "add-goal", course: course.id, goal: goal.trim(), materials: toMaterials(materials) });
          setGoal("");
          setMaterials(emptyMaterials);
        }}
      >
        <div className="flex gap-2">
          <input
            className="flex-1 rounded-lg border border-line bg-surface px-3 py-2 focus:border-accent focus:outline-none"
            placeholder="Хочу ещё разобраться в…"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
          />
          <button type="submit" className={btn2} disabled={goal.trim().length < 2}>
            Добавить цель
          </button>
        </div>
        <MaterialsInput value={materials} onChange={setMaterials} compact />
      </form>
      {agent.error && <p className="text-bad">{agent.error}</p>}
      <p className="text-xs text-muted">
        Агент: {status.model} · {status.auth}.
      </p>
    </div>
  );
}

/** Название курса; «✎» — переименовать на месте (Enter — сохранить, Esc — отмена). */
function CourseTitle({ courseId, title, onRenamed }: { courseId: string; title: string; onRenamed: () => void }) {
  const [draft, setDraft] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const done = useRef(false); // Enter/Esc уже обработаны — blur при исчезновении поля не сохраняет

  const save = async () => {
    if (done.current) return;
    done.current = true;
    const t = draft?.trim();
    if (!t || t === title) return setDraft(undefined);
    setSaving(true);
    setError(undefined);
    try {
      await api.renameCourse(courseId, t);
      setDraft(undefined);
      onRenamed();
    } catch (e) {
      setError((e as Error).message);
      done.current = false;
    } finally {
      setSaving(false);
    }
  };

  if (draft === undefined) {
    return (
      <h1 className="group flex items-baseline gap-3 text-[1.9rem] leading-tight font-[650]">
        {title}
        <button
          type="button"
          title="Переименовать курс"
          aria-label="Переименовать курс"
          onClick={() => {
            done.current = false;
            setDraft(title);
          }}
          className="text-base font-normal text-muted opacity-0 transition-opacity group-hover:opacity-100 hover:text-accent focus-visible:opacity-100"
        >
          ✎
        </button>
      </h1>
    );
  }
  return (
    <div>
      <input
        // biome-ignore lint/a11y/noAutofocus: поле появляется по клику «переименовать»
        autoFocus
        aria-label="Название курса"
        value={draft}
        disabled={saving}
        maxLength={120}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") save();
          if (e.key === "Escape") {
            done.current = true;
            setDraft(undefined);
          }
        }}
        onBlur={save}
        className="w-full rounded-lg border-[1.5px] border-accent bg-surface px-2 py-0.5 text-[1.9rem] leading-tight font-[650] text-text focus:outline-none"
      />
      <p className="mt-1 text-xs text-muted">Enter — сохранить, Esc — отмена</p>
      {error && <p className="mt-1 text-sm text-bad">{error}</p>}
    </div>
  );
}
