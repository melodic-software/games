import type { IconName, OwnIcon } from "@melodic-software/design-system";

import { hasMark, type Mark } from "../core/compose.ts";
import type { Places, SessionState, Where, Writing } from "../core/contracts.ts";
import type { State } from "../core/log.ts";
import type { KnownComment } from "../core/query.ts";
import type { Values } from "../core/settings.ts";
import { distance, type Point } from "../core/shapes.ts";
import type { DocumentSession } from "../core/wire.ts";

export type Stroke = readonly [Point, ...Point[]];
export interface Tool {
  readonly name: "point" | "arrow" | "pen" | "aboutTool";
  readonly icon: IconName | OwnIcon;
  readonly takesClick: boolean;
  /** It also marks the parts of the tool, once. Otherwise they stay keys. */
  readonly takesTool?: true;
  /** The line that shows what the mark will be. */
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
  joinNext(isWanted: boolean): void;
  isWaitingForMark(): boolean;
  undoMark(): void;
  write(words: string): void;
  close(): Promise<boolean>;
  send(): Promise<string | undefined>;
}
export interface Desk {
  readonly screen: { wear(address: string): void };
  readonly session: DocumentSession;
  readonly drafts: Drafts;
  settings(): Values;
  openThread(comment: string): void;
  explain(error: unknown): string;
}
export interface Contribution {
  readonly node: HTMLElement;
  readonly place: "header" | "tools" | "body" | "footer";
  show(view: View): void;
}
export type PanelSlice = (desk: Desk) => Contribution | readonly Contribution[];
