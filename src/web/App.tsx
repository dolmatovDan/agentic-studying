import { CourseList } from "./components/CourseList.tsx";
import { CoursePlan } from "./components/CoursePlan.tsx";
import { LecturesPage } from "./components/LecturesPage.tsx";
import { NewCourse } from "./components/NewCourse.tsx";
import { StepPlayer } from "./components/player/StepPlayer.tsx";
import { ReviewPage } from "./components/ReviewPage.tsx";
import { StatsPage } from "./components/StatsPage.tsx";
import { homeHref, useHashRoute } from "./lib/use-hash-route.ts";

export function App() {
  const route = useHashRoute();

  if (route.name === "step") {
    return <StepPlayer courseId={route.courseId} subtopic={route.subtopic} step={route.step} quiz={route.quiz} />;
  }

  const courseId = route.name === "course" ? route.courseId : undefined;
  const section =
    route.name === "stats" || route.name === "review" || route.name === "lectures" ? route.name : undefined;
  const crumb = courseId ?? (section && { stats: "статистика", review: "повторение", lectures: "лекции" }[section]);
  return (
    <div className="grid h-full grid-cols-[280px_1fr] grid-rows-[auto_1fr]">
      <header className="col-span-full flex items-center gap-4 border-b border-line bg-surface px-5 py-3 text-sm text-muted">
        <a href={homeHref()} className="font-semibold text-text">
          agentic-studying
        </a>
        {crumb && (
          <>
            <span className="opacity-50">/</span>
            <span>{crumb}</span>
          </>
        )}
      </header>
      <aside className="overflow-y-auto border-r border-line bg-surface px-4 py-5">
        <CourseList activeId={courseId} section={section} />
      </aside>
      <main className="overflow-y-auto px-10 py-8">
        {courseId ? (
          <CoursePlan courseId={courseId} />
        ) : section === "stats" ? (
          <StatsPage />
        ) : section === "review" ? (
          <ReviewPage />
        ) : section === "lectures" ? (
          <LecturesPage />
        ) : (
          <NewCourse />
        )}
      </main>
    </div>
  );
}
