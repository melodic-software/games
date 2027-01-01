import { newIdAlsoOnPlainHttp, newReply } from "../../core/annotation.ts";
import { originOf } from "../../core/compose.ts";
import type { FrameMark, MovedMark, WriteCalls } from "../../core/contracts.ts";
import { contentOf } from "../../core/edit.ts";
import type { Comment } from "../../core/generated/feedback-log.ts";
import { isAboutRequest, newestSent, threadIdOf } from "../../core/log.ts";
import { Refused } from "../../core/refused.ts";
import { type Values, valuesAtStart } from "../../core/settings.ts";
import type { Box } from "../../core/shapes.ts";
import { textOf } from "../../core/text.ts";
import type { DocumentSession, LeftBehind } from "../../core/wire.ts";
import { wordsForPerson } from "../refused-words.ts";
import {
  type CalloutsOnPage,
  type CommentKinds,
  type Desk,
  type Draft,
  isAboutPage,
  type PanelSlice,
  type PictureKind,
  type View,
} from "../slice.ts";
import { lookAt, whereIs } from "../surface/look-at.ts";
import type { Finder } from "../surface/resolve.ts";
import { openDrafts } from "./drafts.ts";
import { openEditor } from "./editor.ts";
import { keepPageWhenFilesDrop, openFiles } from "./files.ts";
import { openLateWords } from "./late-words.ts";
import { openPanel } from "./panel.ts";
import type { Pictures } from "./pictures.ts";
import { undoByKey } from "./undo-by-key.ts";

const besideMark = 24;

interface Given
  extends Pick<
    Desk,
    "screen" | "firstTool" | "hasReplies" | "settingsOfNoUse" | "pictureGaps" | "pointAt"
  > {
  readonly files: Desk["fileLimits"];
  readonly root: ShadowRoot;
  readonly pictures: Pictures;
  readonly session: Desk["session"] & Pick<DocumentSession, keyof WriteCalls | "readFile">;
  readonly finder: Finder;
  readonly slices: readonly PanelSlice[];
  readonly nodeOfCallout: CalloutsOnPage["nodeOf"];
}

export function openDesk({
  root,
  screen,
  session,
  pictures,
  finder,
  slices,
  nodeOfCallout,
  pointAt,
  firstTool,
  hasReplies: isAnswered,
  settingsOfNoUse,
  files: fileLimits,
  pictureGaps,
}: Given) {
  let view: View | undefined;
  let choosing:
    | {
        readonly chosen: (area: Box | undefined) => void;
        readonly before: string | undefined;
        isOn: boolean;
      }
    | undefined;
  const kept = (id: string): View["unsent"][number] | undefined =>
    view?.unsent.find((item) => item.id === id);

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
  const drafts = openDrafts({
    session,
    pictures,
    kept,
    sent: (item) => view && newestSent(view.state, item),
    isDisconnected: () => view?.isDisconnected ?? false,
    explain,
    changed: () => view && draw(view),
  });
  const settings = (): Values => view?.settings.now ?? valuesAtStart;
  let commentKinds: CommentKinds | undefined;
  const desk: Desk = {
    screen,
    session,
    drafts,
    files,
    addPicture,
    settings,
    openThread,
    focusPanel: () => panel.focus(),
    openWindow: (name) => panel.openWindow(name),
    unfold: () => panel.unfold(),
    pointAt,
    offerCommentKinds(kinds) {
      commentKinds = kinds;
    },
    offerTools: (names) => panel.offerTools(names),
    explain,
    firstTool,
    hasReplies: isAnswered,
    settingsOfNoUse,
    fileLimits,
    ...(pictureGaps !== undefined && { pictureGaps }),
  };
  const panel = openPanel(slices.flatMap((slice) => slice(desk)));
  const editor = openEditor(desk, {
    panel: panel.node,
    nodeOfCallout,
    kindsNow: () => commentKinds,
  });
  const late = openLateWords((last, words) => {
    const isGone = view && contentOf(newestSent(view.state, last.item)) === contentOf(last.item);
    const item = isGone ? newReply(threadIdOf(last.item)) : last.item;
    drafts.begin({ ...last, item });
    drafts.write(`${textOf(drafts.now()?.item ?? item)} ${words}`.trim());
  });
  let written: Draft | undefined;
  keepPageWhenFilesDrop(root);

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
      session.useTool(firstTool);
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
      void session.goTo(known.comment.target[0].id);
    } else if (known) {
      drafts.begin({ item: known.unsent.at(-1) ?? newReply(id), ...placeOf(known.comment) });
    }
  }
  function hasLostItsField(): boolean {
    const { activeElement: at } = root;
    return at !== null && !(at.localName === "textarea" && panel.node.contains(at));
  }
  function draw(now: View): void {
    if (choosing && drafts.waitsFor() !== "area") {
      stopChoosing();
    }
    const last = written;
    written = drafts.now();
    const isSame = last !== undefined && last.item.id === written?.item.id;
    if (isSame && written && isAboutPage(written) && !isAboutPage(last)) {
      panel.unfold();
    }
    if (last && !written && drafts.isWanted(last.item) && hasLostItsField()) {
      late.waitFor(last);
    }
    panel.show(now);
    panel.node.toggleAttribute("data-aside", drafts.waitsFor() === "area");
    editor.show(now);
  }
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
        root.append(panel.node, editor.node, late.node);
      }
      const wasDisconnected = view?.isDisconnected;
      view = next;
      if (next.isDisconnected && !wasDisconnected) {
        drafts.bringBack();
      }
      followChoice(next);
      drafts.follow();
      draw(next);
      const item = drafts.now()?.item;
      if (item?.motivation === "replying" && isAboutNothing(item, next)) {
        void (textOf(item).trim() === "" && drafts.close());
      }
    },
    resume(now: View, left: LeftBehind | undefined): void {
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
      if (isAboutPage({ item })) {
        panel.unfold();
      }
      drafts.begin({ item, ...(item.motivation === "commenting" && placeOf(item)) });
    },
    mark(made: FrameMark): void {
      if (choosing) {
        stopChoosing(made.box);
        return;
      }
      drafts.mark(made);
      if (!("isChange" in made.gesture)) {
        editor.focus();
      }
    },
    stopWaiting: (): void => stopChoosing(),
    moved(moved: MovedMark): void {
      if (drafts.moved(moved)) {
        editor.place();
      }
    },
    openThread,
    drafts,
    focus: panel.focus,
    panel: panel.node,
    editor: editor.node,
    placeEditor: editor.place,
    unfold: panel.unfold,
    letsGo: late.letsGo,
    undoesByKey: undoByKey(root, drafts),
    stop: editor.stop,
  };
}

function isAboutNothing(item: Draft["item"], { state, comments }: View): boolean {
  const about = threadIdOf(item);
  const thread = state.threads.get(about);
  const isRequest = thread !== undefined && isAboutRequest(thread);
  return !isRequest && (comments.get(about)?.status ?? "withdrawn") === "withdrawn";
}
function inWindow({ x, y, width, height }: Box, beside: number): Box {
  const [left, top] = [Math.max(0, x - beside), Math.max(0, y - beside)];
  const right = Math.min(innerWidth, x + width + beside);
  const bottom = Math.min(innerHeight, y + height + beside);
  if (x + width < 0 || y + height < 0 || x > innerWidth || y > innerHeight) {
    throw new Refused("no-picture", "outside");
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}
