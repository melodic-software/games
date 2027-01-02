import type { Setting, Values } from "@melodic-software/tuning-values/value.ts";

import type { Box, Point } from "../core/shapes.ts";

type Json = string | number | boolean | null | readonly Json[] | { readonly [name: string]: Json };
export interface DrawnObjects {
  hitTest(point: Point): { readonly name: string; readonly box: Box } | undefined;
  getByName(name: string): { readonly name: string; readonly box: Box } | undefined;
}
/** "description" says the state in one sentence of plain words. "now" is what "restore" needs. */
export interface StateNow {
  readonly description: string;
  readonly now: Json;
}
export interface ActionInList {
  readonly id: string;
  readonly title: string;
  readonly disabledReason?: string;
}
export interface ListOfPage {
  readonly id: string;
  readonly title: string;
  readonly entries: readonly {
    readonly id: string;
    readonly title: string;
    readonly description?: string;
    readonly actions: readonly ActionInList[];
  }[];
}
/**
 * What an application may do with the tool, or with its button as long as the tool is not loaded.
 * "keepClear" chooses the corner at the start, and a place that the person has chosen stays. In a
 * narrow window the collapsed panel stands above it.
 */
export interface Feedback {
  open(): void;
  close(): void;
  keepClear(box: Box | undefined): void;
}
/**
 * What an application may hand over as globalThis.screenFeedback, before or after the tool starts.
 * Each part may be left out, and then nothing of it is shown. Points and boxes are in pixels of its
 * window. The tool takes copies, made of JSON text. "restore" and "act" refuse by throwing an Error,
 * and the person reads its message. "objects" are those that the application draws on a canvas.
 * "screenshot" is the whole window as it is now, without what is private. "subscribe" says when
 * values, lists or places of objects are no longer what they were: call "changed" after drawing, also
 * in each frame, and the marks on objects follow. "onReady" comes again with another Feedback when
 * the tool takes the place of its button: keep only the newest.
 */
export interface Adapter {
  pause?(): () => void;
  readonly objects?: DrawnObjects;
  readonly state?: { read(): StateNow; restore(now: Json): void | Promise<void> };
  readonly values?: { read(): Values; set(id: string, to: Setting): void };
  readonly lists?: {
    read(): readonly ListOfPage[];
    act(list: string, entry: string, action: string): void | Promise<void>;
  };
  screenshot?(): Promise<Blob>;
  subscribe?(changed: () => void): () => void;
  onReady?(feedback: Feedback): void;
}
