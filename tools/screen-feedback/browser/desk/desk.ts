import { newReply } from "../../core/annotation.ts";
import { originOf } from "../../core/compose.ts";
import type { FrameMark, MovedMark, SessionState } from "../../core/contracts.ts";
import { contentOf } from "../../core/edit.ts";
import type { Comment } from "../../core/generated/feedback-log.ts";
import { newestSent, threadIdOf } from "../../core/log.ts";
import { type Values, valuesAtStart } from "../../core/settings.ts";
import type { DocumentSession, LeftBehind } from "../../core/wire.ts";
import { wordsOf } from "../../core/words.ts";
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
}

/** Panel and editor. They stand in the outermost document only, so there is one draft in a tab. */
export function openDesk({ root, screen, session, finder, slices }: Given) {
  let view: View | undefined;
  const kept = (id: string): SessionState["unsent"][number] | undefined =>
    view?.unsent.find((item) => item.id === id);

  function explain(error: unknown): string {
    return wordsForPerson(error, (id) => {
      const item = kept(id);
      return view?.comments.get(item ? threadIdOf(item) : id)?.number;
    });
  }
  const drafts = openDrafts({
    session,
    kept,
    sent: (item) => view && newestSent(view.state, item),
    isLost: () => view?.isLost ?? false,
    explain,
    changed: () => view && draw(view),
  });
  const settings = (): Values => view?.settings.now ?? valuesAtStart;
  const desk: Desk = {
    screen,
    session,
    drafts,
    settings,
    openThread,
    focusPanel: () => panel.focus(),
    explain,
  };
  const panel = openPanel(slices.flatMap((slice) => slice(desk)));
  const editor = openEditor(desk, panel.node);
  const late = openLateWords((last, words) => {
    const isGone = view && contentOf(newestSent(view.state, last.item)) === contentOf(last.item);
    const item = isGone ? newReply(threadIdOf(last.item)) : last.item;
    drafts.begin({ ...last, item });
    drafts.write(`${wordsOf(drafts.now()?.item ?? item)} ${words}`.trim());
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
    if (known?.status === "withdrawn") {
      void session.goTo(known.comment.target[0].id);
    } else if (known) {
      drafts.begin({ item: known.unsent.at(-1) ?? newReply(id), ...placeOf(known.comment) });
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
    if (last && !written && drafts.isWanted(last.item) && hasLostItsField()) {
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
      drafts.follow();
      draw(next);
      const item = drafts.now()?.item;
      const { status = "withdrawn" } = (item && next.comments.get(threadIdOf(item))) ?? {};
      if (item?.motivation === "replying" && status === "withdrawn") {
        // Why: the comment was withdrawn, or the history cleared, here or elsewhere. Without words there is nothing left to answer.
        void (wordsOf(item).trim() === "" && drafts.close());
      }
    },
    resume(now: View, left: LeftBehind | undefined): void {
      for (const edit of left?.unsaved ?? now.unsaved) {
        drafts.adopt(edit);
      }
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
    mark: (made: FrameMark): void => drafts.mark(made),
    moved(moved: MovedMark): void {
      if (drafts.moved(moved)) {
        editor.place();
      }
    },
    drafts,
    letsGo: late.letsGo,
    stop: editor.stop,
  };
}
