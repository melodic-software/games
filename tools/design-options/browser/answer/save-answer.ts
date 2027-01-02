import { type Saving, saving } from "@melodic-software/design-system";

import { answerTo, type DesignAnswer } from "../../core/answer.ts";
import { takenOver } from "../../core/conflict-status.ts";
import type { Opening, Plan, Sent } from "../../core/plan.ts";
import { type KeptDraft, openDrafts, passingShelf, sortDrafts } from "./drafts.ts";

const pauseMilliseconds = 300;

export type Trouble =
  | { readonly kind: "unreachable"; readonly error: unknown }
  | { readonly kind: "taken over"; readonly reason: string };

const post = (address: string, content: unknown, signal?: AbortSignal): Promise<Response> =>
  fetch(address, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(content),
    ...(signal && { signal }),
  });

async function refuseTrouble(response: Response): Promise<Response> {
  if (!response.ok) {
    throw new Error(await response.text());
  }
  return response;
}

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
  tell: (trouble: Trouble | undefined) => void,
): Promise<AnswerSaving> {
  const opened = await refuseTrouble(await post("/opening", {}));
  const { visit, edition, plan, answer: found }: Opening = await opened.json();
  const answer = answerTo(plan, plan.by, found);
  const drafts = openDrafts(plan.isPractice ? passingShelf() : localStorage, plan.id, edition);
  const place = drafts.placeOf(visit);
  const knows = new Set([answer.changedAt]);
  let newest = answer.changedAt;
  let isTakenOver = false;
  let unsaved: PromiseWithResolvers<void> | undefined;

  const saver: Saving<DesignAnswer> = saving({
    async send(content, signal) {
      knows.add(content.changedAt);
      const sent: Sent = { visit, edition, knows: [...knows], answer: content };
      try {
        const response = await post("/answer", sent, signal);
        if (response.status === takenOver) {
          isTakenOver = true;
          saver.node.hidden = true;
          tell({ kind: "taken over", reason: await response.text() });
          return;
        }
        await refuseTrouble(response);
      } catch (error) {
        tell({ kind: "unreachable", error });
        throw error;
      }
      if (newest === content.changedAt) {
        drafts.drop(place);
        unsaved?.resolve();
        unsaved = undefined;
      }
      tell(undefined);
    },
  });
  const save = (content: DesignAnswer): void => {
    newest = content.changedAt;
    unsaved ??= Promise.withResolvers();
    drafts.keep(place, { knows: [...knows], answer: content });
    if (!isTakenOver) {
      saver.give(content, content.isFinished ? 0 : pauseMilliseconds);
    }
  };

  const { goesOn, toAsk, done } = sortDrafts(drafts.all(), answer);
  if (goesOn) {
    save(goesOn.answer);
  }
  for (const old of [...done, ...(goesOn ? [goesOn] : [])]) {
    drafts.drop(old.place);
  }
  return {
    node: saver.node,
    plan,
    start: goesOn?.answer ?? answer,
    toAsk,
    save,
    allSaved: () => unsaved?.promise ?? Promise.resolve(),
    settle: (draft) => drafts.drop(draft.place),
  };
}
