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
  /** This draft as the browser has it now. Its own window may still be open and write in it. */
  newest(draft: KeptDraft): KeptDraft;
  /** What this draft says goes on here. It is deleted once that is kept, unless it says more by then. */
  settle(draft: KeptDraft): void;
  /** The person wants nothing of this draft. It stays if it says more by now. */
  drop(draft: KeptDraft): void;
}

/** Sends each change to the file. What could not be sent stays in the browser, also when the page is closed. */
export function openAnswerSaving(
  { visit, edition, plan, answer: found }: Opening,
  tell: (trouble: Trouble | undefined, isKept: boolean) => void,
): AnswerSaving {
  const answer = answerTo(plan, plan.by, found);
  const drafts = openDrafts(plan.isPractice ? passingShelf() : localStorage, plan.id, edition);
  const place = drafts.placeOf(visit);
  let newest = answer.changedAt;
  let isKept = true;
  let trouble: Trouble | undefined;
  let unsaved: PromiseWithResolvers<void> | undefined;

  const sending = openSending<DesignAnswer>({
    opening: { visit, edition },
    start: answer,
    tell(problem) {
      trouble = problem;
      tell(trouble, isKept);
    },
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
    isKept = drafts.keep(place, { knows: sending.knows(), answer: content });
    if (sending.isOver) {
      tell(trouble, isKept);
    } else {
      sending.give(content, content.isFinished ? 0 : pauseMilliseconds);
    }
  };

  const allSaved = (): Promise<void> => unsaved?.promise ?? Promise.resolve();
  function dropOnceKept(old: KeptDraft): void {
    if (isKept) {
      drafts.dropUnchanged(old);
    } else {
      void allSaved().then(() => drafts.dropUnchanged(old));
    }
  }

  const { goesOn, toAsk, done } = sortDrafts(drafts.all(), answer);
  if (goesOn) {
    save(goesOn.answer);
  }
  for (const old of [...done, ...(goesOn ? [goesOn] : [])]) {
    dropOnceKept(old);
  }
  return {
    node: sending.node,
    plan,
    start: goesOn?.answer ?? answer,
    toAsk,
    save,
    allSaved,
    newest: drafts.newest,
    settle: dropOnceKept,
    drop: drafts.dropUnchanged,
  };
}
