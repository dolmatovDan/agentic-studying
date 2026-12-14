import type { ReactNode } from "react";
import { api } from "@/lib/api.ts";
import { useFetch } from "@/lib/use-fetch.ts";
import { stepHref } from "@/lib/use-hash-route.ts";
import { cn } from "@/lib/utils.ts";
import type {
  ActivityDay,
  AgentJobKind,
  AnswerTally,
  CalibrationBucket,
  StatsResponse,
  WeakSpot,
} from "../../lib/api.ts";
import { useTitle } from "../lib/use-title.ts";
import { Markdown } from "./content/Markdown.tsx";
import { ErrorBox } from "./ErrorBox.tsx";

const KIND_LABEL: Record<AgentJobKind, string> = {
  "next-step": "следующий шаг",
  "new-course": "новый курс",
  "add-goal": "новая цель",
  "insert-step": "дополнительный шаг",
  review: "разбор ответов",
  ask: "вопрос по слайду",
  notes: "конспект шага",
  "lecture-cards": "вопросы по лекции",
  check: "проверка ответа",
  grade: "проверка квиза",
  mistake: "разбор ошибки",
  "ask-card": "вопрос по карточке",
  explain: "объясни сам",
  card: "карточка из вопроса",
};

const graded = (t: AnswerTally) => t.correct + t.partial + t.wrong;
const percent = (t: AnswerTally) => (graded(t) ? `${Math.round((t.correct / graded(t)) * 100)}%` : "—");
const usd = (x: number | null) => (x === null ? "—" : `$${x.toFixed(2)}`);

function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}
const daysWord = (n: number) => `${n} ${plural(n, "день", "дня", "дней")}`;

const sectionTitle = "mb-3 text-xs font-semibold tracking-wider text-accent uppercase";

export function StatsPage() {
  const [state] = useFetch(api.stats, []);
  useTitle("Статистика");
  if (state.status === "loading") return <p className="text-muted">Загрузка…</p>;
  if (state.status === "error") return <ErrorBox error={state.error} />;
  const s = state.data;

  return (
    <div className="max-w-[900px] pb-10">
      <h1 className="text-[1.9rem] leading-tight font-[650]">Статистика</h1>
      <p className="mt-1 text-sm text-muted">По всем курсам. Обновляется при открытии страницы.</p>

      <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="Серия" value={daysWord(s.activity.streak)} hint="подряд с занятиями" />
        <Tile label="Всего" value={daysWord(s.activity.activeDays)} hint="с занятиями" />
        <Tile
          label="Точность"
          value={percent(s.accuracy.total)}
          hint={`верно из ${graded(s.accuracy.total)} проверенных`}
        />
        <Tile label="Агент за месяц" value={usd(s.agent.monthUsd)} hint={`всего ${usd(s.agent.totalUsd)}`} />
      </div>

      <Activity days={s.activity.days} />
      <Accuracy accuracy={s.accuracy} />
      <Calibration calibration={s.calibration} />
      <Weak weak={s.weak} />
      <Agent agent={s.agent} />

      {s.skipped.length > 0 && (
        <p className="mt-6 text-sm text-muted">Пропущены курсы с ошибками в файлах: {s.skipped.join(", ")}.</p>
      )}
    </div>
  );
}

function Tile({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-xl bg-surface px-4 py-3 shadow-studio">
      <div className="text-xs text-muted">{label}</div>
      <div className="mt-0.5 text-[1.4rem] leading-tight font-[650]">{value}</div>
      <div className="mt-0.5 text-xs text-muted">{hint}</div>
    </div>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-6 rounded-xl bg-surface p-5 shadow-studio">
      <h3 className={sectionTitle}>{title}</h3>
      {children}
    </section>
  );
}

/* ---------------- Активность ---------------- */

function cellClass(d: ActivityDay) {
  if (d.answers >= 8) return "bg-accent";
  if (d.answers >= 4) return "bg-accent/70";
  if (d.answers >= 1) return "bg-accent/45";
  if (d.active) return "bg-accent/20";
  return "bg-surface-2";
}

const WEEKDAYS = ["пн", "", "ср", "", "пт", "", ""];
const MONTHS = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];

const monthStart = (week: ActivityDay[]) => week.find((d) => d.date.endsWith("-01"))?.date;

function Activity({ days }: { days: ActivityDay[] }) {
  const weeks: ActivityDay[][] = [];
  for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7));
  const answers = days.reduce((n, d) => n + d.answers, 0);

  return (
    <Card title="Активность">
      <div className="flex gap-4 overflow-x-auto">
        <div className="flex gap-1">
          <div className="mt-5 grid grid-rows-7 gap-1 pr-1 text-[11px] leading-[14px] text-muted">
            {WEEKDAYS.map((w, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: подписи дней недели фиксированы
              <span key={i} className="h-[14px]">
                {w}
              </span>
            ))}
          </div>
          {weeks.map((week, wi) => {
            const first = week[0]?.date ?? "";
            // Подпись месяца — над неделей, где он начинается (и над первой, если рядом нет начала месяца).
            const label = monthStart(week) ?? (wi === 0 && !monthStart(weeks[1] ?? []) ? first : undefined);
            return (
              // content-start: неполная неделя не растягивается по высоте; подпись месяца не расширяет столбец.
              <div key={first} className="grid w-[14px] content-start gap-1">
                <span className="h-4 w-[14px] overflow-visible text-[11px] leading-4 whitespace-nowrap text-muted">
                  {label ? MONTHS[Number(label.slice(5, 7)) - 1] : ""}
                </span>
                {week.map((d) => (
                  <span
                    key={d.date}
                    title={`${d.date}: ${d.answers ? `${d.answers} ответов` : d.active ? "занимался" : "нет занятий"}`}
                    className={cn("size-[14px] rounded-[3px]", cellClass(d))}
                  />
                ))}
              </div>
            );
          })}
        </div>
        <div className="flex flex-col justify-end gap-2 text-xs text-muted">
          <div>
            {answers} {plural(answers, "ответ", "ответа", "ответов")} за {weeks.length} недель
          </div>
          <div className="flex items-center gap-1">
            меньше
            {["bg-surface-2", "bg-accent/20", "bg-accent/45", "bg-accent/70", "bg-accent"].map((c) => (
              <span key={c} className={cn("size-[11px] rounded-[2px]", c)} />
            ))}
            больше
          </div>
        </div>
      </div>
    </Card>
  );
}

/* ---------------- Точность ---------------- */

function TallyBar({ t, className }: { t: AnswerTally; className?: string }) {
  const n = graded(t);
  return (
    <div className={cn("flex h-1.5 overflow-hidden rounded-full bg-surface-2", className)}>
      {n > 0 && (
        <>
          <span className="bg-ok" style={{ width: `${(t.correct / n) * 100}%` }} />
          <span className="bg-warn" style={{ width: `${(t.partial / n) * 100}%` }} />
          <span className="bg-bad" style={{ width: `${(t.wrong / n) * 100}%` }} />
        </>
      )}
    </div>
  );
}

function TallyText({ t }: { t: AnswerTally }) {
  return (
    <span className="text-[13px] whitespace-nowrap text-muted tabular-nums">
      <span className="text-ok">{t.correct} верно</span> · <span className="text-warn">{t.partial} частично</span> ·{" "}
      <span className="text-bad">{t.wrong} неверно</span>
      {t.pending > 0 && <> · {t.pending} ждут проверки</>}
    </span>
  );
}

function Accuracy({ accuracy }: { accuracy: StatsResponse["accuracy"] }) {
  const courses = accuracy.courses.filter((c) => graded(c.total) + c.total.pending > 0);
  return (
    <Card title="Точность">
      {courses.length === 0 ? (
        <p className="text-sm text-muted">Пока нет ответов на квизы.</p>
      ) : (
        <div className="grid gap-5">
          {courses.map((c) => (
            <div key={c.id}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                <span className="font-medium">
                  {c.title} <span className="ml-1 text-muted tabular-nums">{percent(c.total)}</span>
                </span>
                <TallyText t={c.total} />
              </div>
              <TallyBar t={c.total} className="mt-1.5" />
              <ul className="mt-2 grid gap-1">
                {c.subtopics.map((sub) => (
                  <li
                    key={sub.id}
                    className="grid grid-cols-[minmax(0,1fr)_120px_auto] items-center gap-3 text-sm max-md:grid-cols-[minmax(0,1fr)_auto]"
                  >
                    <span className="truncate">
                      {sub.title} <span className="text-muted tabular-nums">{percent(sub.tally)}</span>
                    </span>
                    <TallyBar t={sub.tally} className="max-md:hidden" />
                    <TallyText t={sub.tally} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

/* ---------------- Калибровка ---------------- */

const CONFIDENCE_LABEL: Record<CalibrationBucket["confidence"], string> = {
  sure: "Уверен",
  unsure: "Не уверен",
  guess: "Угадал",
};

/** Меньше ответов — вывод не делаем. */
const CALIBRATION_MIN = 5;

/** Вывод по одной уверенности: «когда уверен — прав в 70%: переоцениваешь себя». */
function calibrationVerdict(b: CalibrationBucket): string {
  if (b.share === null || b.answers < CALIBRATION_MIN) return "мало ответов для вывода";
  const p = `${Math.round(b.share * 100)}%`;
  if (b.confidence === "sure") {
    if (b.share >= 0.85) return `когда уверен — прав в ${p}: уверенности можно верить`;
    if (b.share >= 0.65) return `когда уверен — прав в ${p}: немного переоцениваешь себя`;
    return `когда уверен — прав лишь в ${p}: переоцениваешь себя, «знаю» стоит перепроверять`;
  }
  if (b.confidence === "unsure") {
    if (b.share >= 0.75) return `когда не уверен — всё равно прав в ${p}: недооцениваешь себя`;
    if (b.share >= 0.4) return `когда не уверен — прав в ${p}: сомнения по делу`;
    return `когда не уверен — прав в ${p}: сомнения оправданы, это материал для повторения`;
  }
  if (b.share >= 0.5) return `наугад — прав в ${p}: похоже, знаешь больше, чем думаешь`;
  return `наугад — прав в ${p}: догадки честно отмечены`;
}

/** Общий вывод: отличается ли «уверен» от «не уверен» по правильности. */
function calibrationSummary(buckets: CalibrationBucket[]): string | undefined {
  const sure = buckets.find((b) => b.confidence === "sure");
  const unsure = buckets.find((b) => b.confidence === "unsure");
  if (!sure || !unsure || sure.share === null || unsure.share === null) return undefined;
  if (sure.answers < CALIBRATION_MIN || unsure.answers < CALIBRATION_MIN) return undefined;
  if (sure.share <= unsure.share + 0.05) {
    return "Пока уверенность почти не говорит о правильности: прежде чем нажать «уверен», вспомни, откуда ты это знаешь.";
  }
  return "Уверенность работает как сигнал: «уверен» верно заметно чаще, чем «не уверен».";
}

function Calibration({ calibration }: { calibration: StatsResponse["calibration"] }) {
  const { buckets, excluded } = calibration;
  const summary = calibrationSummary(buckets);
  return (
    <Card title="Калибровка уверенности">
      {buckets.every((b) => b.answers === 0) ? (
        <p className="text-sm text-muted">Пока нет проверенных ответов с отметкой уверенности.</p>
      ) : (
        <>
          <p className="mb-3 text-sm text-muted">
            Совпадает ли уверенность с правильностью — по квизам и повторению. Частично верный ответ — половина.
          </p>
          <ul className="grid gap-3">
            {buckets.map((b) => (
              <li key={b.confidence} className="text-sm">
                <div className="grid grid-cols-[96px_minmax(0,1fr)_auto] items-center gap-3">
                  <span className="font-medium">{CONFIDENCE_LABEL[b.confidence]}</span>
                  <TallyBar t={{ ...b, pending: 0 }} />
                  <span className="text-muted tabular-nums">
                    <b className="text-text">{b.share === null ? "—" : `${Math.round(b.share * 100)}%`}</b> из{" "}
                    {b.answers}
                  </span>
                </div>
                {b.answers > 0 && (
                  <div className="mt-0.5 pl-[108px] text-muted max-md:pl-0">{calibrationVerdict(b)}</div>
                )}
              </li>
            ))}
          </ul>
          {summary && <p className="mt-4 text-sm">{summary}</p>}
        </>
      )}
      {excluded > 0 && (
        <p className="mt-3 text-xs text-muted">
          Не учтено {excluded} {plural(excluded, "старый ответ", "старых ответа", "старых ответов")} повторения — тогда
          уверенность не спрашивали.
        </p>
      )}
    </Card>
  );
}

/* ---------------- Слабые места ---------------- */

function WeakList({ items, empty, badge }: { items: WeakSpot[]; empty: string; badge: (w: WeakSpot) => string }) {
  if (items.length === 0) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <ul className="grid gap-1">
      {items.map((w) => (
        <li key={`${w.course}/${w.question}`}>
          <a
            href={stepHref(w.course, w.subtopic, w.step)}
            className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 rounded-lg p-2 text-sm leading-snug hover:bg-surface-2"
          >
            <div className="min-w-0">
              <div className="text-[13px] text-muted">
                {w.courseTitle} · {w.stepLabel}
              </div>
              <Markdown className="mt-0.5 line-clamp-2 [&_p]:m-0">{w.text}</Markdown>
            </div>
            <span className="self-start rounded-full bg-surface-2 px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap">
              {badge(w)}
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}

function Weak({ weak }: { weak: StatsResponse["weak"] }) {
  return (
    <Card title="Слабые места">
      <h4 className="mb-1 text-sm font-[650]">
        Уверенно неверно <span className="font-normal text-muted">— самые опасные: думаешь, что знаешь</span>
      </h4>
      <WeakList
        items={weak.sureWrong}
        empty="Нет — когда ты уверен, ты прав."
        badge={(w) => (w.at ? new Date(w.at).toLocaleDateString("ru-RU", { day: "numeric", month: "short" }) : "")}
      />
      <h4 className="mt-5 mb-1 text-sm font-[650]">
        Пора повторить <span className="font-normal text-muted">— очередь повторения, срок подошёл</span>
      </h4>
      <WeakList
        items={weak.due}
        empty="Очередь повторения пуста или срок ещё не подошёл."
        badge={(w) => (w.overdueDays ? `просрочено на ${daysWord(w.overdueDays)}` : "сегодня")}
      />
    </Card>
  );
}

/* ---------------- Агент ---------------- */

function Agent({ agent }: { agent: StatsResponse["agent"] }) {
  return (
    <Card title="Агент">
      {agent.jobs === 0 ? (
        <p className="text-sm text-muted">Задач агента ещё не было (расход пишется с момента появления статистики).</p>
      ) : (
        <>
          <p className="text-sm">
            По данным о стоимости за месяц <b className="tabular-nums">{usd(agent.monthUsd)}</b>, всего{" "}
            <b className="tabular-nums">{usd(agent.totalUsd)}</b>. В журнале {agent.jobs}{" "}
            {plural(agent.jobs, "задача", "задачи", "задач")}.
          </p>
          <ul className="mt-3 grid gap-1 text-sm">
            {agent.byKind.map((k) => (
              <li key={k.kind} className="flex justify-between gap-4 border-b border-line py-1 last:border-0">
                <span>{KIND_LABEL[k.kind]}</span>
                <span className="text-muted tabular-nums">
                  {k.count} × {k.costUsd !== null && `· ${usd(k.costUsd)}`}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}
