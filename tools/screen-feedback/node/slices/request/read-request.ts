import { mistakesIn } from "#core/check-request.ts";
import type { FeedbackRequest } from "#core/generated/feedback-request.ts";
import type { Mistake } from "#core/mistake.ts";
import type { PageValues } from "#core/page-value.ts";

import { WrongRequest } from "../../responses.ts";
import { fitsSchema } from "./check-request-schema.ts";
import { mistakesOfSchema, wholeRequest } from "./schema-mistakes.ts";

const lineFor = ({ place, reason, allowed }: Mistake): string =>
  `${place}: ${reason}${allowed === undefined ? "" : ` Allowed: ${allowed}.`}`;

export class RequestNotReadable extends WrongRequest {
  readonly mistakes: readonly Mistake[];

  constructor(mistakes: readonly Mistake[]) {
    super(
      ["Nothing was shown. Correct the feedback request first:", ...mistakes.map(lineFor)].join(
        "\n",
      ),
    );
    this.mistakes = mistakes;
  }
}

function parsed(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch (error) {
    const inOneLine = (error as Error).message.replaceAll(/\s+/g, " ");
    throw new RequestNotReadable([
      { place: wholeRequest, reason: `It is not written in JSON: ${inOneLine}.` },
    ]);
  }
}

export function readRequest(json: string, handedOver?: PageValues): FeedbackRequest {
  const request = parsed(json);
  if (!fitsSchema(request)) {
    throw new RequestNotReadable(mistakesOfSchema(fitsSchema.errors ?? []));
  }
  const mistakes = mistakesIn(request, handedOver);
  if (mistakes.length > 0) {
    throw new RequestNotReadable(mistakes);
  }
  return request;
}
