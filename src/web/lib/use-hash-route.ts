import { useEffect, useState } from "react";

/** Роутинг на hash: `#/` — список, `#/courses/<id>` — курс. */
export function useHashRoute(): { courseId: string | undefined } {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  const m = /^#\/courses\/([^/]+)/.exec(hash);
  return { courseId: m?.[1] ? decodeURIComponent(m[1]) : undefined };
}

export const courseHref = (id: string) => `#/courses/${encodeURIComponent(id)}`;
