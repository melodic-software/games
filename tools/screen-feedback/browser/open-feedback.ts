import type { MovedMark, Places, Push, Snapshot } from "../core/contracts.ts";
import { emptyState, merge, type State } from "../core/log.ts";
import type { PageStyle } from "../core/page-colors.ts";
import { knownComments } from "../core/query.ts";
import { type Values, valuesAtStart } from "../core/settings.ts";
import { shownAfter } from "../core/snapshot.ts";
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
import { openStepAside } from "./desk/step-aside.ts";
import { openTheme } from "./desk/theme.ts";
import { buildWall, isStanding, openDoor } from "./desk/wall.ts";
import { frameOfEditor, frameTo, marksIn } from "./marks-here.ts";
import { pageWorld } from "./places/page-world.ts";
import { sessionOverDriver } from "./sessions/over-driver.ts";
import type { PanelSlice, Tool, View } from "./slice.ts";
import { arrow } from "./slices/arrow/arrow.ts";
import { pen } from "./slices/pen/pen.ts";
import { point } from "./slices/point/point.ts";
import { presence } from "./slices/presence/presence.ts";
import { send } from "./slices/send/send.ts";
import { settings } from "./slices/settings/settings.ts";
import { thread } from "./slices/thread/thread.ts";
import { write } from "./slices/write/write.ts";
import { coveredHere } from "./surface/covered.ts";
import { describeFrame } from "./surface/describe.ts";
import { markLayer } from "./surface/draw-marks.ts";
import { openPointer } from "./surface/pointer.ts";
import { openFinder } from "./surface/resolve.ts";
import { toolKey } from "./tool-key.ts";

declare const NAMES: Names;

const tools: readonly Tool[] = [point, arrow, pen];
const slices: readonly PanelSlice[] = [
  presence,
  ...tools.map(toolKey),
  settings,
  write,
  thread,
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
        covered: async () => ({ boxes: await coveredHere(), windowWidth: innerWidth }),
        hide: async () => undefined,
      });
    }
    throw error;
  }
}
const introduce = (value: ToolInPage): unknown =>
  Object.defineProperty(globalThis, nameOfTool, { configurable: true, value });

function stand(before: LeftBehind | undefined, over: AbortController): void {
  const { signal } = over;
  const door = openDoor();
  const session = sessionOverDriver(NAMES, {
    isLate: door.isLate,
    connected,
    framed,
  });
  const holdWorld = pageWorld(NAMES.world);
  const host = openHost(signal, removed);
  const finder = openFinder();
  const pointing = openPointer({ host: host.host, finder, session, tools, signal });
  const marks = markLayer({
    host: host.host,
    finder,
    tell: session.passPlaces,
    moved: isOutermost ? moveEditor : latestOnly(passMoved),
    frameMoved: session.passFrameMoved,
  });
  const stepAside = openStepAside(host.root, marks.node);
  const pictures = openPictures({ session, stepAside, host: host.host, signal });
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
    const { snapshot, state } = known;
    const isFirst = view === undefined;
    const isHeld = view !== undefined && isBusy(view);
    const { tool: active, numberedComments, ...others } = snapshot;
    const comments = knownComments({ state, unsent: snapshot.unsent, numberedComments });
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
  function goTo(spot: string): void {
    void marks.goTo(spot);
    const spots = [...(view?.comments.values() ?? [])].flatMap(({ comment }) => comment.target);
    const marked = spots.find(({ id }) => id === spot);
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
        goTo(push.spot);
        return;
      case "style":
        theme?.hearFrame(push.shown);
        return;
      case "snapshot":
        known = { snapshot: push.snapshot, state: merge(emptyState, push.snapshot.facts) };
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
    // Why: an application can go to another of its pages without loading one.
    navigation.addEventListener("currententrychange", show, { signal });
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
    contentOf: session.contentOf,
    covered: async () => ({ boxes: await coveredHere(), windowWidth: innerWidth }),
    hide: stepAside.hide,
  });
  // Why: a page that writes itself anew may never say that it is loaded.
  if (document.readyState === "loading" && left === undefined) {
    addEventListener("DOMContentLoaded", begin, { once: true, signal });
  } else {
    begin();
  }
}

const isShortcut = ({ altKey, shiftKey, code }: KeyboardEvent, { shortcut }: Values): boolean =>
  altKey && shiftKey && code === `Key${shortcut.at(-1)}`;

interface Known {
  readonly snapshot: Snapshot;
  readonly state: State;
}
const knownAfter = (
  { snapshot, state }: Known,
  push: Exclude<Push, { type: "snapshot" }>,
): Known => ({
  snapshot: shownAfter(snapshot, push),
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

// Why: a program that was stopped could not take its tool with it, nor get what was written last.
start((Reflect.get(globalThis, nameOfTool) as ToolInPage | undefined)?.leave());
