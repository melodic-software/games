import { loadLetters, openTips, partStyles } from "@melodic-software/design-system";
import type { FileLimits, PictureLimits } from "@melodic-software/message-composer";

import { hasBody, isResponse } from "../core/annotation.ts";
import type { LookValues } from "../core/built-in.ts";
import type { MovedMark, Places, Push } from "../core/contracts.ts";
import { type Details, detailsFor, namesOfRecorded, type RecordedName } from "../core/details.ts";
import { type FramesAround, outermost } from "../core/frames.ts";
import type { Corner } from "../core/free-corner.ts";
import type { Comment } from "../core/generated/feedback-log.ts";
import type { PageStyle } from "../core/page-colors.ts";
import { knownComments } from "../core/query.ts";
import { nothingRecent } from "../core/recent.ts";
import type { Selectors } from "../core/selectors.ts";
import { type Values, valuesAtStart } from "../core/settings.ts";
import type { Box } from "../core/shapes.ts";
import {
  type Described,
  type DocumentSession,
  type LeftBehind,
  type MadeHere,
  nameOfTool,
  type ToolInPage,
} from "../core/wire.ts";
import type { ObjectHere } from "./adapter.ts";
import { checkedDrawing } from "./adapters/check-handed-over.ts";
import type { AdapterHere } from "./adapters/hear-adapter.ts";
import { atMostEvery } from "./at-most-every.ts";
import { isUsable } from "./controls.ts";
import { openDesk } from "./desk/desk.ts";
import { bytesOf, openHost } from "./desk/host.ts";
import { keepFocus } from "./desk/keep-focus.ts";
import { openKeys } from "./desk/keys.ts";
import type { HelpOfKind } from "./desk/kind-field.ts";
import { openPictures } from "./desk/pictures.ts";
import { openTheme, pageAtStart } from "./desk/theme.ts";
import { buildWall, isStanding, openDoor } from "./desk/wall.ts";
import { type Known, knownAfter, knownFrom } from "./known.ts";
import { latestOnly } from "./latest-only.ts";
import { frameOfEditor, frameTo, isIn, markAsked, marksIn } from "./marks-here.ts";
import { oncePerTurn } from "./once-per-turn.ts";
import { noOwnThings, type OwnThings, openOwnThings } from "./own-things.ts";
import type { PictureWanted } from "./picture/page-picture.ts";
import { pictureOfPage } from "./picture/picture-of-page.ts";
import { ignoreSecondTap, type Opening } from "./second-tap.ts";
import { settingsInUse } from "./settings-in-use.ts";
import type { CalloutsOnPage, Connection, Pointed, Slice, View } from "./slice.ts";
import { watchBreadcrumbs } from "./surface/breadcrumbs.ts";
import { browserNow } from "./surface/browser-now.ts";
import { describeDrawing, describeFrame, elementAt } from "./surface/describe.ts";
import { type Mark, markLayer } from "./surface/draw-marks.ts";
import { openHiding } from "./surface/hide.ts";
import { lookAt } from "./surface/look-at.ts";
import { openMotion } from "./surface/motion.ts";
import { hearOtherPage } from "./surface/other-page.ts";
import { openPageTrial } from "./surface/page-trial.ts";
import { passMark } from "./surface/pass-mark.ts";
import { openPointer } from "./surface/pointer.ts";
import { openFinder } from "./surface/resolve.ts";
import { withThings } from "./surface/things-drawn.ts";
import { watchTyped } from "./surface/typed-now.ts";
import { untilAll } from "./surface/until-all.ts";
import { tellFrames } from "./tool-around.ts";
import { toolGroupKey, toolKey } from "./tool-key.ts";
import { calloutSliceIn, panelSlicesIn, toolsIn } from "./tools-in.ts";

export interface Around {
  readonly isLate: boolean;
  readonly connected: (now: Connection) => void;
  readonly framed: (scope: FramesAround) => void;
}
export interface SessionOfPage extends DocumentSession {
  takePicture?(wanted: Pick<PictureWanted, "root" | "withMarks">): Promise<Blob>;
  readonly contentOf?: ToolInPage["contentOf"];
  readonly readZoom?: () => Promise<number | undefined>;
}
export interface Ways {
  session(around: Around): SessionOfPage;
  readonly adapter: AdapterHere;
  readonly slices: readonly Slice[];
  readonly hasAgent: boolean;
  readonly hasReplies: boolean;
  readonly hasReceiver: boolean;
  readonly helpOfKind?: HelpOfKind;
  readonly hasRepository: boolean;
  readonly marksFrames: boolean;
  readonly isOutermost?: boolean;
  readonly details: readonly RecordedName[];
  readonly version?: string;
  readonly files?: FileLimits | PictureLimits;
  readonly pictureGaps?: string;
  readonly takesOnePicture?: boolean;
  readonly takesFocus?: boolean;
  readonly isExpanded?: boolean;
  readonly shown?: () => void;
  readonly opening?: Opening;
  readonly startsOn?: ObjectHere;
}

const look = {
  name: "tool",
  parts: [
    ...partStyles,
    new URL("./dock/dock.css", import.meta.url),
    new URL("./file-view/file-view.css", import.meta.url),
    new URL("./panes/panes.css", import.meta.url),
    new URL("./desk/small-form.css", import.meta.url),
  ],
  own: new URL("./desk/desk.css", import.meta.url),
} as const;
const timeBetweenShows = 200;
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
  const { adapter, marksFrames, details, isOutermost = window === top } = ways;
  const tools = toolsIn(ways.slices);
  const calloutSlice = calloutSliceIn(ways.slices);
  const toolsToMarkWith = () =>
    tools.filter(({ name, hasKeyElsewhere }) => !hasKeyElsewhere && isUsable(settingsNow(), name));
  const firstTool = (): string | undefined => toolsToMarkWith()[0]?.name;
  const host = openHost(look, signal, removed);
  let own: OwnThings = noOwnThings;
  let asked: Mark | undefined;
  const boxesOfCallouts: CalloutsOnPage["boxes"] = () => callouts?.boxes() ?? [];
  const finder = openFinder((source, selectors) => own.find(source, selectors), adapter.objects);
  const takesPictures = (): boolean =>
    session.takePicture !== undefined || adapter.offers("screenshot");
  const pictures = openPictures({
    ...ways,
    takePicture(withMarks) {
      const wanted = { root: host.root, withMarks };
      return adapter.offers("screenshot") || !session.takePicture
        ? pictureOfPage(adapter.screenshot, wanted)
        : session.takePicture(wanted);
    },
    isAutomatic: () => takesPictures() && settingsNow().screenshots === "auto",
    host: host.host,
    details: detailsNow,
    signal,
  });
  const pageTrial = openPageTrial();
  const desk = isOutermost
    ? openDesk({
        ...ways,
        ...host,
        settingsInUse: settingsInUse(ways.slices, details, takesPictures()),
        takesPictures,
        slices: panelSlicesIn(ways.slices, { ofTool: toolKey, ofGroup: toolGroupKey }),
        toolsToMarkWith,
        page: adapter,
        pageSeen: () => theme?.pageSeen() ?? pageAtStart,
        pageTrial,
        tryOn(look) {
          triedOn = look;
          dress();
        },
        session,
        pictures,
        finder,
        boxesOfCallouts,
        left: before,
        keptFocus: () => focus,
        pointAt,
      })
    : undefined;
  const callouts = desk && openCalloutsBeside(desk);
  if (desk) {
    own = openOwnThings({ root: host.root, callouts, expand: desk.expand });
  }
  const passing = {
    host: host.host,
    finder,
    session: {
      ...session,
      passMark: desk
        ? (made: MadeHere) => queueMicrotask(() => desk.mark({ ...made, from: outermost }))
        : session.passMark,
    },
  };
  const pointing = openPointer({
    ...passing,
    own,
    things: adapter.objects,
    tools,
    marksFrames,
    commentAt: (point) => marks.commentAt(point),
    signal,
  });
  const marks = markLayer({
    host: host.host,
    finder,
    tell(told) {
      if (isOutermost) {
        queueMicrotask(() => hear({ type: "places", places: told }));
      }
      session.passPlaces(told);
    },
    changed: ({ id, drawing }) => {
      const target = { ...describeDrawing(drawing, host.host), id };
      const mark = withThings({ target }, adapter.objects);
      passMark(passing, own.withCovered(mark, drawing.points), { isChange: true });
    },
    moved: isOutermost ? movedHere : latestOnly(passMoved),
    frameMoved: () => session.pass({ type: "frame-moved" }),
    pageChanged: () => callouts?.changed(),
    numbered: (numbers) => callouts?.numbered(numbers),
    opened: (comment) => session.pass({ type: "open-comment", comment }),
  });
  const holdMotion = openMotion(host.host, signal);
  const typedNow = watchTyped(signal, session.tellTyped);
  if (details.includes("breadcrumbs")) {
    watchBreadcrumbs({ tell: session.tellBreadcrumb, typedNow, frames: () => frames, signal });
  }
  let known: Known | undefined;
  let view: View | undefined;
  let places: Places = {};
  let frames: FramesAround | undefined;
  let zoom: number | undefined;
  let connection: Connection = "connected";
  let left = before;
  let hasShown = false;
  let areLettersThere = !isOutermost;
  let corner: Corner = "bottom-right";
  let clear: Box | undefined;
  let theme: ReturnType<typeof openTheme> | undefined;
  let style: PageStyle | undefined;
  let triedOn: LookValues | undefined;

  host.root.append(marks.handles.node);
  const keys = openKeys({
    root: host.root,
    desk,
    pointing,
    handles: marks.handles,
    view: () => view,
    settings: () => settingsNow(),
    firstTool,
    useTool: session.useTool,
    letFocusGo: () => focus.letGo(),
  });
  const letsGo = (event: Event): boolean => pointing.takes(event) || (desk?.letsGo(event) ?? false);
  const { isLeaving } = buildWall({
    ...host,
    door,
    ...keys,
    takesPointer: pointing.takesPointer,
    letsGo,
    signal,
  });
  const closeTooltips = openTips(host.root);
  const focus = keepFocus({
    root: host.root,
    isLeaving,
    isWriting: () => desk?.drafts.now() !== undefined,
  });

  const settingsNow = (): Values => view?.settings.now ?? valuesAtStart;
  function detailsNow(joined: Comment | undefined): Details {
    const recent = known?.sessionState.recent ?? nothingRecent;
    const unheard = namesOfRecorded.filter((name) => !details.includes(name));
    const noUse = Object.fromEntries(unheard.map((name) => [name, false]));
    const settings = { ...settingsNow(), ...noUse };
    const pageState = adapter.readState();
    return detailsFor(joined, { settings, recent, browser: browserNow(zoom), pageState });
  }
  function openCalloutsBeside({ panel, windows, mark, placeEditor }: ReturnType<typeof openDesk>) {
    return calloutSlice?.openCallouts({
      screen: host.screen,
      host: host.host,
      panel,
      windows,
      comment: ({ target, where }) =>
        mark({
          mark: { target },
          gesture: { isJoining: false },
          ...where,
          path: lookAt({ target }, finder, host.host)?.path ?? "",
          from: outermost,
        }),
      goTo: (target) => session.pass({ type: "go-to", target }),
      moved: () =>
        queueMicrotask(() => {
          marks.placeAgain();
          placeEditor();
        }),
    });
  }
  if (ways.opening) {
    ignoreSecondTap(host.root, ways.opening, signal);
  }
  host.root.prepend(...pointing.nodes, marks.node, ...(callouts ? [callouts.node] : []));
  function show(hasNewCallouts = false): void {
    if (!known || !areLettersThere || signal.aborted) {
      return;
    }
    const { sessionState, state } = known;
    const isFirst = view === undefined;
    const { tool: active, ...others } = sessionState;
    const comments = knownComments({ state, ...others });
    const drafts = others.drafts.filter(hasBody);
    const draftResponses = others.drafts.filter(isResponse);
    const shown = { ...others, drafts, draftResponses, state, comments, places, connection };
    const isInHand =
      active !== undefined && connection !== "disconnected" && isUsable(shown.settings.now, active);
    view = { ...shown, ...(isInHand && { tool: active }) };
    const isWritingHere = desk?.drafts.now() !== undefined;
    const isPaused = view.settings.now.pause && isBusy(view, isWritingHere);
    adapter.pause(isPaused);
    holdMotion(isPaused, isFirst);
    dress();
    pointing.show(view);
    marks.node.classList.toggle("marking", view.tool !== undefined);
    desk?.show(view);
    if (desk && active !== undefined && !isUsable(view.settings.now, active)) {
      session.useTool(firstTool());
    }
    if (isFirst) {
      showFirst(view);
    }
    drawMarks(hasNewCallouts);
    hasShown = true;
  }
  function showFirst(first: View): void {
    ways.shown?.();
    desk?.resume(first, left);
    session.askAgain(left?.choices ?? []);
    if (ways.takesFocus && before === undefined) {
      desk?.focus();
    }
    if (ways.isExpanded) {
      desk?.expand();
    }
    if (ways.startsOn) {
      startComment(ways.startsOn);
    }
  }
  function startComment(on: ObjectHere): void {
    const drawn = checkedDrawing(on);
    if (desk?.drafts.now()) {
      void desk.drafts.close();
    }
    if (drawn) {
      pointing.startComment(drawn);
    }
  }
  const marksOfCallouts = () => (view && calloutSlice?.marksOf(view, frames)) ?? [];
  function dress(): void {
    theme?.set(triedOn ? { ...valuesAtStart, ...triedOn } : settingsNow());
  }
  function drawMarks(hasNewCallouts = false): void {
    if (view && (isOutermost || frames !== undefined)) {
      const followed = marksOfCallouts().filter(({ target }) => isIn(target, frames));
      callouts?.show(view, hasNewCallouts);
      marks.show(
        [...(asked ? [asked] : []), ...marksIn(frames, view), ...followed],
        frameOfEditor(frames, view),
      );
    }
  }
  function pointAt(place: Pointed | undefined): void {
    const last = asked;
    asked = place && markAsked(place, last);
    drawMarks();
    const isNew = asked?.target.id !== last?.target.id;
    if (asked && isNew && lookAt(asked, finder, host.host)?.state === "hidden") {
      void marks.goTo(asked.target.id, { letSee });
    }
  }
  function letSee(box: Box | undefined): void {
    desk?.letSee(box);
  }
  function movedHere(all: readonly MovedMark[]): void {
    callouts?.moved(all);
    for (const one of all) {
      desk?.moved(one);
    }
  }
  async function passMoved(all: readonly MovedMark[]): Promise<void> {
    await Promise.all(all.map((one) => session.passMoved({ ...one, viewportWidth: innerWidth })));
  }
  function goTo({ target, withoutFlash }: Extract<Push, { type: "go-to" }>): void {
    void marks.goTo(target, { letSee, withoutFlash });
    const targets = [...(view?.comments.values() ?? [])].flatMap(({ comment }) => comment.target);
    const followed = marksOfCallouts().map((one) => one.target);
    const marked = [...targets, ...followed].find(({ id }) => id === target);
    const frame = marked && frameTo(marked, frames);
    frame?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }
  function connected(now: Connection): void {
    if (now !== connection) {
      connection = now;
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
      session.pass({ type: "style", shown: { frame, style } });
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
        goTo(push);
        return;
      case "open-comment":
        desk?.openThread(push.comment);
        return;
      case "style":
        theme?.hearFrame(push.shown);
        return;
      case "session-state":
        known = knownFrom(push.sessionState);
        break;
      case "places":
        places = { ...places, ...push.places };
        callouts?.heard(push.places);
        break;
      default:
        known &&= knownAfter(known, push);
    }
    show(push.type === "event" && push.event.type === "callouts-replaced");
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
      focus.regain();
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
      look: valuesAtStart,
      trial: pageTrial,
      read(next) {
        corner = next.isFromRight ? "bottom-left" : "bottom-right";
        desk?.startPanelAt(corner, clear);
        if (!isOutermost && JSON.stringify(next) !== JSON.stringify(style)) {
          style = next;
          passStyle();
        }
      },
      pageChanged: () => show(),
      signal,
    });
    if (isOutermost) {
      void loadLetters(({ href }) => bytesOf(href)).then(() => {
        areLettersThere = true;
        show();
      });
    }
    session.open(hear, signal);
    if (isOutermost) {
      tellFrames(signal);
      readZoom();
      addEventListener("resize", () => readZoom(), { signal });
    }
    hearOtherPage(() => show(), signal);
    const showTold = atMostEvery(timeBetweenShows, () => show());
    adapter.onChange(
      oncePerTurn(() => {
        if (!signal.aborted) {
          marks.placeAgain();
          showTold();
        }
      }),
    );
    if (desk) {
      adapter.connect({
        open: desk.expand,
        close: () => (ways.hasReceiver ? desk.collapseForNow() : void desk.drafts.close()),
        keepClear(box) {
          clear = box;
          desk.startPanelAt(corner, clear);
        },
        startComment,
      });
    }
  }
  function leave(): LeftBehind | undefined {
    const last = hasShown && desk ? desk.leftBehind() : left;
    const choices = hasShown ? session.unanswered() : left?.choices;
    Reflect.deleteProperty(globalThis, nameOfTool);
    adapter.pause(false);
    adapter.onChange(() => undefined);
    if (view) {
      pointing.show({});
    }
    marks.stop();
    closeTooltips();
    desk?.stop();
    callouts?.stop();
    host.close();
    over.abort();
    return last && { ...last, ...(choices && { choices }) };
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

const isBusy = ({ tool: active, writing, connection }: View, isWritingHere: boolean): boolean =>
  connection === "connected" && (active !== undefined || writing !== undefined || isWritingHere);
