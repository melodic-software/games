import { saveQueue } from "@melodic-software/design-system";

import { newResponse } from "#core/annotation.ts";
import { type Answers, onlyNew } from "#core/answering.ts";
import { contentOf, type Edit } from "#core/edit.ts";
import type { Response } from "#core/generated/feedback-log.ts";
import { Refused } from "#core/refused.ts";
import { isEmptyResponse, newestAnswers } from "#core/response.ts";

import type { Desk } from "../../slice.ts";

const retryMilliseconds = 2000;

interface Given {
  readonly session: Desk<"keep" | "drop">["session"];
  readonly responses: Desk["responses"];
  readonly request: string;
  readonly failed: (error: unknown) => void;
}

export function keepAnswers({ session, responses, request, failed }: Given) {
  let sent: Answers = [];
  let own: Response | undefined;
  let storedAs: string | undefined;
  let seen: string | undefined;
  let hasFailed = false;
  const written = new Set<string>();

  const editOf = (item: Response): Edit<Response> => ({
    item,
    ...(storedAs !== undefined && { basedOn: storedAs }),
  });
  async function store(item: Response): Promise<void> {
    const isEmpty = isEmptyResponse(item);
    await (isEmpty ? session.drop(editOf(item)) : session.keep(editOf(item)));
    storedAs = isEmpty ? undefined : contentOf(item);
    if (own === item) {
      responses.release(item.id);
    }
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
          responses.release(item.id);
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
    written.add(contentOf(own));
    queue.give(own);
    responses.hold({ ...editOf(own), unanswered: [...written] });
    return own;
  }

  return {
    now,
    hasUnsent: (): boolean => own !== undefined && !isEmptyResponse(own),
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
