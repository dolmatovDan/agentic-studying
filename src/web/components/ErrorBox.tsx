import { ApiRequestError } from "@/lib/api.ts";

export function ErrorBox({ error }: { error: Error }) {
  const issues = error instanceof ApiRequestError ? (error.body?.issues ?? []) : [];
  return (
    <div className="rounded-xl bg-bad-soft p-3 text-sm leading-snug">
      <b className="text-bad">{error.message}</b>
      {issues.length > 0 && (
        <ul className="mt-2 grid gap-1 font-mono text-xs">
          {issues.map((i) => (
            <li key={`${i.file}:${i.path.join(".")}:${i.message}`}>
              {[i.file, i.path.join(".")].filter(Boolean).join(" › ")}: {i.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
