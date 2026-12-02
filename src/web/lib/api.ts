import type { ApiError, CourseDetailResponse, CourseListResponse } from "../../lib/api.ts";

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiError | undefined,
  ) {
    super(body?.error ?? `HTTP ${status}`);
  }
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`/api${path}`);
  if (!res.ok) {
    const body = (await res.json().catch(() => undefined)) as ApiError | undefined;
    throw new ApiRequestError(res.status, body);
  }
  return (await res.json()) as T;
}

export const api = {
  courses: () => get<CourseListResponse>("/courses"),
  course: (id: string) => get<CourseDetailResponse>(`/courses/${encodeURIComponent(id)}`),
};
