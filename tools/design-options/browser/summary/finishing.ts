import type { AnswerSaving } from "../answer/save-answer.ts";
import type { openSession } from "../answer/session.ts";
import type { View } from "../navigation/header.ts";
import { endingOf } from "./confirmation-page.ts";

interface Given {
  readonly saver: Pick<AnswerSaving, "plan" | "allSaved">;
  readonly session: ReturnType<typeof openSession>;
  readonly page: HTMLElement;
  readonly hang: (ending: HTMLElement) => void;
  readonly viewNow: () => View;
  readonly goOn: () => void;
}

/** The last page. It says that all is saved, so it comes only when the file has everything. */
export function openFinishing({ saver, session, page, hang, viewNow, goOn }: Given) {
  let ending: ReturnType<typeof endingOf> | undefined;

  function leave(): void {
    ending?.dispose();
    ending?.node.remove();
    ending = undefined;
    page.hidden = false;
  }
  function show(): void {
    ending = endingOf(saver.plan, session.now, () => {
      leave();
      goOn();
    });
    page.hidden = true;
    hang(ending.node);
  }
  async function endOnceSaved(): Promise<void> {
    const before = viewNow();
    await saver.allSaved();
    if (session.now.isFinished && viewNow() === before && !ending) {
      show();
    }
  }
  return {
    get isShown(): boolean {
      return ending !== undefined;
    },
    leave,
    endOnceSaved,
    finish(): void {
      session.write((answer) => Object.assign(answer, { isFinished: true }));
      void endOnceSaved();
    },
  };
}
