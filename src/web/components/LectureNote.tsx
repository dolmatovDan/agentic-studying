import { Dialog } from "radix-ui";
import { api } from "@/lib/api.ts";
import { useFetch } from "@/lib/use-fetch.ts";
import { Markdown } from "./content/Markdown.tsx";
import { ErrorBox } from "./ErrorBox.tsx";

function NoteBody({ lectureKey }: { lectureKey: string }) {
  const [state] = useFetch(() => api.lectureNote(lectureKey), [lectureKey]);
  if (state.status === "loading") return <p className="text-muted">Загрузка…</p>;
  if (state.status === "error") return <ErrorBox error={state.error} />;
  return (
    <Markdown lecture className="leading-relaxed [&_[data-section]]:scroll-mt-5">
      {state.data.markdown}
    </Markdown>
  );
}

export function LectureNote({ lectureKey, path, title }: { lectureKey: string; path: string; title?: string }) {
  return (
    <Dialog.Root>
      <Dialog.Trigger
        type="button"
        className={title ? "text-left font-medium hover:text-accent" : "text-accent hover:underline"}
      >
        {title || "открыть конспект"}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed top-1/2 left-1/2 z-50 flex max-h-[90dvh] w-[94vw] max-w-3xl -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl bg-surface text-text shadow-studio"
          onKeyDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-4 border-b border-line px-5 py-3 text-sm">
            <Dialog.Title className="mr-auto font-semibold">Конспект</Dialog.Title>
            <a href={`obsidian://open?path=${encodeURIComponent(path)}`} className="text-accent hover:underline">
              Открыть в Obsidian
            </a>
            <Dialog.Close type="button" className="rounded-lg border border-line px-3 py-1 hover:border-accent">
              Закрыть
            </Dialog.Close>
          </div>
          <div className="overflow-y-auto overscroll-contain p-5 sm:p-8">
            <NoteBody lectureKey={lectureKey} />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
