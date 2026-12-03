import { useEffect } from "react";

const APP = "Учёба";

/** Заголовок вкладки из частей через « · »; имя приложения — только если частей нет (его видно по иконке). */
export function useTitle(...parts: (string | undefined | false)[]) {
  const title = parts.filter(Boolean).join(" · ") || APP;
  useEffect(() => {
    document.title = title;
  }, [title]);
}
