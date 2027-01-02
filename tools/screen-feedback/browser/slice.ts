import type {
  Anchor,
  IconName,
  MenuRow,
  NoticeAction,
  OwnIcon,
} from "@melodic-software/design-system";
import type { FileLimits, PictureLimits } from "@melodic-software/message-composer";

import type { LookValues } from "../core/built-in.ts";
import type { CommentKinds } from "../core/comment-kinds.ts";
import type { Mark } from "../core/compose.ts";
import type {
  MovedMark,
  Places,
  RecordCalls,
  SessionState,
  ViewCalls,
  Where,
} from "../core/contracts.ts";
import type { Form } from "../core/docking.ts";
import type { Edit } from "../core/edit.ts";
import type { Attachment } from "../core/files.ts";
import type { FramesAround } from "../core/frames.ts";
import type { Callout, Comment, Reply, Response } from "../core/generated/feedback-log.ts";
import type { State } from "../core/log.ts";
import type { KnownComment } from "../core/query.ts";
import type { WrittenPlace } from "../core/selectors.ts";
import type { SettingName, Values } from "../core/settings.ts";
import type { Box } from "../core/shapes.ts";
import type { Stroke } from "../core/sides.ts";
import type { PageSeen } from "../core/theme-colors.ts";
import type { DocumentSession, UnstoredFile } from "../core/wire.ts";
import type { AdapterHere } from "./adapters/hear-adapter.ts";
import type { Files } from "./desk/files.ts";
import type { Mark as MarkOnPage } from "./surface/draw-marks.ts";
import type { PageTrial } from "./surface/page-trial.ts";

export interface ToolGroup {
  readonly title: string;
  readonly others: string;
}
export interface Tool {
  readonly name: string;
  readonly icon: IconName | OwnIcon;
  readonly title: string;
  readonly help: string;
  readonly letter?: string;
  readonly group?: ToolGroup;
  readonly hasKeyElsewhere?: true;
  readonly takesClick: boolean;
  readonly makesBox: boolean;
  readonly takesTool?: true;
  readonly inPageMenu?: Pick<MenuRow, "words" | "help">;
  draw(stroke: Stroke): string;
  mark(stroke: Stroke, first: Element, host: Element): Mark | undefined;
  begin?(): Mark | undefined;
}

export type Connection = "connected" | "reconnecting" | "disconnected";
export interface View extends Omit<SessionState, "drafts"> {
  readonly drafts: readonly (Comment | Reply)[];
  readonly draftResponses: readonly Response[];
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
  begin(draft: Draft): void;
  timesBegun(): number;
  waitFor(what: "mark" | "area" | undefined): void;
  waitsFor(): "mark" | "area" | undefined;
  isDraft(): boolean;
  isBeingSent(id: string): boolean;
  canUndo(): boolean;
  undo(): Promise<void>;
  canRedo(): boolean;
  redo(): Promise<void>;
  clearMarks(): void;
  deleteMark(id: string, target: string): void;
  deleteDraft(id?: string): void;
  /** What was deleted last, as long as Undo brings back just this. */
  lastDeletion(): object | undefined;
  write(words: string): void;
  revise(item: Comment | Reply): void;
  attach(id: string, file: UnstoredFile & { readonly type: string }): void;
  detach(id: string): void;
  close(): Promise<boolean>;
  dismiss(): void;
  add(): Promise<boolean>;
  areKept(id?: string): Promise<boolean>;
  discard(id: string): Promise<void>;
  send(id?: string): Promise<string | undefined>;
  sendAll(sendable: () => readonly string[]): Promise<void>;
  latest<One extends Comment | Reply>(item: One): One;
}
interface ResponsesHere {
  hold(edit: Edit<Response>): void;
  release(id: string): void;
}
export type PictureKind = "mark" | "area" | "page";
interface PanelCalls
  extends ViewCalls,
    RecordCalls,
    Pick<DocumentSession, "used" | "keep" | "drop"> {}
export interface Pointed extends WrittenPlace {
  readonly label?: string;
}
type PageHere = Omit<
  AdapterHere,
  "pause" | "objects" | "readState" | "screenshot" | "onChange" | "connect"
>;
export interface Desk<Call extends keyof PanelCalls = keyof PanelCalls> {
  readonly screen: { wear(url: string): void };
  readonly session: Pick<PanelCalls, Call>;
  readonly page: PageHere;
  readonly drafts: Drafts;
  readonly responses: ResponsesHere;
  areWordsAtRisk(): boolean;
  warnOfLoss(isAtRisk: boolean): void;
  readonly files: Files;
  viewFiles(files: readonly Attachment[], first: number): void;
  addPicture(kind: PictureKind, withMarks: boolean): Promise<void>;
  settings(): Values;
  keepSetting(name: string, value: unknown): void;
  tellTrouble(words: string, at?: HTMLElement): void;
  tellDone(words: string, anchor: Anchor, action?: NoticeAction): void;
  openThread(comment: string): void;
  edit(comment: string): void;
  listed(comments: readonly KnownComment[]): void;
  focusPanel(): void;
  letFocusGo(): void;
  openWindow(name?: string): void;
  panelForm(): Form;
  resizePanel(across: number, down: number): void;
  expand(): void;
  standSmall(form: SmallForm | undefined): void;
  pointAt(place: Pointed | undefined): void;
  offerCommentKinds(kinds: CommentKinds | undefined): void;
  offerTools(names: readonly Tool["name"][] | undefined): void;
  toolsToMarkWith(): readonly Tool[];
  explain(error: unknown): string;
  pageSeen(): PageSeen;
  readonly pageTrial: PageTrial;
  tryOn(look: LookValues | undefined): void;
  readonly hasReplies: boolean;
  readonly hasRepository: boolean;
  readonly settingsInUse: readonly SettingName[];
  readonly fileLimits: FileLimits | PictureLimits;
  readonly pictureGaps?: string;
}
interface Shown {
  readonly node: HTMLElement;
  show(view: View): void;
}
export interface PanelPart extends Shown {
  readonly place: "header" | "front" | "tools" | "title" | "first" | "body" | "footer";
  readonly tools?: readonly Tool["name"][];
  prefer?(tools: readonly Tool["name"][]): void;
}
export type SmallForm = "closed" | "field" | "open";
export interface PanelWindow extends Shown {
  readonly place: "window";
  readonly name: string;
  readonly icon: IconName | OwnIcon;
  readonly title: string;
  readonly help: string;
  readonly letter?: string;
  readonly atFirst: "open" | "closed";
  readonly hasKeyElsewhere?: string;
  readonly size?: number;
  readonly atHead?: readonly HTMLElement[];
  readonly head?: { readonly handle: HTMLElement; readonly keys: HTMLElement };
  isOffered?(): boolean;
  count?(): number;
  opened?(): void;
}
export type Contribution = PanelPart | PanelWindow;
export interface ContextThing {
  readonly about: "mark" | "comment" | "callout" | "page";
  readonly id: string;
  /** The mark that was clicked, where its comment has several. */
  readonly target?: string;
  /** The comments of the other marks at the same point. */
  readonly others?: readonly string[];
}
/** One action. It alone decides where it applies: no row where it would change nothing now. */
export interface ContextAction {
  readonly place: "context-menu";
  readonly about: readonly ContextThing["about"][];
  readonly section: "open" | "change" | "remove";
  nameOf?(thing: ContextThing, view: View): string | undefined;
  rowsOn(thing: ContextThing, view: View, anchor: Anchor): readonly MenuRow[];
}
export interface ConversationKey {
  readonly place: "conversation";
  readonly node: HTMLElement;
  show(comment: string, view: View): void;
}
export type Part = Contribution | ContextAction | ConversationKey;
export interface PanelSlice<Call extends keyof PanelCalls = keyof PanelCalls> {
  (desk: Desk<Call>): Contribution | readonly Part[];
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
  boxes(): readonly Box[];
  under(boxes: readonly Box[]): readonly string[];
  open(callout: string): void;
}
interface ShownCallouts extends CalloutsOnPage {
  readonly node: HTMLElement;
  readonly contextActions: readonly ContextAction[];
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
  readonly windows: () => readonly HTMLElement[];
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
