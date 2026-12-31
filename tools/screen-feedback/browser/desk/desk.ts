import { newReply } from "../../core/annotation.ts";
import { originOf } from "../../core/compose.ts";
import type { FrameMark, MovedMark, SessionState } from "../../core/contracts.ts";
import type { Comment } from "../../core/generated/feedback-log.ts";
import { isSent, threadIdOf } from "../../core/log.ts";
import { type Values, valuesAtStart } from "../../core/settings.ts";
import type { DocumentSession, LeftBehind } from "../../core/wire.ts";
import { withWords, wordsOf } from "../../core/words.ts";
import type { CalloutsOnPage } from "../own-things.ts";
import { wordsForPerson } from "../refused-words.ts";
import { type Desk, type Draft, isAboutPage, type PanelSlice, type View } from "../slice.ts";
import { lookAt, whereIs } from "../surface/look-at.ts";
import type { Finder } from "../surface/resolve.ts";
import { openDrafts } from "./drafts.ts";
import { openEditor } from "./editor.ts";
import { openLateWords } from "./late-words.ts";
import { openPanel } from "./panel.ts";

interface Given extends Pick<Desk, "screen"> {
  readonly root: ShadowRoot;
  readonly session: DocumentSession;
  readonly finder: Finder;
  readonly slices: readonly PanelSlice[];
  readonly nodeOfCallout: CalloutsOnPage["nodeOf"];
}

export function openDesk({ root, screen, session, finder, slices, nodeOfCallout }: Given) {
  let view: View | undefined;
  const kept = (id: string): SessionState["unsent"][number] | undefined =>
    view?.unsent.find((item) => item.id === id);

  function explain(error: unknown): string {
    return wordsForPerson(error, (id) => {
      const item = kept(id);
      return item && view?.comments.get(threadIdOf(item))?.number;
    });
  }
  const drafts = openDrafts({
    session,
    kept,
    isLost: () => view?.isLost ?? false,
    explain,
    changed: () => view && draw(view),
  });
  const settings = (): Values => view?.settings.now ?? valuesAtStart;
  const desk: Desk = { screen, session, drafts, settings, openThread, explain };
  const panel = openPanel(slices.flatMap((slice) => slice(desk)));
  const editor = openEditor(desk, { panel: panel.node, nodeOfCallout });
  const late = openLateWords((last, words) => {
    const isGone = view && isSent(view.state, last.item);
    const item = isGone ? newReply(threadIdOf(last.item)) : last.item;
    drafts.begin({ ...last, item: withWords(item, `${wordsOf(item)} ${words}`.trim()) });
  });
  root.append(panel.node, editor.node, late.node);
  let written: Draft | undefined;

  function placeOf(comment: Comment): Pick<Draft, "target" | "where"> {
    const [target] = comment.target;
    const marked = { target, from: originOf(comment, target) };
    finder.forgetWords();
    const found = target.scope ? undefined : lookAt(marked, finder, root.host);
    return { target: target.id, ...(found?.state === "shown" && { where: whereIs(found) }) };
  }
  function openThread(id: string): void {
    const known = view?.comments.get(id);
    if (known) {
      const { unsent: item = newReply(id), comment } = known;
      drafts.begin({ item, ...placeOf(comment) });
    }
  }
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
      drafts.begin({ ...writing, ...(item.motivation === "commenting" && placeOf(item)) });
    },
    mark(made: FrameMark): void {
      drafts.mark(made);
      editor.focus();
    },
    moved(moved: MovedMark): void {
      if (drafts.moved(moved)) {
        editor.place();
      }
    },
    drafts,
    panel: panel.node,
    editor: editor.node,
    placeEditor: editor.place,
    unfold: panel.unfold,
    letsGo: late.letsGo,
    stop: editor.stop,
  };
}
