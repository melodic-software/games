import type { DeliveredReply, Item, NewAgentReply, Some } from "./annotation.ts";
import type { NewCallout } from "./callout.ts";
import type { ThemeChange } from "./change-themes.ts";
import type { FilterName, SortingName } from "./comment-list.ts";
import type { Gesture, Mark } from "./compose.ts";
import type { Edit } from "./edit.ts";
import type { FrameHere, Placed } from "./frames.ts";
import type { Callout, FeedbackRequest, LogEvent, Request } from "./generated/feedback-log.ts";
import type { PageStyle } from "./page-colors.ts";
import type { WaitingBatch } from "./query.ts";
import type { Happened, Recent } from "./recent.ts";
import type { Settings } from "./settings.ts";
import type { Box, Size } from "./shapes.ts";
import type { NumberedComment, Stored } from "./stored.ts";

export interface Sharing {
  turn<Result>(act: (news: Stored | undefined) => Promise<Result>): Promise<Result>;
  onNews(hear: () => void): void;
}
export interface Storage {
  readonly sharing?: Sharing;
  load(): Promise<Stored>;
  append(events: readonly LogEvent[]): Promise<void>;
  clearLog(): Promise<void>;
  keep(item: Item): Promise<void>;
  drop(id: string): Promise<void>;
  giveNumber(given: NumberedComment): Promise<void>;
  keepLastRead(comment: string, time: string): Promise<void>;
  keepFile(file: FileToKeep): Promise<void>;
  readFile(id: string, mostBytes?: number): Promise<Uint8Array | undefined>;
  keepOnlyFiles(named: ReadonlySet<string>): Promise<void>;
}
export interface FileToKeep {
  readonly id: string;
  readonly name: string;
  readonly content: AsyncIterable<Uint8Array>;
}

export interface Presence {
  readonly agent?: string;
  readonly isListening: boolean;
  readonly lastHeard?: string;
  readonly step?: { readonly text: string; readonly at: string };
}
export interface SessionState extends Stored {
  readonly presences: readonly Presence[];
  readonly writing?: Edit;
  readonly unsaved: readonly Edit[];
  readonly tool?: string;
  readonly recent: Recent;
  readonly hiddenComments: readonly string[];
  readonly filter: FilterName;
  readonly sorting: SortingName;
  readonly isOutdated: boolean;
  readonly settings: Settings;
}
export type PlaceState = "shown" | "hidden" | "unsure" | "gone";
export type Places = Readonly<Record<string, PlaceState>>;
export interface Where {
  readonly box: Box;
  readonly arrow?: Box;
  readonly number?: Box;
}
export interface FrameMark extends Where {
  readonly mark: Mark;
  readonly gesture: Gesture;
  readonly path: string;
  readonly from: Placed;
  readonly frame?: Size;
}
export interface MovedMark extends Where {
  readonly target: string;
}
export interface FrameStyle {
  readonly frame: FrameHere;
  readonly style: PageStyle;
}
export type Passed =
  | { readonly type: "go-to"; readonly target: string; readonly withoutFlash?: true }
  | { readonly type: "open-comment"; readonly comment: string }
  | { readonly type: "frame-moved" }
  | { readonly type: "style"; readonly shown: FrameStyle };
export type Push =
  | Passed
  | { readonly type: "session-state"; readonly sessionState: SessionState }
  | { readonly type: "event"; readonly event: LogEvent }
  | ({ readonly type: "replaced" } & Omit<Stored, "drafts">)
  | { readonly type: "version"; readonly isOutdated: boolean }
  | { readonly type: "kept"; readonly item: Item }
  | { readonly type: "dropped"; readonly id: string }
  | { readonly type: "numbered"; readonly numbered: NumberedComment }
  | { readonly type: "read"; readonly comment: string; readonly time: string }
  | { readonly type: "presences"; readonly presences: readonly Presence[] }
  | { readonly type: "editor"; readonly writing?: Edit }
  | { readonly type: "places"; readonly places: Places }
  | { readonly type: "tool"; readonly tool?: string }
  | { readonly type: "happened"; readonly happened: Happened }
  | { readonly type: "hidden"; readonly hiddenComments: readonly string[] }
  | { readonly type: "filter"; readonly filter: FilterName }
  | { readonly type: "sorting"; readonly sorting: SortingName }
  | { readonly type: "mark"; readonly made: FrameMark }
  | { readonly type: "moved"; readonly moved: MovedMark }
  | { readonly type: "settings"; readonly settings: Settings };

interface PageCalls {
  passMark(made: FrameMark): void;
  passMoved(moved: MovedMark): void;
  passPlaces(places: Places): void;
  isRecorded(name: Happened["name"]): boolean;
  tellHappened(happened: Happened): void;
}
export interface WriteCalls {
  setWriting(writing: Edit | undefined): void;
  setUnsaved(unsaved: readonly Edit[]): void;
  keep(edit: Edit<Item>): Promise<void>;
  drop(edit: Edit<Item>): Promise<void>;
  keepFile(file: FileToKeep): Promise<void>;
  send(ids: readonly string[]): Promise<void>;
}
export interface ViewCalls {
  useTool(tool: string | undefined): void;
  pass(push: Passed): void;
  hide(comments: readonly string[]): void;
  filter(filter: FilterName): void;
  sort(sorting: SortingName): void;
  markRead(comment: string, time: string): Promise<void>;
  set(name: string, value: unknown): Promise<string | undefined>;
  changeThemes(change: ThemeChange): Promise<string | undefined>;
}
export interface RecordCalls {
  withdraw(id: string): Promise<void>;
  clear(): Promise<void>;
}
export interface HostCalls {
  open(hear: (push: Push) => void, signal: AbortSignal): void;
  loaded(): void;
  readFile(id: string): Promise<Uint8Array | undefined>;
}
export interface PersonSession extends PageCalls, WriteCalls, ViewCalls, RecordCalls, HostCalls {}

/** "events" are all there are, "event" is one more, and "agents" are all that were here. */
export interface Seen {
  readonly events?: readonly LogEvent[];
  readonly event?: LogEvent;
  readonly agents?: readonly Presence[];
}
export type Heard =
  | { readonly type: "batches"; readonly batches: Some<WaitingBatch> }
  | { readonly type: "replaced" }
  | { readonly type: "stopped" };
export interface AgentSession {
  opens(): void;
  read(): Promise<
    Omit<Stored, "drafts" | "lastRead"> & {
      readonly draftCount: number;
      readonly draftsSince?: string;
      readonly isEditorOpen: boolean;
      readonly places: Places;
    }
  >;
  listen(signal: AbortSignal): Promise<Heard>;
  waiting(): readonly WaitingBatch[];
  acknowledge(batch: string): Promise<void>;
  tellProgress(text: string): Promise<void>;
  reply(replies: Some<NewAgentReply>): Promise<void>;
  takeReply(reply: DeliveredReply): Promise<void>;
  request(page: string, request: FeedbackRequest): Promise<Request>;
  withdraw(request: string): Promise<void>;
  showCallouts(page: string, callouts: readonly NewCallout[]): Promise<readonly Callout[]>;
  tellNewVersion(): void;
  import(events: readonly LogEvent[]): Promise<number>;
  clear(): Promise<void>;
}
