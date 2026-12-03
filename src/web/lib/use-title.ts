import { useEffect } from "react";

const APP = "Учёба";

/** Заголовок вкладки: самое конкретное — первым, имя приложения — в конце. */
export function useTitle(...parts: (string | undefined | false)[]) {
  const title = [...parts.filter(Boolean), APP].join(" · ");
  useEffect(() => {
    document.title = title;
  }, [title]);
}
