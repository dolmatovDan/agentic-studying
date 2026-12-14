/** Формы ответов HTTP API. Общие для сервера и фронтенда. */
import type { z } from "zod";
import type { Course, Grade, Progress, Question, Step } from "../schema/index.ts";

export type CourseSummary = {
  id: string;
  title: string;
  description: string;
  /** Сколько шагов из плана уже сгенерировано (есть файл `<подтема>/<NN>.json`). */
  generated: number;
  /** Сколько шагов в плане курса. */
  planned: number;
  /** Сколько шагов пройдено (квиз сдан). */
  done: number;
  /** Состояние каждого шага плана по порядку — для шкалы в списке курсов. */
  steps: ("done" | "generated" | "planned")[];
};

export type CourseListResponse = {
  courses: CourseSummary[];
  /** Папки с `course.json`, который не прошёл схему. */
  invalid: { id: string; issues: ApiIssue[] }[];
};

/** DELETE /api/courses/:id — курс перенесён в корзину `LEARNING_DIR/.trash/`. */
export type DeleteCourseResponse = {
  id: string;
  /** Куда перенесён, относительно LEARNING_DIR (например `.trash/solana-2026-12-02T20-15-00`). */
  trash: string;
};

/** PATCH /api/courses/:id `{ title }` — курс с новым названием. */
export type RenameCourseResponse = Course;

export type CourseDetailResponse = {
  course: Course;
  progress: Progress;
  /** Ключи сгенерированных шагов: `<подтема>/<NN>`. */
  generated: string[];
  /** Ключи шагов, у которых есть раздел в `konspekt.md`. */
  konspekt: string[];
};

export type StepResponse = Step;

export type ApiIssue = Pick<z.core.$ZodIssue, "path" | "message"> & { file?: string };

export type ApiError = {
  error: string;
  issues?: ApiIssue[];
};

/* ================================================================
   Запись прогресса. Все ручки возвращают обновлённый Progress целиком.
   Реализация: сервер (агент «quiz»). Ключи шагов и вопросов — см. src/schema/progress.ts.
   ================================================================ */

/**
 * `PATCH /api/courses/:id/progress/steps/:subtopic/:step`
 * Отметить, где ученик в шаге. Если записи о шаге нет — создаётся со status "in_progress"
 * и startedAt = сейчас. `pretest` сливается с уже сохранёнными ответами.
 */
export type StepProgressPatch = {
  slide?: number;
  pretest?: Record<string, number>;
};

/**
 * `POST /api/courses/:id/progress/steps/:subtopic/:step/quiz`
 * Сдать квиз шага. Сервер сам вычисляет result (mcq — сразу, open — "pending"),
 * дописывает попытки, ставит шагу status "done" + completedAt и обновляет reviewQueue.
 */
export type QuizSubmission = {
  answers: {
    /** id вопроса в шаге (q1, q2, …). */
    question: string;
    answer: number | string;
    confidence: "sure" | "unsure" | "guess";
  }[];
};

/**
 * `PATCH /api/courses/:id/progress/attempts/:index`
 * Ученик сам отметил пункты rubric у открытого ответа на экране разбора.
 */
export type SelfRubricPatch = { selfRubric: number[] };

/**
 * `POST /api/courses/:id/progress/questions`
 * Вопрос ученика по шагу; ответ позже допишет /review.
 */
export type LearnerQuestionInput = { step: string; slide?: number; text: string; quote?: string; images?: string[] };

/** Где стоит цитата: контекст вокруг, строки блока кода, ответ, из которого она. */
export type QuoteContext = {
  /** Текст перед цитатой в том же абзаце (до ~160 символов). */
  before?: string;
  /** Текст после цитаты. */
  after?: string;
  /** Строки блока кода, с 1. */
  lines?: [number, number];
  /** Номер блока кода и сколько их (на слайде или в ответе). */
  block?: number;
  blocks?: number;
  /** Индекс вопроса в progress.questions, из ответа на который цитата. */
  question?: number;
};

/** Ответ `POST /api/courses/:id/attachments`: имя сохранённой картинки. */
export type UploadAttachmentResponse = { name: string };

/* ================================================================
   Агент (Claude Agent SDK): генерация уроков и разбор ответов из плеера.
   ================================================================ */

export type AgentJobKind =
  | "next-step"
  | "new-course"
  | "add-goal"
  | "insert-step"
  | "review"
  | "ask"
  | "notes"
  | "lecture-cards"
  | "check"
  | "grade"
  | "mistake"
  | "ask-card"
  | "explain"
  | "card";

/** `POST /api/agent/jobs` */
export type AgentJobRequest =
  | { kind: "next-step"; course: string }
  | { kind: "new-course"; topic: string; goals?: string[]; materials?: Materials }
  | { kind: "add-goal"; course: string; goal: string; materials?: Materials }
  /** Новый шаг сразу после `after` (`<подтема>/<NN>`): повторить или изучить дополнительно. */
  | { kind: "insert-step"; course: string; after: string; topic: string; materials?: Materials }
  | { kind: "review"; course: string }
  /** Вопрос по слайду: сервер записывает вопрос в прогресс, агент отвечает, ответ пишется туда же. */
  | {
      kind: "ask";
      course: string;
      step: string;
      slide?: number;
      text: string;
      quote?: string;
      /** Откуда цитата: со слайда или из прошлого ответа агента. */
      quoteFrom?: "slide" | "answer";
      quoteContext?: QuoteContext;
      images?: string[];
    }
  /** Раздел конспекта по шагу: агент пишет текст, сервер вставляет его в `<курс>/konspekt.md`. */
  | { kind: "notes"; course: string; step: string }
  /** Вопросы по конспекту лекции `<курс-лекций>/<NN-slug>` → `_lectures/…json`. */
  | { kind: "lecture-cards"; lecture: string }
  /** Проверка открытого ответа в сессии повторения; результат — `ВЕРДИКТ: …` + разбор. */
  | { kind: "check"; card: string; answer: string }
  /** Автопроверка открытых ответов квиза шага сразу после отправки. */
  | { kind: "grade"; course: string; step: string }
  /** Разбор ответов «уверен, но ошибся» шага: агент пишет, где ошибка в рассуждении, сервер — в попытки. */
  | { kind: "mistake"; course: string; step: string }
  /**
   * Вопрос по карточке повторения после ответа; ответ агента — в `result`, нигде не сохраняется.
   * `answer` — индекс варианта (mcq) или текст (open), `result` — оценка open, если уже есть,
   * `history` — прошлые вопросы и ответы по этой карточке.
   */
  | {
      kind: "ask-card";
      card: string;
      text: string;
      answer: number | string;
      result?: Grade;
      history?: { q: string; a: string }[];
    }
  /** «Объясни сам»: агент разбирает объяснение шага своими словами, сервер пишет отзыв и карточки. */
  | { kind: "explain"; course: string; step: string; text: string }
  /** Карточка повторения из вопроса ученика (индекс в progress.questions) — по его просьбе. */
  | { kind: "card"; course: string; question: number };

/** Материалы к теме: ссылки и загруженные файлы (`ref` из `POST /api/materials`). */
export type Materials = { urls?: string[]; files?: string[] };

/** `POST /api/materials` (multipart, поле `files`). PDF ждут перевода в markdown скилом /pdf2md. */
export type UploadedMaterial = { name: string; kind: "pdf" | "file"; ref: string; size: number };
export type UploadMaterialsResponse = { files: UploadedMaterial[] };

/* ================================================================
   Повторение: общая колода курсов и лекций
   ================================================================ */

export type ReviewCardSource =
  | { kind: "course"; course: string; courseTitle: string; stepTitle: string; href: string }
  | {
      kind: "lecture";
      course: string;
      key: string;
      lectureTitle: string;
      /** Абсолютный путь конспекта — для ссылки obsidian://open?path=… */
      path: string;
      section?: string;
    };

export type ReviewCard = {
  /**
   * `c:<курс>:<подтема>/<NN>/<id>` или `l:<курс-лекций>/<NN-slug>/<id>`.
   * Своя карточка курса (cards.json) — тот же вид, id `x-<hex>`.
   */
  id: string;
  source: ReviewCardSource;
  question: Question;
  /** sure_wrong | wrong | partial | scheduled | question | explanation | new */
  reason: string;
  due: string;
  isNew: boolean;
};

/** `GET /api/review` */
export type ReviewSessionResponse = {
  cards: ReviewCard[];
  /** Сколько всего ждёт сегодня (сессия ограничена). */
  total: number;
  courses: number;
  lectures: number;
};

/** `POST /api/review/answer`. Для open нужна `grade`; `confidence` — выбранная до ответа уверенность. */
export type ReviewAnswerRequest = {
  card: string;
  answer: number | string;
  grade?: Grade;
  confidence?: "sure" | "unsure" | "guess";
};
export type ReviewAnswerResponse = { result: Grade; due: string; days: number };

/** `GET /api/lectures` */
export type LecturesResponse = {
  courses: {
    id: string;
    title: string;
    lectures: {
      key: string;
      number: string;
      title: string;
      date?: string;
      status?: string;
      path: string;
      deck?: { questions: number; generatedAt: string; stale: boolean };
    }[];
  }[];
};

export type AgentEvent = {
  at: string;
  /** text — что агент пишет; tool — какой инструмент вызвал; info — служебное; error — ошибка. */
  type: "text" | "tool" | "info" | "error";
  text: string;
};

export type AgentJobStatus = "running" | "done" | "error" | "cancelled";

export type AgentJob = {
  id: string;
  kind: AgentJobKind;
  /** Курс, с которым работает задача. Для new-course — появляется после создания. */
  course?: string;
  title: string;
  status: AgentJobStatus;
  startedAt: string;
  finishedAt?: string;
  /** Оценка стоимости по данным SDK, в долларах. */
  costUsd?: number;
  /** Итоговый отчёт агента (markdown). */
  result?: string;
  error?: string;
  /** Для ask: какой вопрос (индекс в progress.questions). */
  question?: number;
  events: AgentEvent[];
};

/** `GET /api/agent/status` */
export type AgentStatusResponse = {
  provider?: string;
  configured: boolean;
  model: string;
  /** Откуда учётные данные: вход в CLI или API-ключ. */
  auth?: string;
  /** Почему агент недоступен (нет ключа и т.п.). */
  reason?: string;
};

/**
 * `GET /api/agent/jobs/:id/events` — Server-Sent Events:
 *   event: job    data: AgentJob (снимок целиком — первым сообщением и при смене статуса)
 *   event: event  data: AgentEvent (новая строка лога)
 */
export type AgentSseEvent = "job" | "event";

/** Строка `.data/agent-usage.jsonl`: одна завершённая задача агента. */
export type AgentUsageRecord = {
  provider?: string;
  at: string;
  kind: AgentJobKind;
  course?: string;
  status: AgentJobStatus;
  costUsd?: number;
};

/* ================================================================
   Статистика: `GET /api/stats` — только чтение, по всем курсам LEARNING_DIR.
   ================================================================ */

/** Счётчики ответов. pending — открытые ответы, которые ещё ждут проверки /review. */
export type AnswerTally = { correct: number; partial: number; wrong: number; pending: number };

export type ActivityDay = {
  /** Локальная дата YYYY-MM-DD. */
  date: string;
  /** Сколько ответов на вопросы квизов дано в этот день. */
  answers: number;
  /** Были ли любые занятия: ответы, начатые или пройденные шаги. */
  active: boolean;
};

/** Вопрос в «слабых местах». */
export type WeakSpot = {
  course: string;
  courseTitle: string;
  subtopic: string;
  step: string;
  /** «Подтема · Шаг». */
  stepLabel: string;
  /** Ключ вопроса `<подтема>/<шаг>/<id>`. */
  question: string;
  /** Текст вопроса (markdown) или ключ, если шага нет. */
  text: string;
  /** Для уверенно неверных — когда был ответ. */
  at?: string;
  /** Для очереди повторения — срок (YYYY-MM-DD) и на сколько дней просрочен (0 — сегодня). */
  due?: string;
  overdueDays?: number;
};

/** Калибровка: насколько уверенность совпадает с правильностью. */
export type CalibrationBucket = {
  confidence: "sure" | "unsure" | "guess";
  /** Проверенные ответы с этой уверенностью (без ждущих проверки). */
  answers: number;
  correct: number;
  partial: number;
  wrong: number;
  /** Доля верных, частично = половина: 0…1; null — ответов нет. */
  share: number | null;
};

export type StatsResponse = {
  /** Сегодня, локальная дата YYYY-MM-DD. */
  today: string;
  activity: {
    /** Дней подряд с занятиями, по сегодня (или по вчера, если сегодня ещё не занимался). */
    streak: number;
    activeDays: number;
    /** Последние недели целиком, с понедельника; последний день — сегодня. */
    days: ActivityDay[];
  };
  accuracy: {
    total: AnswerTally;
    courses: {
      id: string;
      title: string;
      total: AnswerTally;
      subtopics: { id: string; title: string; tally: AnswerTally }[];
    }[];
  };
  /**
   * По квизам и повторению (курсы и лекции). Старые ответы повторения, где уверенность
   * не спрашивали, не учитываются — их число в `excluded`.
   */
  calibration: { buckets: CalibrationBucket[]; excluded: number };
  weak: {
    /** Ответил «уверен», но неверно, и с тех пор не ответил верно. */
    sureWrong: WeakSpot[];
    /** Очередь повторения: срок подошёл или прошёл. */
    due: WeakSpot[];
  };
  agent: {
    monthUsd: number | null;
    totalUsd: number | null;
    jobs: number;
    byKind: { kind: AgentJobKind; count: number; costUsd: number | null }[];
  };
  /** Курсы, пропущенные из-за ошибок схемы. */
  skipped: string[];
};
