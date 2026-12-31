import type { IconName, OwnIcon } from "@melodic-software/design-system";

import { hasMark, type Mark } from "../core/compose.ts";
import type { Places, SessionState, Where } from "../core/contracts.ts";
import type { Comment, Reply } from "../core/generated/feedback-log.ts";
import type { State } from "../core/log.ts";
import type { KnownComment } from "../core/query.ts";
import type { Values } from "../core/settings.ts";
import { distance, type Point } from "../core/shapes.ts";
import type { DocumentSession } from "../core/wire.ts";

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
export interface View extends SessionState {
  readonly state: State;
  readonly comments: ReadonlyMap<string, KnownComment>;
  /** By the ids of the targets. A mark on another page, or in a frame that has not answered yet, is not in it. */
  readonly places: Places;
  /** The program does not answer, so nothing is stored and no tool is active. */
  readonly isLost: boolean;
}
/** What the person is writing. There is at most one in a tab. */
export interface Draft {
  readonly item: Comment | Reply;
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
  /** The next mark comes to this comment, although it has words already. False: it no longer does. */
  joinNext(isWanted: boolean): void;
  isWaitingForMark(): boolean;
  undoMark(): void;
  write(words: string): void;
  /** Leaves it with the others that are not sent, unless it says nothing. False: it could not be kept, and is still open. */
  close(): Promise<boolean>;
  /** The same, but the person asks for it, so a click alone is kept too. */
  add(): Promise<boolean>;
  /** Waits for what is on its way. False: some words are only here. */
  areKept(id?: string): Promise<boolean>;
  discard(id: string): Promise<void>;
  /** Sends it now. The result says why it could not be. */
  send(): Promise<string | undefined>;
  sendAll(sendable: () => readonly string[]): Promise<void>;
}
/** What a slice in the panel may use. */
export interface Desk {
  readonly screen: { wear(address: string): void };
  readonly session: DocumentSession;
  readonly drafts: Drafts;
  settings(): Values;
  /** Opens the editor for a comment that is not sent, or for a reply. One that is withdrawn only shows its place. */
  openThread(comment: string): void;
  /** Gives the focus a place when the key that had it goes away. */
  focusPanel(): void;
  /** Says to the person why something was not sent. */
  explain(error: unknown): string;
}
/** What a slice adds to the panel. */
export interface Contribution {
  readonly node: HTMLElement;
  readonly place: "header" | "tools" | "body" | "footer";
  show(view: View): void;
}
export type PanelSlice = (desk: Desk) => Contribution | readonly Contribution[];
