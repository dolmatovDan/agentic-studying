import type { Slide } from "../../../schema/index.ts";

export type SlideOf<K extends Slide["kind"]> = Extract<Slide, { kind: K }>;
