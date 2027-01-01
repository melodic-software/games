import { saveQueue } from "@melodic-software/design-system";

import { newResponse } from "#core/annotation.ts";
import { type Answers, onlyNew } from "#core/answering.ts";
import { contentOf } from "#core/edit.ts";
import type { Response } from "#core/generated/feedback-log.ts";
import { Refused } from "#core/refused.ts";
import { newestAnswers } from "#core/response.ts";

import type { Desk } from "../../slice.ts";

const retryMilliseconds = 2000;

interface Given {
  readonly session: Desk<"keep" | "drop">["session"];
  readonly request: string;
  readonly failed: (error: unknown) => void;
}

export function keepAnswers({ session, request, failed }: Given) {
  let sent: Answers = [];
  let own: Response | undefined;
  let storedAs: string | undefined;
  let seen: string | undefined;
  let hasFailed = false;
  const written = new Set<string>();

  const isEmpty = ({ "sf:response": { isFinished, answers } }: Response): boolean =>
    !isFinished && answers.length === 0;
  async function store(item: Response): Promise<void> {
    const edit = { item, ...(storedAs !== undefined && { basedOn: storedAs }) };
    const content = contentOf(item);
    written.add(content);
    await (isEmpty(item) ? session.drop(edit) : session.keep(edit));
    storedAs = isEmpty(item) ? undefined : content;
  }
  const queue = saveQueue<Response>({
    retryMilliseconds,
    retrying: () => failed(undefined),
    async send([item]) {
      try {
        await store(item);
      } catch (error) {
        if (error instanceof Refused) {
          hasFailed = true;
          failed(error);
          return "stop";
        }
        throw error;
      }
      hasFailed = false;
      return "saved";
    },
  });
  const now = (): Answers => newestAnswers([...sent, ...(own?.["sf:response"].answers ?? [])]);
  function write(answers: Answers, isFinished: boolean): Response {
    const said = { isFinished, answers: [...onlyNew(sent, answers)] };
    own = own ? { ...own, "sf:response": said } : newResponse(request, said);
    queue.give(own);
    return own;
  }

  return {
    now,
    hasUnsent: (): boolean => own !== undefined && !isEmpty(own),
    follow(counted: Answers, stored: Response | undefined): void {
      sent = counted;
      const content = contentOf(stored);
      if (content === seen) {
        return;
      }
      seen = content;
      const isEcho = content !== undefined && written.has(content);
      if (!isEcho && (hasFailed || !queue.pending)) {
        own = stored;
        storedAs = content;
      }
    },
    change: (answers: Answers): void => void write(answers, false),
    async finish(isFinished: boolean): Promise<string | undefined> {
      const { id } = write(now(), isFinished);
      await queue.settled();
      return hasFailed ? undefined : id;
    },
    stop: (): void => void queue.settled().then(() => queue.dispose()),
  };
}
export type KeptAnswers = ReturnType<typeof keepAnswers>;
