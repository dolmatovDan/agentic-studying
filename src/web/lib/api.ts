import type {
  AgentJob,
  AgentJobRequest,
  AgentStatusResponse,
  ApiError,
  CourseDetailResponse,
  CourseListResponse,
  DeleteCourseResponse,
  LearnerQuestionInput,
  LecturesResponse,
  QuizSubmission,
  RenameCourseResponse,
  ReviewAnswerRequest,
  ReviewAnswerResponse,
  ReviewSessionResponse,
  SelfRubricPatch,
  StatsResponse,
  StepProgressPatch,
  StepResponse,
  UploadAttachmentResponse,
  UploadMaterialsResponse,
} from "../../lib/api.ts";
import type { CourseCards, Progress } from "../../schema/index.ts";
import { notifyReviewChanged } from "./courses-events.ts";

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiError | undefined,
  ) {
    super(body?.error ?? `HTTP ${status}`);
  }
}

async function request<T>(path: string, init?: { method: string; body?: unknown }): Promise<T> {
  const res = await fetch(
    `/api${path}`,
    init && {
      method: init.method,
      headers: { "content-type": "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    },
  );
  if (!res.ok) {
    const body = (await res.json().catch(() => undefined)) as ApiError | undefined;
    throw new ApiRequestError(res.status, body);
  }
  return (await res.json()) as T;
}

/** Загрузка файлов-материалов (multipart). */
async function uploadMaterials(files: File[]): Promise<UploadMaterialsResponse> {
  const form = new FormData();
  for (const f of files) form.append("files", f);
  const res = await fetch("/api/materials", { method: "POST", body: form });
  if (!res.ok) {
    const body = (await res.json().catch(() => undefined)) as ApiError | undefined;
    throw new ApiRequestError(res.status, body);
  }
  return (await res.json()) as UploadMaterialsResponse;
}

const get = <T>(path: string) => request<T>(path);
/** Ответ, после которого очередь повторения могла измениться: сообщаем счётчику слева. */
const changesReview = <T>(res: T): T => {
  notifyReviewChanged();
  return res;
};
const c = (id: string) => `/courses/${encodeURIComponent(id)}`;

export const api = {
  courses: () => get<CourseListResponse>("/courses"),
  course: (id: string) => get<CourseDetailResponse>(c(id)),
  review: () => get<ReviewSessionResponse>("/review"),
  answerReview: (body: ReviewAnswerRequest) =>
    request<ReviewAnswerResponse>("/review/answer", { method: "POST", body }).then(changesReview),
  lectures: () => get<LecturesResponse>("/lectures"),
  lectureNote: (key: string) => get<{ markdown: string }>(`/lectures/note?key=${encodeURIComponent(key)}`),
  uploadMaterials,
  uploadImage: async (course: string, file: File): Promise<UploadAttachmentResponse> => {
    const form = new FormData();
    form.append("file", file);
    const res = await fetch(`/api${c(course)}/attachments`, { method: "POST", body: form });
    if (!res.ok)
      throw new ApiRequestError(res.status, (await res.json().catch(() => undefined)) as ApiError | undefined);
    return (await res.json()) as UploadAttachmentResponse;
  },
  imageUrl: (course: string, name: string) => `/api${c(course)}/attachments/${encodeURIComponent(name)}`,
  deleteCourse: (id: string) => request<DeleteCourseResponse>(c(id), { method: "DELETE" }),
  renameCourse: (id: string, title: string) =>
    request<RenameCourseResponse>(c(id), { method: "PATCH", body: { title } }),
  stats: () => get<StatsResponse>("/stats"),
  step: (id: string, subtopic: string, step: string) => get<StepResponse>(`${c(id)}/steps/${subtopic}/${step}`),

  // Запись прогресса — контракт в src/lib/api.ts.
  updateStepProgress: (id: string, subtopic: string, step: string, patch: StepProgressPatch) =>
    request<Progress>(`${c(id)}/progress/steps/${subtopic}/${step}`, { method: "PATCH", body: patch }),
  submitQuiz: (id: string, subtopic: string, step: string, body: QuizSubmission) =>
    request<Progress>(`${c(id)}/progress/steps/${subtopic}/${step}/quiz`, { method: "POST", body }).then(changesReview),
  setSelfRubric: (id: string, attemptIndex: number, body: SelfRubricPatch) =>
    request<Progress>(`${c(id)}/progress/attempts/${attemptIndex}`, { method: "PATCH", body }),
  askQuestion: (id: string, body: LearnerQuestionInput) =>
    request<Progress>(`${c(id)}/progress/questions`, { method: "POST", body }),
  /** Свои карточки повторения курса (из вопросов и объяснений). */
  cards: (id: string) => get<CourseCards>(`${c(id)}/cards`),
  /** Убрать карточку из cards.json и очереди повторения. */
  deleteCard: (id: string, card: string) =>
    request<Progress>(`${c(id)}/cards/${encodeURIComponent(card)}`, { method: "DELETE" }).then(changesReview),

  // Агент — контракт в src/lib/api.ts.
  agentStatus: () => get<AgentStatusResponse>("/agent/status"),
  agentJobs: (course?: string) =>
    get<AgentJob[]>(`/agent/jobs${course ? `?course=${encodeURIComponent(course)}` : ""}`),
  agentJob: (id: string) => get<AgentJob>(`/agent/jobs/${id}`),
  startJob: (body: AgentJobRequest) => request<AgentJob>("/agent/jobs", { method: "POST", body }),
  cancelJob: (id: string) => request<AgentJob>(`/agent/jobs/${id}`, { method: "DELETE" }),
};
