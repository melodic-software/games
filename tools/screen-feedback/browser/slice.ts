import type { IconName, OwnIcon } from "@melodic-software/design-system";
import type { FileLimits, PictureLimits } from "@melodic-software/message-composer";

import { hasMark, type Mark } from "../core/compose.ts";
import type { Places, RecordCalls, SessionState, ViewCalls, Where } from "../core/contracts.ts";
import type { Comment, Reply } from "../core/generated/feedback-log.ts";
import type { State } from "../core/log.ts";
import type { KnownComment } from "../core/query.ts";
import type { SettingName, Values } from "../core/settings.ts";
import type { Stroke } from "../core/sides.ts";
import type { DocumentSession, UnstoredFile } from "../core/wire.ts";
import type { Files } from "./desk/files.ts";

export interface Tool {
  readonly name: string;
  readonly icon: IconName | OwnIcon;
  readonly title: string;
  readonly help: string;
  readonly hasKeyElsewhere?: true;
  readonly takesClick: boolean;
  readonly makesBox: boolean;
  readonly takesTool?: true;
  draw(stroke: Stroke): string;
  mark(stroke: Stroke, first: Element, host: Element): Mark | undefined;
  begin?(): Mark | undefined;
}

export interface View extends Omit<SessionState, "unsent"> {
  readonly unsent: readonly (Comment | Reply)[];
  readonly state: State;
  readonly comments: ReadonlyMap<string, KnownComment>;
  readonly places: Places;
  readonly isDisconnected: boolean;
}
export interface Draft {
  readonly item: Comment | Reply;
  readonly target?: string;
  readonly where?: Where;
}
export const isAboutPage = ({ item }: Draft): boolean =>
  item.motivation === "commenting" && !hasMark(item);
export interface Drafts {
  now(): Draft | undefined;
  trouble(): string;
  areAtRisk(): boolean;
  begin(draft: Draft): void;
  timesBegun(): number;
  waitFor(what: "mark" | "area" | undefined): void;
  waitsFor(): "mark" | "area" | undefined;
  hasUnsent(): boolean;
  canUndo(): boolean;
  undo(): Promise<void>;
  clearMarks(): void;
  deleteUnsent(): void;
  write(words: string): void;
  revise(item: Comment | Reply): void;
  attach(id: string, file: UnstoredFile & { readonly type: string }): void;
  detach(id: string): void;
  close(): Promise<boolean>;
  dismiss(): void;
  add(): Promise<boolean>;
  areKept(id?: string): Promise<boolean>;
  discard(id: string): Promise<void>;
  send(): Promise<string | undefined>;
  sendAll(sendable: () => readonly string[]): Promise<void>;
  latest<One extends Comment | Reply>(item: One): One;
}
export type PictureKind = "mark" | "area" | "page";
interface PanelCalls extends ViewCalls, RecordCalls, Pick<DocumentSession, "used"> {}
export interface Desk<Call extends keyof PanelCalls = keyof PanelCalls> {
  readonly screen: { wear(address: string): void };
  readonly session: Pick<PanelCalls, Call>;
  readonly drafts: Drafts;
  readonly files: Files;
  addPicture(kind: PictureKind, withMarks: boolean): Promise<void>;
  settings(): Values;
  openThread(comment: string): void;
  focusPanel(): void;
  openWindow(name?: string): void;
  readonly firstTool: Tool["name"];
  explain(error: unknown): string;
  readonly isAnswered: boolean;
  readonly settingsOfNoUse: readonly SettingName[];
  readonly fileLimits: FileLimits | PictureLimits;
  readonly pictureGaps?: string;
}
interface Shown {
  readonly node: HTMLElement;
  show(view: View): void;
}
export interface PanelPart extends Shown {
  readonly place: "header" | "tools" | "body" | "footer";
}
export interface PanelWindow extends Shown {
  readonly place: "window";
  readonly name: string;
  readonly icon: IconName | OwnIcon;
  readonly title: string;
  readonly help: string;
  readonly atFirst: "open" | "closed";
  opened?(): void;
}
export type Contribution = PanelPart | PanelWindow;
export type PanelSlice<Call extends keyof PanelCalls = keyof PanelCalls> = (
  desk: Desk<Call>,
) => Contribution | readonly Contribution[];
export type Slice = PanelSlice | Tool;
