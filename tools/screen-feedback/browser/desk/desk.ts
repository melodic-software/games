import { newReply } from "../../core/annotation.ts";
import type { Box, FrameMark, Snapshot } from "../../core/contracts.ts";
import type { Comment } from "../../core/generated/feedback-log.ts";
import type { DocumentSession } from "../../core/wire.ts";
import type { Desk, PanelSlice, View } from "../slice.ts";
import { word } from "../strings.ts";
import { resolve } from "../surface/resolve.ts";
import { openDrafts } from "./drafts.ts";
import { openEditor } from "./editor.ts";
import { openPanel } from "./panel.ts";

interface Given {
  readonly root: ShadowRoot;
  readonly screen: { wear(address: string): void };
  readonly session: DocumentSession;
  readonly slices: readonly PanelSlice[];
}

/** Panel and editor. They stand in the outermost document only, so there is one draft in a tab. */
export function openDesk({ root, screen, session, slices }: Given) {
  let view: View | undefined;
  const unsent = (): Snapshot["unsent"] => view?.unsent ?? [];

  const drafts = openDrafts({
    session,
    isKept: (id) => unsent().some((item) => item.id === id),
    changed: () => view && show(view),
    notKept: () => editor.tell(word("write.notKept")),
  });
  const desk: Desk = { screen, session, drafts, openThread };
  const panel = openPanel(slices.map((slice) => slice(desk)));
  const editor = openEditor(desk, panel.node);
  root.append(panel.node, editor.node);

  function boxOf({ target: [spot] }: Comment): Box | undefined {
    const { x, y, width, height } = resolve(spot)?.box ?? {};
    return x === undefined ? undefined : ({ x, y, width, height } as Box);
  }
  function openThread(id: string): void {
    const started = unsent().find((item) =>
      item.motivation === "commenting" ? item.id === id : item.target[0] === id,
    );
    const comment =
      started?.motivation === "commenting" ? started : view?.state.threads.get(id)?.comment;
    if (comment) {
      drafts.begin(started ?? newReply(id), boxOf(comment));
    }
  }
  function show(next: View): void {
    view = next;
    panel.show(next);
    editor.show(next);
  }
  return {
    show,
    mark: (made: FrameMark): void => drafts.mark(made),
    drafts,
    stop: editor.stop,
  };
}
