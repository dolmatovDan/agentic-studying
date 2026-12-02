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
  ReviewAnswerRequest,
  ReviewAnswerResponse,
  ReviewSessionResponse,
  SelfRubricPatch,
  StatsResponse,
  StepProgressPatch,
  StepResponse,
  UploadMaterialsResponse,
} from "../../lib/api.ts";
import type { Progress } from "../../schema/index.ts";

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
const c = (id: string) => `/courses/${encodeURIComponent(id)}`;

export const api = {
  courses: () => get<CourseListResponse>("/courses"),
  course: (id: string) => get<CourseDetailResponse>(c(id)),
  review: () => get<ReviewSessionResponse>("/review"),
  answerReview: (body: ReviewAnswerRequest) =>
    request<ReviewAnswerResponse>("/review/answer", { method: "POST", body }),
  lectures: () => get<LecturesResponse>("/lectures"),
  uploadMaterials,
  deleteCourse: (id: string) => request<DeleteCourseResponse>(c(id), { method: "DELETE" }),
  stats: () => get<StatsResponse>("/stats"),
  step: (id: string, subtopic: string, step: string) => get<StepResponse>(`${c(id)}/steps/${subtopic}/${step}`),

  // Запись прогресса — контракт в src/lib/api.ts.
  updateStepProgress: (id: string, subtopic: string, step: string, patch: StepProgressPatch) =>
    request<Progress>(`${c(id)}/progress/steps/${subtopic}/${step}`, { method: "PATCH", body: patch }),
  submitQuiz: (id: string, subtopic: string, step: string, body: QuizSubmission) =>
    request<Progress>(`${c(id)}/progress/steps/${subtopic}/${step}/quiz`, { method: "POST", body }),
  setSelfRubric: (id: string, attemptIndex: number, body: SelfRubricPatch) =>
    request<Progress>(`${c(id)}/progress/attempts/${attemptIndex}`, { method: "PATCH", body }),
  askQuestion: (id: string, body: LearnerQuestionInput) =>
    request<Progress>(`${c(id)}/progress/questions`, { method: "POST", body }),

  // Агент — контракт в src/lib/api.ts.
  agentStatus: () => get<AgentStatusResponse>("/agent/status"),
  agentJobs: (course?: string) =>
    get<AgentJob[]>(`/agent/jobs${course ? `?course=${encodeURIComponent(course)}` : ""}`),
  startJob: (body: AgentJobRequest) => request<AgentJob>("/agent/jobs", { method: "POST", body }),
  cancelJob: (id: string) => request<AgentJob>(`/agent/jobs/${id}`, { method: "DELETE" }),
};
