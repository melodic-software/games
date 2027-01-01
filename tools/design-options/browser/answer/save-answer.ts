import { answerTo, type DesignAnswer } from "../../core/answer.ts";
import type { Opening, Plan } from "../../core/plan.ts";
import { type KeptDraft, openDrafts, passingShelf, sortDrafts } from "./drafts.ts";
import { openSending, type Trouble } from "./send-answers.ts";

const pauseMilliseconds = 300;

export interface AnswerSaving {
  readonly node: HTMLElement;
  readonly plan: Plan;
  /** How the round stands when this page is opened. */
  readonly start: DesignAnswer;
  /** What other windows could not save, and the file does not say. Newest first. */
  readonly toAsk: readonly KeptDraft[];
  save(answer: DesignAnswer): void;
  /** Waits until the file has all that was said here. In a window that was taken over, it never does. */
  allSaved(): Promise<void>;
  /** The person took this draft or dropped it. */
  settle(draft: KeptDraft): void;
}

/** Sends each change to the file. What could not be sent stays in the browser, also when the page is closed. */
export async function openAnswerSaving(
  { visit, plan, answer: found }: Opening,
  tell: (trouble: Trouble | undefined) => void,
): Promise<AnswerSaving> {
  const answer = answerTo(plan, plan.by, found);
  const drafts = openDrafts(plan.isPractice ? passingShelf() : localStorage, plan.id);
  const place = drafts.placeOf(visit);
  let newest = answer.changedAt;
  let unsaved: PromiseWithResolvers<void> | undefined;

  const sending = openSending<DesignAnswer>({
    opening: { visit },
    start: answer,
    tell,
    arrived({ changedAt }) {
      if (newest === changedAt) {
        drafts.drop(place);
        unsaved?.resolve();
        unsaved = undefined;
      }
    },
  });
  const save = (content: DesignAnswer): void => {
    newest = content.changedAt;
    unsaved ??= Promise.withResolvers();
    drafts.keep(place, { knows: sending.knows(), answer: content });
    sending.give(content, content.isFinished ? 0 : pauseMilliseconds);
  };

  const { goesOn, toAsk, done } = sortDrafts(drafts.all(), answer);
  if (goesOn) {
    save(goesOn.answer);
  }
  for (const old of [...done, ...(goesOn ? [goesOn] : [])]) {
    drafts.drop(old.place);
  }
  return {
    node: sending.node,
    plan,
    start: goesOn?.answer ?? answer,
    toAsk,
    save,
    allSaved: () => unsaved?.promise ?? Promise.resolve(),
    settle: (draft) => drafts.drop(draft.place),
  };
}
