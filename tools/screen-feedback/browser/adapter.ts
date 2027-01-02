import type { Setting, Values } from "@melodic-software/tuning-values/value.ts";

import type { Box, Point } from "../core/shapes.ts";

type Json = string | number | boolean | null | readonly Json[] | { readonly [name: string]: Json };
interface NamedBox {
  readonly name: string;
  readonly box: Box;
}
export type ObjectHere = NamedBox & { readonly anchor?: Json };
/**
 * "name" is what a person calls the object, and stands in the title of the comment. "anchor" is the
 * page's own, such as the point in the coordinates of a model. It is kept with the comment, and
 * "getByName" gets it back to say where that is now. A box without a size is a point there. For a
 * rectangle, an ellipse, an arrow or a free drawing the tool asks about several of its points, and
 * the mark moves, turns and grows with them.
 * "isHidden" says that the place is still there but not in sight, as on the far side of a model.
 * "show" turns to a place that is not in sight, when a person asks for it: call "changed" as you
 * draw, and let its promise end when the place is there.
 * Give undefined for a place that is gone, as in a new version of the model, and for one that is
 * not yours: several parts of a page can use the same name.
 */
export interface DrawnObjects {
  hitTest(point: Point): ObjectHere | undefined;
  getByName(name: string, anchor?: Json): (NamedBox & { readonly isHidden?: boolean }) | undefined;
  show?(name: string, anchor?: Json): void | Promise<void>;
}
/**
 * "description" says the state in one sentence of plain words, such as which version of a model is
 * shown. Each comment keeps it. "now" is what "restore" needs.
 */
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
 * In a page that keeps the comments itself, "close" closes the comment that is open.
 * "startComment" opens a new comment on an object, which may also lie in an element that is no canvas,
 * and closes the comment that is open. "getByName" must know the object. Call it for a click, not for
 * the press before it, or the page takes the focus back.
 */
export interface Feedback {
  open(): void;
  close(): void;
  keepClear(box: Box | undefined): void;
  startComment(on: ObjectHere): void;
}
/**
 * What an application may hand over as globalThis.screenFeedback, before or after the tool starts.
 * Each field may be left out, and then nothing of it is shown. Points and boxes are in pixels of its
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
/**
 * What one part of a page hands over, such as a panel beside a game, when it does not know who else
 * does. It sends itself as "detail" of a CustomEvent "screen-feedback:announce-part" to the window,
 * at once and again at each event "screen-feedback:request-parts", which the tool sends when it
 * starts. It goes away when its "signal" is aborted. The tool joins the objects and the lists of all,
 * so give each list an id of its own, and it calls "pause", "subscribe" and "onReady" of each. Of
 * "state", "values" and "screenshot" it takes one: that of globalThis.screenFeedback, or else of the
 * first part that has it.
 */
export interface PartOfPage extends Adapter {
  readonly signal?: AbortSignal;
}
