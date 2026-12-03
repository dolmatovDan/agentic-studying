/**
 * Картинки к вопросам ученика (скриншоты из буфера, перетащенные файлы).
 * Лежат в `LEARNING_DIR/_attachments/<курс>/<дата>-<id>.<ext>`: агент открывает их Read-ом,
 * плеер показывает миниатюры рядом с вопросом.
 */
import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";

export const ATTACHMENTS_DIR = "_attachments";
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_IMAGES = 4;

const TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};
export const CONTENT_TYPE: Record<string, string> = Object.fromEntries(
  Object.entries(TYPES).map(([type, ext]) => [ext, type]),
);

/** Имя файла картинки: только то, что генерирует сервер. */
export const AttachmentName = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}-[0-9a-f]{8}\.(png|jpg|webp|gif)$/, "неизвестная картинка");

export class AttachmentError extends Error {}

export const attachmentsDir = (learningDir: string, course: string) => join(learningDir, ATTACHMENTS_DIR, course);

export async function saveAttachment(file: File, learningDir: string, course: string, now = new Date()) {
  const ext = TYPES[file.type];
  if (!ext) throw new AttachmentError("можно PNG, JPEG, WebP или GIF");
  if (file.size > MAX_IMAGE_BYTES) throw new AttachmentError("картинка больше 10 МБ");
  const name = `${now.toISOString().slice(0, 10)}-${randomBytes(4).toString("hex")}.${ext}`;
  const dir = attachmentsDir(learningDir, course);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, name), Buffer.from(await file.arrayBuffer()));
  return name;
}
