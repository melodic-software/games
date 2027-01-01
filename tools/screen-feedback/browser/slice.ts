import type { IconName, OwnIcon } from "@melodic-software/design-system";
import type { FileLimits, PictureLimits } from "@melodic-software/message-composer";

import type { Mark } from "../core/compose.ts";
import type {
  MovedMark,
  Places,
  RecordCalls,
  SessionState,
  ViewCalls,
  Where,
} from "../core/contracts.ts";
import type { Attachment } from "../core/files.ts";
import type { FramesAround } from "../core/frames.ts";
import type { Callout, Comment, Reply } from "../core/generated/feedback-log.ts";
import type { State } from "../core/log.ts";
import type { KnownComment } from "../core/query.ts";
import type { SettingName, Values } from "../core/settings.ts";
import type { Box } from "../core/shapes.ts";
import type { Stroke } from "../core/sides.ts";
import type { DocumentSession, UnstoredFile } from "../core/wire.ts";
import type { Files } from "./desk/files.ts";
import type { Mark as MarkOnPage } from "./surface/draw-marks.ts";

export interface ToolGroup {
  readonly title: string;
  readonly others: string;
}
export interface Tool {
  readonly name: string;
  readonly icon: IconName | OwnIcon;
  readonly title: string;
  readonly help: string;
  readonly group?: ToolGroup;
  readonly hasKeyElsewhere?: true;
  readonly takesClick: boolean;
  readonly makesBox: boolean;
  readonly takesTool?: true;
  draw(stroke: Stroke): string;
  mark(stroke: Stroke, first: Element, host: Element): Mark | undefined;
  begin?(): Mark | undefined;
}

export type Connection = "connected" | "connecting" | "lost";
export interface View extends SessionState {
  readonly state: State;
  readonly comments: ReadonlyMap<string, KnownComment>;
  readonly places: Places;
  readonly connection: Connection;
}
export interface Draft {
  readonly item: Comment | Reply;
  readonly target?: string;
  readonly where?: Where;
}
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
  readonly screen: { wear(url: string): void };
  readonly session: Pick<PanelCalls, Call>;
  readonly drafts: Drafts;
  readonly files: Files;
  viewFiles(files: readonly Attachment[], first: number): void;
  addPicture(kind: PictureKind, withMarks: boolean): Promise<void>;
  settings(): Values;
  openThread(comment: string): void;
  listed(comments: readonly KnownComment[]): void;
  focusPanel(): void;
  letFocusGo(): void;
  openWindow(name?: string): void;
  firstTool(): Tool["name"] | undefined;
  explain(error: unknown): string;
  readonly hasReplies: boolean;
  readonly settingsInUse: readonly SettingName[];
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
  readonly share?: number;
  readonly atHead?: readonly HTMLElement[];
  readonly head?: { readonly handle: HTMLElement; readonly keys: HTMLElement };
  count?(): number;
  opened?(): void;
}
export type Contribution = PanelPart | PanelWindow;
export interface PanelSlice<Call extends keyof PanelCalls = keyof PanelCalls> {
  (desk: Desk<Call>): Contribution | readonly Contribution[];
  readonly settings?: readonly SettingName[];
  readonly inside?: readonly PanelSlice[];
}

export interface Answering {
  readonly target: Mark["target"];
  readonly where?: Where;
}
export interface CalloutsOnPage {
  answerTo(callout: Callout): Answering;
  calloutAt(element: Element): Callout | undefined;
  nodeOf(callout: string): HTMLElement | undefined;
  under(boxes: readonly Box[]): readonly string[];
  open(callout: string): void;
}
interface ShownCallouts extends CalloutsOnPage {
  readonly node: HTMLElement;
  show(view: View, isNews: boolean): void;
  heard(places: Places): void;
  moved(all: readonly MovedMark[]): void;
  numbered(numbers: readonly Box[]): void;
  changed(): void;
  stop(): void;
}
export interface AroundCallouts extends Pick<Desk, "screen"> {
  readonly host: HTMLElement;
  readonly panel: HTMLElement;
  readonly editor: HTMLElement;
  readonly comment: (answering: Required<Answering>) => void;
  readonly goTo: (target: string) => void;
  readonly moved: () => void;
}
export interface CalloutSlice {
  readonly settings?: readonly SettingName[];
  marksOf(view: View, frames: FramesAround | undefined): readonly MarkOnPage[];
  openCallouts(around: AroundCallouts): ShownCallouts;
}
export type Slice = PanelSlice | Tool | CalloutSlice;
