import { askAboutDraft } from "./ask-about-draft.ts";
import type { KeptDraft } from "./drafts.ts";
import { takeDraft, unsavedIn } from "./merge-draft.ts";
import type { AnswerSaving } from "./save-answer.ts";
import type { Edit, openSession } from "./session.ts";

interface Given {
  readonly saver: Pick<AnswerSaving, "toAsk" | "newest" | "settle" | "drop">;
  readonly session: ReturnType<typeof openSession>;
  readonly hang: (sheet: HTMLElement) => void;
  readonly take: (edit: Edit) => void;
}

/** Asks about each draft of another window, one after the other. One that says nothing new goes without a word. */
export async function settleDrafts({ saver, session, hang, take }: Given): Promise<void> {
  async function settle(draft: KeptDraft, isAgain = false): Promise<void> {
    if (unsavedIn(draft.answer, session.now).length === 0) {
      saver.settle(draft);
      return;
    }
    const choice = await askAboutDraft({ draft, saved: session.now, isAgain, hang });
    if (choice === "later") {
      return;
    }
    const now = saver.newest(draft);
    if (now.answer.changedAt !== draft.answer.changedAt) {
      await settle(now, true);
    } else if (choice === "take") {
      take((answer) => Object.assign(answer, takeDraft(draft.answer, answer)));
      saver.settle(draft);
    } else {
      saver.drop(draft);
    }
  }
  for (const draft of saver.toAsk) {
    await settle(saver.newest(draft));
  }
}
