import { hasMark } from "../core/compose.ts";
import type { Box, SessionState, Writing } from "../core/contracts.ts";
import type { State } from "../core/log.ts";
import type { KnownComment } from "../core/query.ts";
import type { Values } from "../core/settings.ts";
import type { DocumentSession } from "../core/wire.ts";

export interface View extends Omit<SessionState, "numberedComments"> {
  readonly state: State;
  readonly comments: ReadonlyMap<string, KnownComment>;
  readonly isLost: boolean;
}
export interface Draft extends Writing {
  readonly box?: Box;
}
export const isAboutPage = ({ item }: Draft): boolean =>
  item.motivation === "commenting" && !hasMark(item);
export interface Drafts {
  now(): Draft | undefined;
  trouble(): string;
  begin(draft: Draft): void;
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
