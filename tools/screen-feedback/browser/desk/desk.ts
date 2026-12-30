import { newReply } from "../../core/annotation.ts";
import type { Box, FrameMark, Snapshot } from "../../core/contracts.ts";
import type { Comment } from "../../core/generated/feedback-log.ts";
import { isSent, threadIdOf } from "../../core/log.ts";
import { numberIn } from "../../core/query.ts";
import type { DocumentSession, LeftBehind } from "../../core/wire.ts";
import { wordsForPerson } from "../refused-words.ts";
import { type Desk, isAboutPage, type PanelSlice, type View } from "../slice.ts";
import { resolve } from "../surface/resolve.ts";
import { openDrafts } from "./drafts.ts";
import { openEditor } from "./editor.ts";
import { openPanel } from "./panel.ts";

interface Given extends Pick<Desk, "screen"> {
  readonly root: ShadowRoot;
  readonly session: DocumentSession;
  readonly slices: readonly PanelSlice[];
}

/** Panel and editor. They stand in the outermost document only, so there is one draft in a tab. */
export function openDesk({ root, screen, session, slices }: Given) {
  let view: View | undefined;
  const kept = (id: string): Snapshot["unsent"][number] | undefined =>
    view?.unsent.find((item) => item.id === id);

  function explain(error: unknown): string {
    return wordsForPerson(error, (id) => {
      const item = kept(id);
      return numberIn(view?.numberedComments ?? [], item ? threadIdOf(item) : id);
    });
  }
  const drafts = openDrafts({
    session,
    kept,
    isLost: () => view?.isLost ?? false,
    explain,
    changed: () => view && draw(view),
  });
  const desk: Desk = { screen, session, drafts, openThread, explain };
  const panel = openPanel(slices.map((slice) => slice(desk)));
  const editor = openEditor(desk, panel.node);
  root.append(panel.node, editor.node);

  function boxOf({ target: [spot] }: Comment): { box?: Box } {
    const found = spot.scope === undefined ? resolve(spot) : undefined;
    if (!found) {
      return {};
    }
    const { x, y, width, height } = found.box;
    return { box: { x, y, width, height } };
  }
  function openThread(id: string): void {
    const started = view?.unsent.find((item) => threadIdOf(item) === id);
    const comment =
      started?.motivation === "commenting" ? started : view?.state.threads.get(id)?.comment;
    if (comment) {
      drafts.begin({ item: started ?? newReply(id), isOneClick: false, ...boxOf(comment) });
    }
  }
  function draw(now: View): void {
    panel.show(now);
    editor.show(now);
  }
  return {
    show(next: View): void {
      const wasLost = view?.isLost;
      view = next;
      if (next.isLost && !wasLost) {
        drafts.bringBack();
      }
      draw(next);
    },
    resume({ state, writing: before }: View, left: LeftBehind | undefined): void {
      for (const item of left?.unsaved ?? []) {
        drafts.adopt(item);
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
      drafts.begin({ ...writing, ...(item.motivation === "commenting" && boxOf(item)) });
    },
    mark: (made: FrameMark): void => drafts.mark(made),
    drafts,
    stop: editor.stop,
  };
}
