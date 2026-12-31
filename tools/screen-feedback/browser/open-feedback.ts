import { loadLetters, partStyles } from "@melodic-software/design-system";
import type { FileLimits, PictureLimits } from "@melodic-software/message-composer";

import type { MovedMark, Places, Push, SessionState } from "../core/contracts.ts";
import { emptyState, merge, type State } from "../core/log.ts";
import type { PageStyle } from "../core/page-colors.ts";
import { knownComments } from "../core/query.ts";
import { shownAfter } from "../core/session-state.ts";
import { valuesAtStart } from "../core/settings.ts";
import {
  type DocumentSession,
  type FramesAround,
  type LeftBehind,
  nameOfTool,
  type ToolInPage,
} from "../core/wire.ts";
import { openDesk } from "./desk/desk.ts";
import { bytesOf, openHost } from "./desk/host.ts";
import { keepFocus } from "./desk/keep-focus.ts";
import { openPictures } from "./desk/pictures.ts";
import { openTheme } from "./desk/theme.ts";
import { buildWall, isStanding, openDoor } from "./desk/wall.ts";
import { frameOfEditor, frameTo, marksIn } from "./marks-here.ts";
import type { PictureWanted } from "./picture/page-picture.ts";
import { isShortcut } from "./shortcut.ts";
import type { PanelSlice, Tool, View } from "./slice.ts";
import { arrow } from "./slices/arrow/arrow.ts";
import { pen } from "./slices/pen/pen.ts";
import { point } from "./slices/point/point.ts";
import { send } from "./slices/send/send.ts";
import { settings } from "./slices/settings/settings.ts";
import { thread } from "./slices/thread/thread.ts";
import { write } from "./slices/write/write.ts";
import { describeFrame } from "./surface/describe.ts";
import { markLayer } from "./surface/draw-marks.ts";
import { openHiding } from "./surface/hide.ts";
import { openPointer } from "./surface/pointer.ts";
import { openFinder } from "./surface/resolve.ts";
import { toolKey } from "./tool-key.ts";

/** What a session may tell the tool besides what it pushes. */
export interface Around {
  /** The page was there before the tool. */
  readonly isLate: boolean;
  readonly connected: (isConnected: boolean) => void;
  readonly framed: (scope: FramesAround) => void;
}
/** A page asks it for more than a session does: it also takes the pictures. */
export interface SessionOfPage extends DocumentSession {
  takePicture(wanted: Omit<PictureWanted, "wasPassword">): Promise<Blob>;
  /** Where a program fetches the files by itself. */
  readonly contentOf?: ToolInPage["contentOf"];
}
/** What differs between the ways in which the tool comes to a page. */
export interface Ways {
  session(around: Around): SessionOfPage;
  /** Stops the world of the page, and lets it go on. */
  holdWorld(isHeld: boolean): void;
  /** Says in the head of the panel how it stands with whoever reads the comments. */
  readonly reader: PanelSlice;
  /** Whether whoever reads them can answer here. */
  readonly isAnswered: boolean;
  /** Whether a frame is marked from outside, as one picture, because no tool is in it. */
  readonly marksFrames: boolean;
  /** What whoever reads the comments takes besides words. */
  readonly files: FileLimits | PictureLimits;
  /** What a picture of the page cannot show here. */
  readonly pictureGaps?: string;
  /** Somebody has just pressed a key for the tool, so the focus goes on in it. */
  readonly takesFocus?: boolean;
}

const look = {
  name: "tool",
  parts: partStyles,
  own: new URL("./desk/desk.css", import.meta.url),
} as const;
const tools: readonly Tool[] = [point, arrow, pen];
const slicesWith = (reader: PanelSlice): readonly PanelSlice[] => [
  reader,
  ...tools.map(toolKey),
  settings,
  write,
  thread,
  send,
];
const isOutermost = window === top;
const hiding = openHiding();
const begunIn = document;
const isHere = (): boolean => document === begunIn;

/** Puts the tool on this page, in place of one that is there already. */
export function openFeedback(ways: Ways): void {
  // Why: a program that was stopped could not take its tool with it, nor get what was written last.
  start(ways, (Reflect.get(globalThis, nameOfTool) as ToolInPage | undefined)?.leave());
}
function start(ways: Ways, before: LeftBehind | undefined): void {
  const over = new AbortController();
  try {
    stand(ways, before, over);
  } catch (error) {
    if (!Reflect.has(globalThis, nameOfTool)) {
      over.abort();
      introduce({
        leave: () => before,
        describeFrame,
        isHere,
        contentOf: () => undefined,
        ...hiding,
      });
    }
    throw error;
  }
}
const introduce = (value: ToolInPage): unknown =>
  Object.defineProperty(globalThis, nameOfTool, { configurable: true, value });

function stand(ways: Ways, before: LeftBehind | undefined, over: AbortController): void {
  const { signal } = over;
  const door = openDoor();
  const session = ways.session({ isLate: door.isLate, connected, framed });
  const { holdWorld, marksFrames } = ways;
  const slices = slicesWith(ways.reader);
  const host = openHost(look, signal, removed);
  const finder = openFinder();
  const pointing = openPointer({
    host: host.host,
    finder,
    session,
    tools,
    marksFrames,
    signal,
  });
  const marks = markLayer({
    host: host.host,
    finder,
    tell: session.passPlaces,
    moved: isOutermost ? moveEditor : latestOnly(passMoved),
    frameMoved: session.passFrameMoved,
  });
  const pictures = openPictures({
    takePicture: (withMarks) => session.takePicture({ root: host.root, withMarks }),
    isAutomatic: () => (view?.settings.now ?? valuesAtStart).screenshots === "automatic",
    host: host.host,
    signal,
  });
  let known: Known | undefined;
  let view: View | undefined;
  let places: Places = {};
  let frames: FramesAround | undefined;
  let isLost = false;
  let left = before;
  let hasShown = false;
  let theme: ReturnType<typeof openTheme> | undefined;
  let style: PageStyle | undefined;

  const desk = isOutermost
    ? openDesk({ ...ways, ...host, session, pictures, finder, slices })
    : undefined;
  const letsGo = (event: Event): boolean =>
    pointing.isDrawing(event) || (desk?.letsGo(event) ?? false);
  const { isLeaving } = buildWall({
    ...host,
    door,
    takesShortcut,
    takesKey,
    takesPointer,
    letsGo,
    signal,
  });
  const focus = keepFocus({
    root: host.root,
    isLeaving,
    isWriting: () => desk?.drafts.now() !== undefined,
  });

  function takesShortcut(event: KeyboardEvent): boolean {
    if (!isShortcut(event, view?.settings.now ?? valuesAtStart)) {
      return false;
    }
    event.preventDefault();
    if (!event.repeat) {
      const isOn = view?.tool !== undefined;
      if (!isOn) {
        // Why: from here on the arrows move the mark, so they must not stay with the field.
        focus.letGo();
      }
      session.useTool(isOn ? undefined : point.name);
    }
    return true;
  }
  function takesKey(event: KeyboardEvent): boolean {
    const { ctrlKey, metaKey, altKey, key } = event;
    const isOn = view?.tool !== undefined;
    if (!isOn || ctrlKey || metaKey || altKey || key === "Tab" || /^F\d+$/.test(key)) {
      return false;
    }
    event.preventDefault();
    if (key === "Escape") {
      closeInnermost();
    } else {
      pointing.press(event);
    }
    return true;
  }
  function takesPointer(event: Event): boolean {
    const isOn = view?.tool !== undefined;
    if (isOn) {
      pointing.follow(event);
    }
    return isOn;
  }
  function closeInnermost(): void {
    if (pointing.giveUp()) {
      return;
    }
    if (desk?.drafts.waitsFor()) {
      desk.stopWaiting();
    } else if (desk?.drafts.now()) {
      void desk.drafts.close();
    } else {
      session.useTool(undefined);
    }
  }

  // Why: a file that misses its field must not take the place of the page.
  for (const type of ["dragover", "drop"]) {
    host.root.addEventListener(type, (event) => {
      if ((event as DragEvent).dataTransfer?.types.includes("Files")) {
        event.preventDefault();
      }
    });
  }
  host.root.prepend(...pointing.nodes, marks.node);
  host.root.addEventListener("keydown", (event) => {
    if ((event as KeyboardEvent).key === "Escape" && view?.tool !== undefined) {
      closeInnermost();
    }
  });

  function show(): void {
    // Why: a request of a tool that has left can still run out of time.
    if (!known || signal.aborted) {
      return;
    }
    const { sessionState, state } = known;
    const isFirst = view === undefined;
    const isHeld = view !== undefined && isBusy(view);
    const { tool: active, numberedComments, ...others } = sessionState;
    const comments = knownComments({ state, unsent: sessionState.unsent, numberedComments });
    const shown = { ...others, state, comments, places, isLost };
    view = { ...shown, ...(active !== undefined && !isLost && { tool: active }) };
    if (isBusy(view) !== isHeld) {
      holdWorld(isBusy(view));
    }
    theme?.set(view.settings.now);
    pointing.show(view);
    desk?.show(view);
    if (isFirst) {
      desk?.resume(view, left);
      if (ways.takesFocus && before === undefined) {
        desk?.focus();
      }
    }
    drawMarks();
    hasShown = true;
  }
  function drawMarks(): void {
    if (view && (isOutermost || frames !== undefined)) {
      marks.show(marksIn(frames, view), frameOfEditor(frames, view));
    }
  }
  function moveEditor(all: readonly MovedMark[]): void {
    for (const one of all) {
      desk?.moved(one);
    }
  }
  async function passMoved(all: readonly MovedMark[]): Promise<void> {
    await Promise.all(all.map((one) => session.passMoved({ ...one, windowWidth: innerWidth })));
  }
  function goTo(target: string): void {
    void marks.goTo(target);
    const targets = [...(view?.comments.values() ?? [])].flatMap(({ comment }) => comment.target);
    const marked = targets.find(({ id }) => id === target);
    const frame = marked && frameTo(marked, frames);
    frame?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }
  function connected(isConnected: boolean): void {
    if (isConnected === isLost) {
      isLost = !isConnected;
      show();
    }
  }
  function framed(scope: FramesAround): void {
    frames = scope;
    drawMarks();
    passStyle();
  }
  function passStyle(): void {
    const [frame, ...others] = frames ?? [];
    if (style && frame && others.length === 0) {
      session.passStyle({ frame, style });
    }
  }

  function hear(push: Push): void {
    switch (push.type) {
      case "mark":
        desk?.mark(push.made);
        return;
      case "moved":
        desk?.moved(push.moved);
        return;
      case "frame-moved":
        marks.tellMovedAgain();
        return;
      case "go-to":
        goTo(push.target);
        return;
      case "style":
        theme?.hearFrame(push.shown);
        return;
      case "session-state":
        known = {
          sessionState: push.sessionState,
          state: merge(emptyState, push.sessionState.facts),
        };
        break;
      case "places":
        places = { ...places, ...push.places };
        break;
      default:
        known &&= knownAfter(known, push);
    }
    show();
  }

  function removed(): void {
    if (isStanding(door)) {
      host.raise();
    } else {
      start(ways, leave());
    }
  }
  function begin(): void {
    left ??= { unsaved: [], unstored: new Map() };
    host.open();
    theme = openTheme({
      ...host,
      sheet: host.theme,
      levers: valuesAtStart,
      read(next) {
        if (!isOutermost && JSON.stringify(next) !== JSON.stringify(style)) {
          style = next;
          passStyle();
        }
      },
      signal,
    });
    if (isOutermost) {
      void loadLetters(({ href }) => bytesOf(href));
    }
    session.open(hear, signal);
    hearOtherPage(show, signal);
  }
  function leave(): LeftBehind | undefined {
    // Why: a tool that has shown nothing yet still holds what the one before it left.
    const last = hasShown && desk ? desk.drafts.leftBehind() : left;
    Reflect.deleteProperty(globalThis, nameOfTool);
    holdWorld(false);
    if (view) {
      pointing.show({});
    }
    marks.stop();
    desk?.stop();
    host.close();
    // Why: the focus leaves with the panel, and the wall has to be there for that.
    over.abort();
    return last;
  }

  introduce({
    leave,
    describeFrame,
    isHere,
    contentOf: session.contentOf ?? (() => undefined),
    ...hiding,
  });
  // Why: a page that writes itself anew may never say that it is loaded.
  if (document.readyState === "loading" && left === undefined) {
    addEventListener("DOMContentLoaded", begin, { once: true, signal });
  } else {
    begin();
  }
}

function hearOtherPage(act: () => void, signal: AbortSignal): void {
  // Why: an older browser says nothing of a page that a script goes to. It is seen with the next thing that happens in the tool.
  const { navigation: known } = globalThis as { readonly navigation?: Navigation };
  if (known) {
    known.addEventListener("currententrychange", act, { signal });
  } else {
    addEventListener("popstate", act, { signal });
    addEventListener("hashchange", act, { signal });
  }
}

interface Known {
  readonly sessionState: SessionState;
  readonly state: State;
}
const knownAfter = (
  { sessionState, state }: Known,
  push: Exclude<Push, { type: "session-state" }>,
): Known => ({
  sessionState: shownAfter(sessionState, push),
  state: push.type === "fact" ? merge(state, [push.fact]) : state,
});

function latestOnly<Value>(pass: (value: Value) => Promise<void>): (value: Value) => void {
  let next: { readonly value: Value } | undefined;
  let isPassing = false;
  async function passAll(): Promise<void> {
    isPassing = true;
    for (let now = next; now; now = next) {
      next = undefined;
      // Why: a mark that did not arrive is told again when it moves.
      await pass(now.value).catch(() => undefined);
    }
    isPassing = false;
  }
  return (value) => {
    next = { value };
    if (!isPassing) {
      void passAll();
    }
  };
}

const isBusy = ({ tool: active, writing, isLost }: View): boolean =>
  !isLost && (active !== undefined || writing !== undefined);
