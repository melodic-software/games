import { openNotices } from "@melodic-software/design-system";

import { pageOf } from "../../core/about.ts";
import { newIdAlsoOnPlainHttp, newReply } from "../../core/annotation.ts";
import type { CommentKinds } from "../../core/comment-kinds.ts";
import { neighborsOf } from "../../core/comment-list.ts";
import { originOf } from "../../core/compose.ts";
import type { FrameMark, MovedMark, WriteCalls } from "../../core/contracts.ts";
import { contentOf } from "../../core/edit.ts";
import type { Comment } from "../../core/generated/feedback-log.ts";
import { isAboutRequest, newestSent, threadIdOf } from "../../core/log.ts";
import { Refused } from "../../core/refused.ts";
import { type Values, valuesAtStart } from "../../core/settings.ts";
import { type Box, isTouching } from "../../core/shapes.ts";
import { textOf } from "../../core/text.ts";
import { scrollThatUncovers } from "../../core/uncover.ts";
import type { DocumentSession, LeftBehind } from "../../core/wire.ts";
import { openFileView } from "../file-view/file-view.ts";
import { whyNotSaved, wordsForPerson } from "../refused-words.ts";
import type {
  CalloutsOnPage,
  ContextAction,
  Desk,
  Draft,
  PanelSlice,
  PictureKind,
  View,
} from "../slice.ts";
import { commentOnPage, isHere } from "../surface/describe.ts";
import { lookAt, whereIs } from "../surface/look-at.ts";
import type { Finder } from "../surface/resolve.ts";
import { warnOfLoss } from "../warn-of-loss.ts";
import { type OnPage, openContextMenus } from "./context-menus.ts";
import { conversation, openConversation } from "./conversation.ts";
import { openDrafts } from "./drafts.ts";
import { openFiles, takeFilesOn } from "./files.ts";
import type { KeptFocus } from "./keep-focus.ts";
import { openLateWords } from "./late-words.ts";
import { type KeepPlacement, windowsIn } from "./own-window.ts";
import { openPanel } from "./panel.ts";
import type { Pictures } from "./pictures.ts";
import { openReturnFocus } from "./return-focus.ts";
import { undoByKey } from "./undo-by-key.ts";
import { unstoredResponses } from "./unstored-responses.ts";

const besideMark = 24;

interface Given
  extends Pick<
    Desk,
    | "screen"
    | "page"
    | "toolsToMarkWith"
    | "pointAt"
    | "pageSeen"
    | "pageTrial"
    | "tryOn"
    | "hasReplies"
    | "hasRepository"
    | "settingsInUse"
    | "pictureGaps"
  > {
  readonly files: Desk["fileLimits"];
  readonly root: ShadowRoot;
  readonly pictures: Pictures;
  readonly session: Desk["session"] & Pick<DocumentSession, keyof WriteCalls | "readFile">;
  readonly finder: Finder;
  readonly slices: readonly PanelSlice[];
  readonly boxesOfCallouts: CalloutsOnPage["boxes"];
  readonly left: LeftBehind | undefined;
  readonly keptFocus: () => KeptFocus;
  readonly onPage: OnPage;
  readonly actionsOnCallouts: () => readonly ContextAction[];
  readonly signal: AbortSignal;
}

export function openDesk({
  root,
  screen,
  page,
  session,
  pictures,
  finder,
  slices,
  boxesOfCallouts,
  pointAt,
  toolsToMarkWith,
  pageSeen,
  pageTrial,
  tryOn,
  hasReplies: isAnswered,
  hasRepository,
  settingsInUse,
  files: fileLimits,
  pictureGaps,
  left: leftBefore,
  keptFocus,
  onPage,
  actionsOnCallouts,
  signal,
}: Given) {
  let view: View | undefined;
  let choosing:
    | {
        readonly chosen: (area: Box | undefined) => void;
        readonly before: string | undefined;
        isOn: boolean;
      }
    | undefined;
  const kept = (id: string): View["drafts"][number] | undefined =>
    view?.drafts.find((item) => item.id === id);

  function explain(error: unknown): string {
    return wordsForPerson(error, {
      numberOf(id) {
        const item = kept(id);
        return view?.comments.get(item ? threadIdOf(item) : id)?.number;
      },
      titleOf(id) {
        const thread = view?.state.threads.get(id);
        return thread && isAboutRequest(thread) ? thread.request["sf:request"].title : undefined;
      },
    });
  }
  const files = openFiles({ readFile: (id) => drafts.pending(id) ?? session.readFile(id) });
  const fileView = openFileView(files);
  const drafts = openDrafts({
    session,
    pictures,
    kept,
    sent: (item) => view && newestSent(view.state, item),
    connection: () => view?.connection ?? "connected",
    explain,
    changed: () => view && draw(view),
  });
  const responses = unstoredResponses({
    session,
    left: leftBefore?.responses ?? [],
    changed: () => view && draw(view),
  });
  const warn = warnOfLoss();
  const areWordsAtRisk = (): boolean => drafts.areAtRisk() || responses.areAny();
  let listed: Parameters<Desk["listed"]>[0] = [];
  const settings = (): Values => view?.settings.now ?? valuesAtStart;
  function keepSetting(name: string, value: unknown): void {
    panel.tellTrouble("");
    session
      .set(name, value)
      .catch((error: unknown) => panel.tellTrouble(whyNotSaved(error, value)));
  }
  let commentKinds: CommentKinds | undefined;
  const desk: Desk = {
    screen,
    page,
    session,
    drafts,
    responses,
    areWordsAtRisk,
    warnOfLoss: warn,
    files,
    viewFiles: (all, first) => fileView.open(all, first),
    addPicture,
    settings,
    keepSetting,
    tellTrouble: (words, at) => panel.tellTrouble(words, at),
    tellDone: (words, anchor, action) => notices.tell(words, anchor, action),
    openThread,
    edit: editComment,
    listed(comments): void {
      listed = comments;
      panel.count();
    },
    focusPanel: () => panel.focusTools(),
    letFocusGo: () => keptFocus().letGo(),
    openWindow: (name) => panel.openWindow(name),
    panelForm: () => panel.form(),
    resizePanel: (across, down) => panel.resizeBy(across, down),
    expand: () => panel.expand(),
    standSmall: (form) => panel.standSmall(form),
    pointAt,
    offerCommentKinds(kinds) {
      commentKinds = kinds;
    },
    offerTools(names) {
      const usable = toolsToMarkWith().map(({ name }) => name);
      panel.offerTools(names?.filter((name) => usable.includes(name)));
    },
    explain,
    toolsToMarkWith,
    pageSeen,
    pageTrial,
    tryOn,
    hasReplies: isAnswered,
    hasRepository,
    settingsInUse,
    fileLimits,
    ...(pictureGaps !== undefined && { pictureGaps }),
  };
  const keepPlacement: KeepPlacement = (window, change) => keepSetting(`windows.${window}`, change);
  const parts = slices.flatMap((slice) => slice(desk));
  const notices = openNotices({ root, signal });
  const contextActions = parts.filter((part) => part.place === "context-menu");
  const contextMenus = openContextMenus({
    root,
    actions: () => [...contextActions, ...actionsOnCallouts()],
    onPage,
    view: () => view,
    signal,
  });
  const panel = openPanel(
    parts.filter((part) => part.place !== "context-menu" && part.place !== "conversation"),
    {
      root,
      keepPlacement,
      conversation,
      closeConversation: () => drafts.dismiss(),
      isSending: () => view?.drafts.some(({ id }) => drafts.isBeingSent(id)) ?? false,
    },
  );
  const editor = openConversation(desk, {
    keys: parts.filter((part) => part.place === "conversation"),
    home: panel.home,
    boxesOfCallouts,
    keepPlacement,
    kindsNow: () => commentKinds ?? view?.settings.commentKinds,
    neighborsOf: (opened) => neighborsOf([{ comments: listed }], opened),
  });
  const returnFocus = openReturnFocus(root);
  const late = openLateWords((last, words) => {
    const isGone = view && contentOf(newestSent(view.state, last.item)) === contentOf(last.item);
    const item = isGone ? newReply(threadIdOf(last.item)) : last.item;
    drafts.begin({ ...last, item });
    drafts.write(`${textOf(drafts.now()?.item ?? item)} ${words}`.trim());
  }, returnFocus);
  let written: Draft | undefined;
  let opened = "";
  takeFilesOn(root, (given) => {
    if (!drafts.now()) {
      drafts.begin({ item: commentOnPage() });
    }
    editor.takeFiles(given);
  });

  function placeOf(comment: Comment): Pick<Draft, "target" | "where"> {
    const [target] = comment.target;
    const marked = { target, from: originOf(comment, target) };
    finder.forgetWords();
    const found = target.scope ? undefined : lookAt(marked, finder, root.host);
    return { target: target.id, ...(found?.state === "shown" && { where: whereIs(found) }) };
  }
  function stopChoosing(area?: Box): void {
    const { chosen, before } = choosing ?? {};
    choosing = undefined;
    drafts.waitFor(undefined);
    if (chosen && view?.tool !== undefined && view.tool !== before) {
      session.useTool(before);
    }
    chosen?.(area);
  }
  function chooseArea(): Promise<Box | undefined> {
    stopChoosing();
    const { promise, resolve: chosen } = Promise.withResolvers<Box | undefined>();
    choosing = { chosen, before: view?.tool, isOn: view?.tool !== undefined };
    drafts.waitFor("area");
    if (view?.tool === undefined) {
      session.useTool(toolsToMarkWith()[0]?.name);
    }
    return promise;
  }
  async function areaFor(kind: PictureKind): Promise<Box | undefined> {
    switch (kind) {
      case "mark": {
        const { box } = drafts.now()?.where ?? {};
        return box && inWindow(box, besideMark);
      }
      case "area": {
        const box = await chooseArea();
        return box && inWindow(box, 0);
      }
      case "page":
        return inWindow({ x: 0, y: 0, width: innerWidth, height: innerHeight }, 0);
    }
  }
  async function addPicture(kind: PictureKind, withMarks: boolean): Promise<void> {
    const area = await areaFor(kind);
    const asking = drafts.now()?.item.id;
    if (!area) {
      return;
    }
    const content = pictures.take({ withMarks, area });
    drafts.attach(newIdAlsoOnPlainHttp(), { name: `${kind}.png`, type: "image/png", content });
    try {
      await content;
    } catch (error) {
      if (drafts.now()?.item.id === asking) {
        throw error;
      }
    }
  }
  function openThread(id: string): void {
    const known = view?.comments.get(id);
    if (known?.status === "withdrawn") {
      session.pass({ type: "go-to", target: known.comment.target[0].id });
    } else if (known) {
      drafts.begin({ item: known.drafts.at(-1) ?? newReply(id), ...placeOf(known.comment) });
    }
  }
  function editComment(id: string): void {
    const { comment } = view?.comments.get(id) ?? {};
    if (comment) {
      drafts.begin({ item: comment, ...placeOf(comment) });
    }
  }
  function showMarksOf(comment: string | undefined): void {
    const { hiddenComments = [] } = view ?? {};
    if (hiddenComments.some((id) => id === comment)) {
      session.hide(hiddenComments.filter((id) => id !== comment));
    }
  }
  function followWriting(): { readonly isOver: boolean } {
    const last = written;
    written = drafts.now();
    if (!last && written) {
      returnFocus.note(threadIdOf(written.item));
    }
    if (last && !written && drafts.isWanted(last.item) && root.activeElement) {
      late.waitFor(last);
    }
    return { isOver: last !== undefined && written === undefined };
  }
  function draw(given: View): void {
    const now = responses.shownIn(given);
    if (choosing && drafts.waitsFor() !== "area") {
      stopChoosing();
    }
    const { isOver } = followWriting();
    panel.show(now, isMarkingBeside(now));
    panel.holdOpen(isWritingInPanel());
    panel.node.toggleAttribute("data-aside", drafts.waitsFor() === "area");
    editor.show(now);
    if (isOver && returnFocus.isLost()) {
      returnFocus.go();
    }
    followOpened();
    notices.check();
  }
  function followOpened(): void {
    const next = JSON.stringify([written?.item.id, drafts.timesBegun()]);
    if (opened === next) {
      return;
    }
    opened = next;
    if (isWritingInPanel()) {
      panel.expand();
    }
    const { arrow, box } = written?.where ?? {};
    uncover(arrow ?? box);
  }
  function uncover(mark: Box | undefined): void {
    const windows = [panel.node, editor.node].map((one) => one.getBoundingClientRect());
    const by = mark ? scrollThatUncovers(mark, windows, innerHeight) : 0;
    if (by !== 0) {
      scrollBy({ top: by, behavior: "instant" });
    }
  }
  function letSee(mark: Box | undefined): void {
    const before = scrollY;
    uncover(mark);
    const seen = mark && { ...mark, y: mark.y - (scrollY - before) };
    for (const one of [panel.node, editor.node]) {
      const isOver = seen !== undefined && isTouching(one.getBoundingClientRect(), seen);
      one.toggleAttribute("data-see-through", isOver);
    }
  }
  const isWritingInPanel = (): boolean => written !== undefined && editor.isInPanel();
  const isMarkingBeside = (now: View): boolean =>
    now.tool !== undefined && now.settings.now.whileMarking === "aside" && !isWritingInPanel();
  function followChoice({ tool }: View): void {
    if (choosing?.isOn && tool === undefined) {
      stopChoosing();
    } else if (choosing && tool !== undefined) {
      choosing.isOn = true;
    }
  }
  return {
    show(next: View): void {
      if (!view) {
        panel.enter();
        root.append(late.node, fileView.node, notices.node);
        editor.enter();
      }
      const { connection: before = "connected", tool: toolBefore } = view ?? {};
      view = next;
      if (next.connection !== "connected" && before === "connected") {
        drafts.bringBack();
      }
      followChoice(next);
      drafts.follow();
      draw(next);
      if (toolBefore !== undefined && next.tool === undefined) {
        keptFocus().bringBack();
      }
      const item = drafts.now()?.item;
      if (item?.motivation === "replying" && isAboutNothing(item, next)) {
        void (textOf(item).trim() === "" && drafts.close());
      }
    },
    resume(now: View, left: LeftBehind | undefined): void {
      responses.storeAll();
      drafts.adopt(left ?? { unsaved: now.unsaved, unstored: new Map() });
      const writing = left?.writing ?? now.writing;
      if (!writing) {
        return;
      }
      const item = drafts.resume(writing);
      if (!item) {
        session.setWriting(undefined);
        return;
      }
      const isReply = item.motivation === "replying";
      const comment = isReply ? now.comments.get(threadIdOf(item))?.comment : item;
      const isLeftElsewhere = comment && !(isHere(pageOf(comment)) || isLoadedAgain());
      if (!left?.writing && isLeftElsewhere) {
        session.setWriting(undefined);
        return;
      }
      drafts.begin({ item, ...(comment && placeOf(comment)) });
    },
    mark(made: FrameMark): void {
      if (choosing) {
        stopChoosing(made.box);
        return;
      }
      drafts.mark(made);
      if (!("isChange" in made.gesture)) {
        showMarksOf(drafts.now()?.item.id);
        editor.focus();
        if (!(made.gesture.isJoining || settings().toolLock)) {
          session.useTool(undefined);
        }
      }
    },
    stopWaiting: (): void => stopChoosing(),
    moved(moved: MovedMark): void {
      if (drafts.moved(moved)) {
        editor.place();
      }
    },
    openThread,
    contextMenus: {
      ...contextMenus,
      closes(): boolean {
        notices.close();
        return contextMenus.closes();
      },
    },
    letSee,
    drafts,
    focus: panel.focus,
    panel: panel.node,
    startPanelAt: panel.startAt,
    collapseForNow: panel.collapseForNow,
    windows: () => windowsIn(root),
    placeEditor: editor.place,
    expand: panel.expand,
    letsGo: late.letsGo,
    undo: undoByKey(root, drafts),
    leftBehind: (): LeftBehind => ({ ...drafts.leftBehind(), responses: responses.all() }),
    stop(): void {
      warn(false);
      editor.stop();
      panel.stop();
      fileView.stop();
    },
  };
}

function isAboutNothing(item: Draft["item"], { state, comments }: View): boolean {
  const about = threadIdOf(item);
  const thread = state.threads.get(about);
  const isRequest = thread !== undefined && isAboutRequest(thread);
  return !isRequest && (comments.get(about)?.status ?? "withdrawn") === "withdrawn";
}
const isLoadedAgain = (): boolean =>
  performance
    .getEntriesByType("navigation")
    .some((one) => one instanceof PerformanceNavigationTiming && one.type === "reload");
function inWindow({ x, y, width, height }: Box, beside: number): Box {
  const [left, top] = [Math.max(0, x - beside), Math.max(0, y - beside)];
  const right = Math.min(innerWidth, x + width + beside);
  const bottom = Math.min(innerHeight, y + height + beside);
  if (x + width < 0 || y + height < 0 || x > innerWidth || y > innerHeight) {
    throw new Refused("no-picture", "outside");
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}
