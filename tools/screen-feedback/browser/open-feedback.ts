import type { MovedMark, Places, Push, SessionState } from "../core/contracts.ts";
import { emptyState, merge, type State } from "../core/log.ts";
import type { PageStyle } from "../core/page-colors.ts";
import { knownComments } from "../core/query.ts";
import { shownAfter } from "../core/session-state.ts";
import { type Values, valuesAtStart } from "../core/settings.ts";
import {
  type FramesAround,
  type LeftBehind,
  type Names,
  nameOfTool,
  type ToolInPage,
} from "../core/wire.ts";
import { openDesk } from "./desk/desk.ts";
import { openHost } from "./desk/host.ts";
import { keepFocus } from "./desk/keep-focus.ts";
import { openPictures } from "./desk/pictures.ts";
import { openTheme } from "./desk/theme.ts";
import { buildWall, isStanding, openDoor } from "./desk/wall.ts";
import { frameOfEditor, frameTo, marksIn } from "./marks-here.ts";
import { pageWorld } from "./places/page-world.ts";
import { sessionOverDriver } from "./sessions/over-driver.ts";
import type { PanelSlice, Tool, View } from "./slice.ts";
import { arrow } from "./slices/arrow/arrow.ts";
import { ellipse } from "./slices/ellipse/ellipse.ts";
import { history } from "./slices/history/history.ts";
import { marks as marksKey } from "./slices/marks/marks.ts";
import { pen } from "./slices/pen/pen.ts";
import { point } from "./slices/point/point.ts";
import { presence } from "./slices/presence/presence.ts";
import { send } from "./slices/send/send.ts";
import { settings } from "./slices/settings/settings.ts";
import { takeBack } from "./slices/take-back/take-back.ts";
import { thread } from "./slices/thread/thread.ts";
import { version } from "./slices/version/version.ts";
import { write } from "./slices/write/write.ts";
import { describeDrawing, describeFrame } from "./surface/describe.ts";
import { markLayer } from "./surface/draw-marks.ts";
import { openHiding } from "./surface/hide.ts";
import { passMark } from "./surface/pass-mark.ts";
import { openPointer } from "./surface/pointer.ts";
import { openFinder } from "./surface/resolve.ts";
import { toolKey } from "./tool-key.ts";

declare const NAMES: Names;
declare const VERSION: number;

const tools: readonly Tool[] = [point, ellipse, arrow, pen];
const slices: readonly PanelSlice[] = [
  presence,
  ...tools.map(toolKey),
  marksKey,
  takeBack,
  settings,
  version,
  write,
  thread,
  history,
  send,
];
const isOutermost = window === top;
const begunIn = document;
const isHere = (): boolean => document === begunIn;

function start(before: LeftBehind | undefined): void {
  const over = new AbortController();
  try {
    stand(before, over);
  } catch (error) {
    if (!Reflect.has(globalThis, nameOfTool)) {
      over.abort();
      introduce({
        leave: () => before,
        describeFrame,
        isHere,
        contentOf: () => undefined,
        ...openHiding(new AbortController().signal),
      });
    }
    throw error;
  }
}
const introduce = (value: ToolInPage): unknown =>
  Object.defineProperty(globalThis, nameOfTool, { configurable: true, value });

function stand(before: LeftBehind | undefined, over: AbortController): void {
  const { signal } = over;
  const hiding = openHiding(signal);
  const door = openDoor();
  const session = sessionOverDriver(NAMES, {
    version: VERSION,
    isLate: door.isLate,
    connected,
    framed,
  });
  const holdWorld = pageWorld(NAMES.world);
  const host = openHost(signal, removed);
  const finder = openFinder();
  const pointing = openPointer({
    host: host.host,
    finder,
    session,
    tools,
    commentAt: (point) => marks.commentAt(point),
    signal,
  });
  const marks = markLayer({
    host: host.host,
    finder,
    tell: session.passPlaces,
    changed: ({ id, drawing }) =>
      passMark(
        { host: host.host, finder, session },
        { target: { ...describeDrawing(drawing, host.host), id } },
        { isChange: true },
      ),
    moved: isOutermost ? moveEditor : latestOnly(passMoved),
    frameMoved: session.passFrameMoved,
    opened: session.openComment,
  });
  const pictures = openPictures({ session, host: host.host, signal });
  let known: Known | undefined;
  let view: View | undefined;
  let places: Places = {};
  let frames: FramesAround | undefined;
  let isLost = false;
  let left = before;
  let hasShown = false;
  let theme: ReturnType<typeof openTheme> | undefined;
  let style: PageStyle | undefined;

  const desk = isOutermost ? openDesk({ ...host, session, pictures, finder, slices }) : undefined;
  host.root.append(marks.handles.node);
  function takesFirst(event: KeyboardEvent): boolean {
    pointing.noteKey(event);
    return marks.handles.noteKey(event);
  }
  const letsGo = (event: Event): boolean => pointing.takes(event) || (desk?.letsGo(event) ?? false);
  const { isLeaving } = buildWall({
    ...host,
    door,
    takesFirst,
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
        focus.letGo();
      }
      session.useTool(isOn ? undefined : point.name);
    }
    return true;
  }
  function takesKey(event: KeyboardEvent): boolean {
    const { ctrlKey, metaKey, altKey, key } = event;
    const isOn = view?.tool !== undefined;
    if (isOn && desk?.undoesByKey(event)) {
      return true;
    }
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
      desk.drafts.dismiss();
    } else {
      session.useTool(undefined);
    }
  }

  for (const type of ["dragover", "drop"]) {
    host.root.addEventListener(type, (event) => {
      if ((event as DragEvent).dataTransfer?.types.includes("Files")) {
        event.preventDefault();
      }
    });
  }
  host.root.prepend(...pointing.nodes, marks.node);
  host.root.addEventListener("keydown", (event) => {
    const isOpen = view?.tool !== undefined || desk?.drafts.now() !== undefined;
    if ((event as KeyboardEvent).key === "Escape" && isOpen) {
      closeInnermost();
    }
  });

  function show(): void {
    if (!known || signal.aborted) {
      return;
    }
    const { sessionState, state } = known;
    const isFirst = view === undefined;
    const isHeld = view !== undefined && isBusy(view);
    const { tool: active, ...others } = sessionState;
    const comments = knownComments({ state, ...others });
    const shown = { ...others, state, comments, places, isLost };
    view = { ...shown, ...(active !== undefined && !isLost && { tool: active }) };
    if (isBusy(view) !== isHeld) {
      holdWorld(isBusy(view));
    }
    theme?.set(view.settings.now);
    pointing.show(view);
    marks.node.classList.toggle("marking", view.tool !== undefined);
    desk?.show(view);
    if (isFirst) {
      desk?.resume(view, left);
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
      case "open-comment":
        desk?.openThread(push.comment);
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
      start(leave());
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
      void host.loadLetters();
    }
    session.open(hear, signal);
    navigation.addEventListener("currententrychange", show, { signal });
  }
  function leave(): LeftBehind | undefined {
    const last = hasShown && desk ? desk.drafts.leftBehind() : left;
    Reflect.deleteProperty(globalThis, nameOfTool);
    holdWorld(false);
    if (view) {
      pointing.show({});
    }
    marks.stop();
    desk?.stop();
    host.close();
    over.abort();
    return last;
  }

  introduce({
    leave,
    describeFrame,
    isHere,
    contentOf: session.contentOf,
    ...hiding,
  });
  if (document.readyState === "loading" && left === undefined) {
    addEventListener("DOMContentLoaded", begin, { once: true, signal });
  } else {
    begin();
  }
}

const isShortcut = ({ altKey, shiftKey, code }: KeyboardEvent, { shortcut }: Values): boolean =>
  altKey && shiftKey && code === `Key${shortcut.at(-1)}`;

interface Known {
  readonly sessionState: SessionState;
  readonly state: State;
}
const knownAfter = (
  { sessionState, state }: Known,
  push: Exclude<Push, { type: "session-state" }>,
): Known => ({
  sessionState: shownAfter(sessionState, push),
  state: stateAfter(state, push),
});
function stateAfter(state: State, push: Push): State {
  switch (push.type) {
    case "fact":
      return merge(state, [push.fact]);
    case "replaced":
      return merge(emptyState, push.facts);
    default:
      return state;
  }
}

function latestOnly<Value>(pass: (value: Value) => Promise<void>): (value: Value) => void {
  let next: { readonly value: Value } | undefined;
  let isPassing = false;
  async function passAll(): Promise<void> {
    isPassing = true;
    for (let now = next; now; now = next) {
      next = undefined;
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

start((Reflect.get(globalThis, nameOfTool) as ToolInPage | undefined)?.leave());
