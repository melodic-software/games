import { hasMark } from "../core/compose.ts";
import type { Box, Snapshot, Writing } from "../core/contracts.ts";
import type { State } from "../core/log.ts";
import type { KnownComment } from "../core/query.ts";
import type { Values } from "../core/settings.ts";
import type { DocumentSession } from "../core/wire.ts";

/** What everybody knows now. */
export interface View extends Omit<Snapshot, "numberedComments"> {
  readonly state: State;
  readonly comments: ReadonlyMap<string, KnownComment>;
  /** The program does not answer, so nothing is stored and no tool is active. */
  readonly isLost: boolean;
}
/** What the person is writing. There is at most one in a tab. */
export interface Draft extends Writing {
  /** Where its mark is on the page, once it has one. */
  readonly box?: Box;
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
  write(words: string): void;
  /** Leaves it with the others that are not sent, unless it says nothing. False: it could not be kept, and is still open. */
  close(): Promise<boolean>;
  /** Sends it now. The result says why it could not be. */
  send(): Promise<string | undefined>;
}
/** What a slice in the panel may use. */
export interface Desk {
  readonly screen: { wear(address: string): void };
  readonly session: DocumentSession;
  readonly drafts: Drafts;
  settings(): Values;
  /** Opens the editor for a comment that is not sent, or for a reply. */
  openThread(comment: string): void;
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
