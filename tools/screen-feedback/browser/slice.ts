import { hasMark } from "../core/compose.ts";
import type { Box, Snapshot } from "../core/contracts.ts";
import type { Comment, Reply } from "../core/generated/feedback-log.ts";
import type { State } from "../core/log.ts";
import type { DocumentSession } from "../core/wire.ts";

/** What everybody knows now. */
export interface View extends Snapshot {
  readonly state: State;
}
/** What the person is writing. There is at most one in a tab. */
export interface Draft {
  readonly item: Comment | Reply;
  /** All its marks are one click, which the next click may correct. */
  readonly isOneClick: boolean;
  /** Where its mark is on the page, once it has one. */
  readonly box?: Box;
}
/** Such a draft stands in the panel, every other one beside its mark. */
export const isAboutPage = ({ item }: Draft): boolean =>
  item.motivation === "commenting" && !hasMark(item);
/** The one draft. Whatever is written is kept at once, so nothing is lost with the page. */
export interface Drafts {
  now(): Draft | undefined;
  begin(item: Comment | Reply, box?: Box): void;
  write(words: string): void;
  /** Leaves it with the others that are not sent, unless it says nothing. Settles when it is there. */
  close(): Promise<void>;
  /** Sends it now. The result says why it could not be. */
  send(): Promise<string | undefined>;
}
/** What a slice in the panel may use. */
export interface Desk {
  readonly screen: { wear(address: string): void };
  readonly session: DocumentSession;
  readonly drafts: Drafts;
  /** Opens the editor for a comment that is not sent, or for a reply. */
  openThread(comment: string): void;
}
/** What a slice adds to the panel. */
export interface Contribution {
  readonly node: HTMLElement;
  readonly place: "header" | "tools" | "body" | "footer";
  show(view: View): void;
}
export type PanelSlice = (desk: Desk) => Contribution;
