import type { Setting, Values } from "@melodic-software/tuning-panel";

import type { Box, Point } from "../core/shapes.ts";

type Json = string | number | boolean | null | readonly Json[] | { readonly [name: string]: Json };
export interface ObjectOnCanvas {
  readonly name: string;
  readonly box: Box;
}
export interface DrawnObjects {
  hitTest(point: Point): { readonly name: string; readonly box: Box } | undefined;
  getByName(name: string): { readonly name: string; readonly box: Box } | undefined;
}
/** "about" says the state in one sentence of plain words. "now" is what "restore" needs. */
export interface StateNow {
  readonly about: string;
  readonly now: Json;
}
export interface ActionInList {
  readonly id: string;
  readonly title: string;
  readonly refusedBecause?: string;
}
export interface ListOfPage {
  readonly id: string;
  readonly title: string;
  readonly entries: readonly {
    readonly id: string;
    readonly title: string;
    readonly about?: string;
    readonly actions: readonly ActionInList[];
  }[];
}
/**
 * What an application may do with the tool, or with its button as long as the tool is not loaded.
 * "keepClear" only chooses the corner at the start: a place that the person has chosen stays.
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
 * values or lists are no longer what they were. "connected" comes again with another Feedback when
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
  connected?(feedback: Feedback): void;
}
