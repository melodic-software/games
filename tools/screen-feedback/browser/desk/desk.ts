import { newIdAlsoOnPlainHttp, newReply } from "../../core/annotation.ts";
import { originOf } from "../../core/compose.ts";
import type { Box, FrameMark, MovedMark, SessionState } from "../../core/contracts.ts";
import type { Comment } from "../../core/generated/feedback-log.ts";
import { isSent, threadIdOf } from "../../core/log.ts";
import { Refused } from "../../core/refused.ts";
import { type Values, valuesAtStart } from "../../core/settings.ts";
import type { DocumentSession, LeftBehind } from "../../core/wire.ts";
import { withWords, wordsOf } from "../../core/words.ts";
import { wordsForPerson } from "../refused-words.ts";
import {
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
import { openFiles } from "./files.ts";
import { openLateWords } from "./late-words.ts";
import { openPanel } from "./panel.ts";
import type { Pictures } from "./pictures.ts";

const besideMark = 24;

interface Given extends Pick<Desk, "screen" | "isAnswered" | "pictureGaps"> {
  readonly files: Desk["fileLimits"];
  readonly root: ShadowRoot;
  readonly pictures: Pictures;
  readonly session: DocumentSession;
  readonly finder: Finder;
  readonly slices: readonly PanelSlice[];
}

export function openDesk({
  root,
  screen,
  session,
  pictures,
  finder,
  slices,
  isAnswered,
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
  const kept = (id: string): SessionState["unsent"][number] | undefined =>
    view?.unsent.find((item) => item.id === id);

  function explain(error: unknown): string {
    return wordsForPerson(error, (id) => {
      const item = kept(id);
      return item && view?.comments.get(threadIdOf(item))?.number;
    });
  }
  const files = openFiles({ readFile: (id) => drafts.pending(id) ?? session.readFile(id) });
  const drafts = openDrafts({
    session,
    pictures,
    kept,
    isLost: () => view?.isLost ?? false,
    explain,
    changed: () => view && draw(view),
  });
  const settings = (): Values => view?.settings.now ?? valuesAtStart;
  const desk: Desk = {
    screen,
    session,
    drafts,
    files,
    addPicture,
    settings,
    openThread,
    explain,
    isAnswered,
    fileLimits,
    ...(pictureGaps !== undefined && { pictureGaps }),
  };
  const panel = openPanel(slices.flatMap((slice) => slice(desk)));
  const editor = openEditor(desk, panel.node);
  const late = openLateWords((last, words) => {
    const isGone = view && isSent(view.state, last.item);
    const item = isGone ? newReply(threadIdOf(last.item)) : last.item;
    drafts.begin({ ...last, item: withWords(item, `${wordsOf(item)} ${words}`.trim()) });
  });
  let written: Draft | undefined;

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
      session.useTool("point");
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
    if (known) {
      const { unsent: item = newReply(id), comment } = known;
      drafts.begin({ item: drafts.latest(item), ...placeOf(comment) });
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
    if (last && !written && wordsOf(last.item).trim() !== "" && hasLostItsField()) {
      late.waitFor(last);
    }
    panel.show(now);
    panel.node.toggleAttribute("data-aside", drafts.waitsFor() === "area");
    editor.show(now);
  }
  return {
    show(next: View): void {
      if (!view) {
        root.append(panel.node, editor.node, late.node);
      }
      const wasLost = view?.isLost;
      view = next;
      if (next.isLost && !wasLost) {
        drafts.bringBack();
      }
      if (choosing?.isOn && next.tool === undefined) {
        stopChoosing();
      } else if (choosing && next.tool !== undefined) {
        choosing.isOn = true;
      }
      drafts.hearKept();
      draw(next);
    },
    resume({ state, writing: before }: View, left: LeftBehind | undefined): void {
      if (left) {
        drafts.adopt(left);
      }
      const writing = left?.writing ?? before;
      if (!writing) {
        return;
      }
      const { item } = writing;
      if (!kept(item.id) && isSent(state, item)) {
        session.setWriting(undefined);
        return;
      }
      if (isAboutPage(writing)) {
        panel.unfold();
      }
      drafts.begin({ ...writing, ...(item.motivation === "commenting" && placeOf(item)) });
    },
    mark(made: FrameMark): void {
      if (choosing) {
        stopChoosing(made.box);
      } else {
        drafts.mark(made);
      }
    },
    stopWaiting: (): void => stopChoosing(),
    moved(moved: MovedMark): void {
      if (drafts.moved(moved)) {
        editor.place();
      }
    },
    drafts,
    focus: panel.focus,
    letsGo: late.letsGo,
    stop: editor.stop,
  };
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
