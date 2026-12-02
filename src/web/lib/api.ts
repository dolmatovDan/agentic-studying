import type {
  ApiError,
  CourseDetailResponse,
  CourseListResponse,
  LearnerQuestionInput,
  QuizSubmission,
  SelfRubricPatch,
  StepProgressPatch,
  StepResponse,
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

async function request<T>(path: string, init?: { method: string; body: unknown }): Promise<T> {
  const res = await fetch(
    `/api${path}`,
    init && {
      method: init.method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(init.body),
    },
  );
  if (!res.ok) {
    const body = (await res.json().catch(() => undefined)) as ApiError | undefined;
    throw new ApiRequestError(res.status, body);
  }
  return (await res.json()) as T;
}

const get = <T>(path: string) => request<T>(path);
const c = (id: string) => `/courses/${encodeURIComponent(id)}`;

export const api = {
  courses: () => get<CourseListResponse>("/courses"),
  course: (id: string) => get<CourseDetailResponse>(c(id)),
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
};
