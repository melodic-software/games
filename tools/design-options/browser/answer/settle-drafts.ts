import { askAboutDraft } from "./ask-about-draft.ts";
import { takeDraft, unsavedIn } from "./merge-draft.ts";
import type { AnswerSaving } from "./save-answer.ts";
import type { Edit, openSession } from "./session.ts";

interface Given {
  readonly saver: Pick<AnswerSaving, "toAsk" | "settle">;
  readonly session: ReturnType<typeof openSession>;
  readonly hang: (sheet: HTMLElement) => void;
  readonly take: (edit: Edit) => void;
}

/** Asks about each draft of another window, one after the other. One that says nothing new goes without a word. */
export async function settleDrafts({ saver, session, hang, take }: Given): Promise<void> {
  for (const draft of saver.toAsk) {
    const isNews = unsavedIn(draft.answer, session.now).length > 0;
    const choice = isNews ? await askAboutDraft(draft, session.now, hang) : "drop";
    if (choice === "take") {
      take((answer) => Object.assign(answer, takeDraft(draft.answer, answer)));
    }
    if (choice !== "later") {
      saver.settle(draft);
    }
  }
}
