import { loadLetters, partStyles } from "@melodic-software/design-system";
import type { FileLimits, PictureLimits } from "@melodic-software/message-composer";

import { hasBody } from "../core/annotation.ts";
import type { MovedMark, Places, Push, SessionState } from "../core/contracts.ts";
import { type Details, detailsFor } from "../core/details.ts";
import type { Comment } from "../core/generated/feedback-log.ts";
import { emptyState, merge, type State } from "../core/log.ts";
import type { PageStyle } from "../core/page-colors.ts";
import { knownComments } from "../core/query.ts";
import { nothingRecent } from "../core/recent.ts";
import type { Selectors } from "../core/selectors.ts";
import { shownAfter } from "../core/session-state.ts";
import { type SettingName, type Values, valuesAtStart } from "../core/settings.ts";
import {
  type Described,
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
import { calloutsOf, frameOfEditor, frameTo, marksIn, placesOfCallouts } from "./marks-here.ts";
import { type CalloutsOnPage, noOwnThings, type OwnThings, openOwnThings } from "./own-things.ts";
import type { PictureWanted } from "./picture/page-picture.ts";
import { ignoreSecondTap, type Opening } from "./second-tap.ts";
import { isShortcut } from "./shortcut.ts";
import type { PanelSlice, Tool, View } from "./slice.ts";
import { arrow } from "./slices/arrow/arrow.ts";
import { openCallouts } from "./slices/callouts/callouts.ts";
import { ellipse } from "./slices/ellipse/ellipse.ts";
import { history } from "./slices/history/history.ts";
import { marks as marksKey } from "./slices/marks/marks.ts";
import { pause } from "./slices/pause/pause.ts";
import { pen } from "./slices/pen/pen.ts";
import { aboutTool } from "./slices/point/about-tool.ts";
import { point } from "./slices/point/point.ts";
import { send } from "./slices/send/send.ts";
import { settings } from "./slices/settings/settings.ts";
import { takeBack } from "./slices/take-back/take-back.ts";
import { thread } from "./slices/thread/thread.ts";
import { version } from "./slices/version/version.ts";
import { write } from "./slices/write/write.ts";
import { watchActions } from "./surface/actions.ts";
import { browserNow } from "./surface/browser-now.ts";
import { describeDrawing, describeFrame, elementAt } from "./surface/describe.ts";
import { markLayer } from "./surface/draw-marks.ts";
import { openHiding } from "./surface/hide.ts";
import { lookAt } from "./surface/look-at.ts";
import { openMotion } from "./surface/motion.ts";
import { passMark } from "./surface/pass-mark.ts";
import { openPointer } from "./surface/pointer.ts";
import { openFinder } from "./surface/resolve.ts";
import { watchTyped } from "./surface/typed-now.ts";
import { untilAll } from "./surface/until-all.ts";
import { toolKey } from "./tool-key.ts";

export interface Around {
  readonly isLate: boolean;
  readonly connected: (isConnected: boolean) => void;
  readonly framed: (scope: FramesAround) => void;
}
export interface SessionOfPage extends DocumentSession {
  takePicture(wanted: Omit<PictureWanted, "wasPassword">): Promise<Blob>;
  readonly contentOf?: ToolInPage["contentOf"];
  readonly readZoom?: () => Promise<number | undefined>;
}
export interface Ways {
  session(around: Around): SessionOfPage;
  holdWorld(isHeld: boolean): void;
  readonly reader: PanelSlice;
  readonly isAnswered: boolean;
  readonly marksFrames: boolean;
  readonly settingsOfNoUse: readonly SettingName[];
  readonly version?: string;
  readonly files: FileLimits | PictureLimits;
  readonly pictureGaps?: string;
  readonly takesOnePicture?: boolean;
  readonly takesFocus?: boolean;
  readonly shown?: () => void;
  readonly opening?: Opening;
}

const look = {
  name: "tool",
  parts: partStyles,
  own: new URL("./desk/desk.css", import.meta.url),
} as const;
const drawingTools: readonly Tool[] = [point, ellipse, arrow, pen];
const tools: readonly Tool[] = [...drawingTools, aboutTool];
const slicesWith = ({ reader, isAnswered }: Ways): readonly PanelSlice[] => [
  reader,
  ...drawingTools.map(toolKey),
  pause,
  marksKey,
  takeBack,
  settings,
  version,
  write,
  thread,
  ...(isAnswered ? [history] : []),
  send,
];
const isOutermost = window === top;
const begunIn = document;
const isHere = (): boolean => document === begunIn;

export function openFeedback(ways: Ways): void {
  start(ways, (Reflect.get(globalThis, nameOfTool) as ToolInPage | undefined)?.leave());
}
function start(ways: Ways, before: LeftBehind | undefined): void {
  const over = new AbortController();
  try {
    stand(ways, before, over);
  } catch (error) {
    if (!Reflect.has(globalThis, nameOfTool)) {
      over.abort();
      const describeThings: ToolInPage["describeThings"] = async (all) => all.map(() => null);
      introduce({
        leave: () => before,
        describeFrame,
        elementAt,
        describeThings,
        isHere,
        contentOf: () => undefined,
        typedNow: () => [],
        ...openHiding(new AbortController().signal),
      });
    }
    throw error;
  }
}
const introduce = (value: ToolInPage): unknown =>
  Object.defineProperty(globalThis, nameOfTool, { configurable: true, value });

function stand(ways: Ways, before: LeftBehind | undefined, over: AbortController): void {
  const { signal } = over;
  const hiding = openHiding(signal);
  const door = openDoor();
  const session = ways.session({ isLate: door.isLate, connected, framed });
  const { holdWorld, marksFrames, settingsOfNoUse } = ways;
  const host = openHost(look, signal, removed);
  let own: OwnThings = noOwnThings;
  const nodeOfCallout: CalloutsOnPage["nodeOf"] = (id) => callouts?.nodeOf(id);
  const finder = openFinder((source, selectors) => own.find(source, selectors));
  const passing = { host: host.host, finder, session };
  const pictures = openPictures({
    ...ways,
    takePicture: (withMarks) => session.takePicture({ root: host.root, withMarks }),
    isAutomatic: () => settingsNow().screenshots === "automatic",
    host: host.host,
    details: detailsNow,
    signal,
  });
  const desk = isOutermost
    ? openDesk({
        ...ways,
        ...host,
        session,
        pictures,
        finder,
        slices: slicesWith(ways),
        nodeOfCallout,
      })
    : undefined;
  const callouts = desk && openCalloutsBeside(desk);
  if (desk && callouts) {
    own = openOwnThings({ root: host.root, callouts, unfold: desk.unfold });
  }
  const pointing = openPointer({
    ...passing,
    own,
    tools,
    marksFrames,
    commentAt: (point) => marks.commentAt(point),
    signal,
  });
  const marks = markLayer({
    host: host.host,
    finder,
    tell(told) {
      callouts?.heard(told);
      session.passPlaces(told);
    },
    changed: ({ id, drawing }) => {
      const mark = { target: { ...describeDrawing(drawing, host.host), id } };
      passMark(passing, own.withCovered(mark, drawing.points), { isChange: true });
    },
    moved: isOutermost ? movedHere : latestOnly(passMoved),
    frameMoved: session.passFrameMoved,
    pageChanged: () => callouts?.changed(),
    numbered: (numbers) => callouts?.numbered(numbers),
    opened: session.openComment,
  });
  const holdMotion = openMotion(host.host, signal);
  const typedNow = watchTyped(signal);
  if (!settingsOfNoUse.includes("actions")) {
    watchActions({ tell: session.tellAction, typedNow, frames: () => frames, signal });
    addEventListener("pagehide", () => session.tellTyped?.(typedNow()), { signal });
  }
  let known: Known | undefined;
  let view: View | undefined;
  let places: Places = {};
  let frames: FramesAround | undefined;
  let zoom: number | undefined;
  let isDisconnected = false;
  let left = before;
  let hasShown = false;
  let theme: ReturnType<typeof openTheme> | undefined;
  let style: PageStyle | undefined;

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

  const settingsNow = (): Values => view?.settings.now ?? valuesAtStart;
  function detailsNow(joined: Comment | undefined): Details {
    const recent = known?.sessionState.recent ?? nothingRecent;
    const noUse = Object.fromEntries(settingsOfNoUse.map((name) => [name, "off"]));
    const settings = { ...settingsNow(), ...noUse };
    return detailsFor(joined, { settings, recent, browser: browserNow(zoom) });
  }
  function openCalloutsBeside({ panel, editor, mark, placeEditor }: ReturnType<typeof openDesk>) {
    return openCallouts({
      host: host.host,
      panel,
      editor,
      comment: ({ target, where }) =>
        mark({
          mark: { target },
          gesture: { isJoining: false },
          ...where,
          path: lookAt({ target }, finder, host.host)?.path ?? "",
          from: { x: 0, y: 0, scale: 1 },
        }),
      goTo: session.goTo,
      moved: () =>
        queueMicrotask(() => {
          marks.placeAgain();
          placeEditor();
        }),
    });
  }
  function takesShortcut(event: KeyboardEvent): boolean {
    if (!isShortcut(event, settingsNow())) {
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
  if (ways.opening) {
    ignoreSecondTap(host.root, ways.opening, signal);
  }
  host.root.prepend(...pointing.nodes, marks.node, ...(callouts ? [callouts.node] : []));
  host.root.addEventListener("keydown", (event) => {
    const isOpen = view?.tool !== undefined || desk?.drafts.now() !== undefined;
    if ((event as KeyboardEvent).key === "Escape" && isOpen) {
      closeInnermost();
    }
  });

  function show(hasNewCallouts = false): void {
    if (!known || signal.aborted) {
      return;
    }
    const { sessionState, state } = known;
    const isFirst = view === undefined;
    const { tool: active, ...others } = sessionState;
    const comments = knownComments({ state, ...others });
    const unsent = others.unsent.filter(hasBody);
    const shown = { ...others, unsent, state, comments, places, isDisconnected };
    view = { ...shown, ...(active !== undefined && !isDisconnected && { tool: active }) };
    const mayPause = view.settings.now.pause === "on";
    holdWorld(mayPause && isBusy(view));
    holdMotion(mayPause && view.tool !== undefined, isFirst);
    theme?.set(view.settings.now);
    pointing.show(view);
    marks.node.classList.toggle("marking", view.tool !== undefined);
    desk?.show(view);
    if (isFirst) {
      ways.shown?.();
      desk?.resume(view, left);
      if (ways.takesFocus && before === undefined) {
        desk?.focus();
      }
    }
    drawMarks(hasNewCallouts);
    hasShown = true;
  }
  function drawMarks(hasNewCallouts = false): void {
    if (view && (isOutermost || frames !== undefined)) {
      const pointed = placesOfCallouts(view, frames);
      callouts?.show(calloutsOf(view, frames), hasNewCallouts);
      marks.show([...marksIn(frames, view), ...pointed], frameOfEditor(frames, view));
    }
  }
  function movedHere(all: readonly MovedMark[]): void {
    callouts?.moved(all);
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
    const pointed = view ? calloutsOf(view, frames).map((one) => one.target[0]) : [];
    const marked = [...targets, ...pointed].find(({ id }) => id === target);
    const frame = marked && frameTo(marked, frames);
    frame?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }
  function connected(isConnected: boolean): void {
    if (isConnected === isDisconnected) {
      isDisconnected = !isConnected;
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
        movedHere([push.moved]);
        return;
      case "happened":
        known &&= knownAfter(known, push);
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
        callouts?.heard(push.places);
        break;
      default:
        known &&= knownAfter(known, push);
    }
    show(push.type === "fact" && push.fact.type === "explained");
  }

  function describeThings(all: readonly Selectors[], patience: number): Promise<Described> {
    return untilAll(() => {
      finder.forgetWords();
      return all.map((one) => finder.describe(one) ?? null);
    }, patience);
  }
  function removed(): void {
    if (isStanding(door)) {
      host.raise();
    } else {
      start(ways, leave());
    }
  }
  const readZoom = latestOnly<void>(async () => {
    zoom = await session.readZoom?.();
  });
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
    if (isOutermost) {
      readZoom();
      addEventListener("resize", () => readZoom(), { signal });
    }
    hearOtherPage(() => show(), signal);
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
    callouts?.stop();
    host.close();
    over.abort();
    return last;
  }

  introduce({
    leave,
    describeFrame,
    elementAt,
    describeThings,
    isHere,
    contentOf: session.contentOf ?? (() => undefined),
    typedNow,
    ...hiding,
  });
  if (document.readyState === "loading" && left === undefined) {
    addEventListener("DOMContentLoaded", begin, { once: true, signal });
  } else {
    begin();
  }
}

function hearOtherPage(act: () => void, signal: AbortSignal): void {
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

const isBusy = ({ tool: active, writing, isDisconnected }: View): boolean =>
  !isDisconnected && (active !== undefined || writing !== undefined);
