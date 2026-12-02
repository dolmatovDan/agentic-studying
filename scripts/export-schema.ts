/**
 * Экспорт JSON Schema из Zod-схем в `schema/`.
 * Эти файлы читает скил генерации урока, чтобы знать точный формат.
 *
 *   npm run schema:export
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { Course, Progress, Step } from "../src/schema/index.ts";

mkdirSync("schema", { recursive: true });
for (const [name, schema] of Object.entries({ course: Course, step: Step, progress: Progress })) {
  const json = z.toJSONSchema(schema, { io: "input" });
  writeFileSync(`schema/${name}.schema.json`, `${JSON.stringify(json, null, 2)}\n`);
  console.log(`schema/${name}.schema.json`);
}
