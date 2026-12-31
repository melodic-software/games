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

export type Stroke = readonly [Point, ...Point[]];
export interface Tool {
  readonly name: "point" | "arrow" | "pen";
  readonly icon: IconName | OwnIcon;
  readonly takesClick: boolean;
  draw(stroke: Stroke): string;
  mark(stroke: Stroke, first: Element, host: Element): Mark | undefined;
  begin?(): Mark | undefined;
}
export const isClick = ([first, ...others]: Stroke): boolean =>
  others.every((point) => distance(first, point) < 4);

export interface View extends Omit<SessionState, "numberedComments"> {
  readonly state: State;
  readonly comments: ReadonlyMap<string, KnownComment>;
  readonly places: Places;
  readonly isLost: boolean;
}
export interface Draft extends Writing {
  readonly target?: string;
  readonly where?: Where;
}
export const isAboutPage = ({ item }: Draft): boolean =>
  item.motivation === "commenting" && !hasMark(item);
export interface Drafts {
  now(): Draft | undefined;
  trouble(): string;
  begin(draft: Draft): void;
  /** The next stroke is for this comment, although it has words already: one more mark, or the part of the page that a picture is of. */
  waitFor(what: "mark" | "area" | undefined): void;
  waitsFor(): "mark" | "area" | undefined;
  undoMark(): void;
  write(words: string): void;
  attach(id: string, file: File): void;
  detach(id: string): void;
  close(): Promise<boolean>;
  send(): Promise<string | undefined>;
}
export type PictureKind = "mark" | "area" | "page";
export interface Desk {
  readonly screen: { wear(address: string): void };
  readonly session: DocumentSession;
  readonly drafts: Drafts;
  readonly files: Files;
  /** Takes a picture and puts it to what the person is writing. */
  addPicture(kind: PictureKind, withMarks: boolean): Promise<void>;
  settings(): Values;
  openThread(comment: string): void;
  explain(error: unknown): string;
  readonly isAnswered: boolean;
  readonly fileLimits: FileLimits | PictureLimits;
  readonly pictureGaps?: string;
}
export interface Contribution {
  readonly node: HTMLElement;
  readonly place: "header" | "tools" | "body" | "footer";
  show(view: View): void;
}
export type PanelSlice = (desk: Desk) => Contribution | readonly Contribution[];
