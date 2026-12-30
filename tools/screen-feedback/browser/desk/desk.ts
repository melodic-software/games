import { newId, newReply } from "../../core/annotation.ts";
import { originOf } from "../../core/compose.ts";
import type { Box, FrameMark, MovedMark, SessionState } from "../../core/contracts.ts";
import type { Comment } from "../../core/generated/feedback-log.ts";
import { isSent, threadIdOf } from "../../core/log.ts";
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
import { type Pictures, pictureFile } from "./pictures.ts";

const besideMark = 24;

interface Given extends Pick<Desk, "screen" | "isAnswered" | "pictureGaps"> {
  readonly files: Desk["fileLimits"];
  readonly root: ShadowRoot;
  readonly pictures: Pictures;
  readonly session: DocumentSession;
  readonly finder: Finder;
  readonly slices: readonly PanelSlice[];
}

/** Panel and editor. They stand in the outermost document only, so there is one draft in a tab. */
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
  const files = openFiles(session);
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
  function areaOfMark(): Box | undefined {
    const { box } = drafts.now()?.where ?? {};
    if (!box) {
      return undefined;
    }
    const [x, y] = [Math.max(0, box.x - besideMark), Math.max(0, box.y - besideMark)];
    const right = Math.min(innerWidth, box.x + box.width + besideMark);
    const bottom = Math.min(innerHeight, box.y + box.height + besideMark);
    return { x, y, width: right - x, height: bottom - y };
  }
  async function addPicture(kind: PictureKind, withMarks: boolean): Promise<void> {
    const chosen = kind === "area" ? await chooseArea() : areaOfMark();
    if (kind !== "page" && !chosen) {
      return;
    }
    const area = kind === "page" ? {} : { area: chosen as Box };
    const file = pictureFile(await pictures.take({ withMarks, ...area }), kind);
    const id = newId();
    files.remember(id, file);
    drafts.attach(id, file);
  }
  function openThread(id: string): void {
    const known = view?.comments.get(id);
    if (known) {
      const { unsent: item = newReply(id), comment } = known;
      drafts.begin({ item: drafts.latest(item), ...placeOf(comment) });
    }
  }
  // Why: a key of the panel, such as the one that sends all, takes the focus from the field. The field for the whole page keeps it, and hears late words itself.
  function hasLostItsField(): boolean {
    const { activeElement: at } = root;
    return at !== null && !(at.localName === "textarea" && panel.node.contains(at));
  }
  function draw(now: View): void {
    const last = written;
    written = drafts.now();
    if (last && !written && wordsOf(last.item).trim() !== "" && hasLostItsField()) {
      late.waitFor(last);
    }
    panel.show(now);
    // Why: what the person wants a picture of can be under the panel.
    panel.node.toggleAttribute("data-aside", drafts.waitsFor() === "area");
    editor.show(now);
  }
  return {
    show(next: View): void {
      if (!view) {
        // Why: a panel that stands before it knows what to show jumps, and a click lands beside the key.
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
      // Why: any stroke can say which part of the page a picture is of, and so none has to wait for a tool.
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
