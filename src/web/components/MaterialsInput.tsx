import { useState } from "react";
import { api } from "@/lib/api.ts";
import { cn } from "@/lib/utils.ts";
import type { Materials, UploadedMaterial } from "../../lib/api.ts";

export type MaterialsState = { urls: string; files: UploadedMaterial[] };
export const emptyMaterials: MaterialsState = { urls: "", files: [] };

/** В запрос агенту: ссылки по строкам + ref-ы загруженных файлов. Пусто — undefined. */
export function toMaterials(m: MaterialsState): Materials | undefined {
  const urls = m.urls
    .split(/\s+/)
    .map((u) => u.trim())
    .filter((u) => /^https?:\/\//.test(u));
  const files = m.files.map((f) => f.ref);
  return urls.length || files.length
    ? { urls: urls.length ? urls : undefined, files: files.length ? files : undefined }
    : undefined;
}

const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} МБ` : `${Math.ceil(n / 1024)} КБ`);

/**
 * Материалы к теме: ссылки (по строке) и файлы (PDF презентации, md, txt, картинки).
 * Файлы загружаются сразу; PDF агент переведёт в markdown скилом /pdf2md, сам PDF не хранится.
 */
export function MaterialsInput({
  value,
  onChange,
  compact,
}: {
  value: MaterialsState;
  onChange: (m: MaterialsState) => void;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(!compact);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [over, setOver] = useState(false);

  const add = async (list: FileList | File[]) => {
    const files = [...list];
    if (!files.length) return;
    setBusy(true);
    setError(undefined);
    try {
      const res = await api.uploadMaterials(files);
      onChange({ ...value, files: [...value.files, ...res.files] });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="justify-self-start text-[13px] text-accent hover:underline"
      >
        + Материалы: презентация, статья, ссылка
      </button>
    );
  }

  const pdfs = value.files.filter((f) => f.kind === "pdf").length;
  return (
    <div className="grid gap-2 text-sm">
      <div className="font-medium">
        Материалы <span className="font-normal text-muted">— по ним агент построит урок, можно пусто</span>
      </div>
      <textarea
        className="block min-h-16 w-full resize-y rounded-lg border-[1.5px] border-line bg-surface px-3.5 py-2 text-[14px] focus:border-accent focus:outline-none"
        placeholder={"Ссылки, по одной в строке\nhttps://…"}
        value={value.urls}
        onChange={(e) => onChange({ ...value, urls: e.target.value })}
      />
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          add(e.dataTransfer.files);
        }}
        className={cn(
          "grid cursor-pointer place-items-center rounded-lg border-[1.5px] border-dashed border-line px-4 py-4 text-center text-[13px] text-muted hover:border-accent",
          over && "border-accent bg-accent-soft",
        )}
      >
        <input
          type="file"
          multiple
          accept=".pdf,.md,.txt,.png,.jpg,.jpeg,.webp"
          className="hidden"
          onChange={(e) => {
            if (e.target.files) add(e.target.files);
            e.target.value = "";
          }}
        />
        {busy ? "Загружаю…" : "Перетащи файлы или нажми: PDF презентации, md, txt, картинки (до 50 МБ)"}
      </label>
      {value.files.length > 0 && (
        <ul className="grid gap-1">
          {value.files.map((f) => (
            <li key={f.ref} className="flex items-center gap-2 text-[13px]">
              <span className="rounded bg-surface-2 px-1.5 font-mono text-[11px] uppercase">
                {f.kind === "pdf" ? "pdf" : f.name.split(".").pop()}
              </span>
              <span className="flex-1 truncate">{f.name}</span>
              <span className="text-muted">{kb(f.size)}</span>
              <button
                type="button"
                className="text-muted hover:text-bad"
                aria-label={`Убрать ${f.name}`}
                onClick={() => onChange({ ...value, files: value.files.filter((x) => x.ref !== f.ref) })}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
      {pdfs > 0 && (
        <p className="text-xs text-muted">
          PDF агент сначала переведёт в markdown (скил /pdf2md) и сохранит в{" "}
          <code className="font-mono">learning/_materials/</code>, сам PDF не хранится. Это дольше и дороже: примерно
          +$1–2 и несколько минут на презентацию.
        </p>
      )}
      {error && <p className="text-bad">{error}</p>}
    </div>
  );
}
