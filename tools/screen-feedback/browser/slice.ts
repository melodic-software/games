import type { IconName, OwnIcon } from "@melodic-software/design-system";
import type { FileLimits, PictureLimits } from "@melodic-software/message-composer";

import { hasMark, type Mark } from "../core/compose.ts";
import type { Places, SessionState, Where, Writing } from "../core/contracts.ts";
import type { State } from "../core/log.ts";
import type { KnownComment } from "../core/query.ts";
import type { Values } from "../core/settings.ts";
import { distance, type Point } from "../core/shapes.ts";
import type { DocumentSession } from "../core/wire.ts";
import type { Files } from "./desk/files.ts";

/** What a pointer does on the page from one press to the end of it, in pixels of the window. */
export type Stroke = readonly [Point, ...Point[]];
/** Turns what a pointer does into a mark. How the person moves the pointer, no tool knows. */
export interface Tool {
  readonly name: "point" | "arrow" | "pen";
  readonly icon: IconName | OwnIcon;
  /** A click alone makes a mark. Otherwise it only begins one, and the next click ends it. */
  readonly takesClick: boolean;
  /** The line that shows what the mark will be. */
  draw(stroke: Stroke): string;
  /** The first thing is what lay under the pointer when the stroke began. */
  mark(stroke: Stroke, first: Element, host: Element): Mark | undefined;
  /** What the person had chosen on the page before. */
  begin?(): Mark | undefined;
}
/** A hand is never quite still. */
export const isClick = ([first, ...others]: Stroke): boolean =>
  others.every((point) => distance(first, point) < 4);

/** What everybody knows now. */
export interface View extends Omit<SessionState, "numberedComments"> {
  readonly state: State;
  readonly comments: ReadonlyMap<string, KnownComment>;
  /** By the ids of the targets. A mark on another page, or in a frame that has not answered yet, is not in it. */
  readonly places: Places;
  /** The program does not answer, so nothing is stored and no tool is active. */
  readonly isLost: boolean;
}
/** What the person is writing. There is at most one in a tab. */
export interface Draft extends Writing {
  /** The mark that the editor stands beside, once it has one. */
  readonly target?: string;
  readonly where?: Where;
}
/** Such a draft stands in the panel, every other one beside its mark. */
export const isAboutPage = ({ item }: Draft): boolean =>
  item.motivation === "commenting" && !hasMark(item);
/** The one draft. Whatever is written is kept at once, so nothing is lost with the page. */
export interface Drafts {
  now(): Draft | undefined;
  /** Why what is written is not kept, for the person. Empty: it is kept. */
  trouble(): string;
  begin(draft: Draft): void;
  /** The next stroke is for this comment, although it has words already: one more mark, or the part of the page that a picture is of. */
  waitFor(what: "mark" | "area" | undefined): void;
  waitsFor(): "mark" | "area" | undefined;
  undoMark(): void;
  write(words: string): void;
  attach(id: string, file: File): void;
  detach(id: string): void;
  /** Leaves it with the others that are not sent, unless it says nothing. False: it could not be kept, and is still open. */
  close(): Promise<boolean>;
  /** Sends it now. The result says why it could not be. */
  send(): Promise<string | undefined>;
}
export type PictureKind = "mark" | "area" | "page";
/** What a slice in the panel may use. */
export interface Desk {
  readonly screen: { wear(address: string): void };
  readonly session: DocumentSession;
  readonly drafts: Drafts;
  readonly files: Files;
  /** Takes a picture and puts it to what the person is writing. */
  addPicture(kind: PictureKind, withMarks: boolean): Promise<void>;
  settings(): Values;
  /** Opens the editor for a comment that is not sent, or for a reply. */
  openThread(comment: string): void;
  /** Says to the person why something was not sent. */
  explain(error: unknown): string;
  /** Whether whoever reads the comments can answer here. */
  readonly isAnswered: boolean;
  /** What whoever reads the comments takes besides words. */
  readonly fileLimits: FileLimits | PictureLimits;
  /** What a picture of the page cannot show here. */
  readonly pictureGaps?: string;
}
/** What a slice adds to the panel. */
export interface Contribution {
  readonly node: HTMLElement;
  readonly place: "header" | "tools" | "body" | "footer";
  show(view: View): void;
}
export type PanelSlice = (desk: Desk) => Contribution | readonly Contribution[];
