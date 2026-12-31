import { Ajv2020 } from "ajv/dist/2020.js";

import { mistakesIn } from "../core/check-request.ts";
import type { FeedbackRequest } from "../core/generated/feedback-request.ts";
import type { Mistake } from "../core/mistake.ts";
import type { PageValues } from "../core/page-value.ts";
import schema from "../schemas/feedback-request.schema.json" with { type: "json" };
import { NotReadable } from "./read-callouts.ts";
import { mistakesOfSchema, wholeRequest } from "./schema-mistakes.ts";

const lineFor = ({ place, reason, allowed }: Mistake): string =>
  `${place}: ${reason}${allowed === undefined ? "" : ` Allowed: ${allowed}.`}`;

export class RequestNotReadable extends NotReadable {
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

const idOfRequest = new RegExp(schema.$defs.requestId.pattern);
export const isIdOfRequest = (given: unknown): given is string =>
  typeof given === "string" && idOfRequest.test(given);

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

const { $defs } = schema;
const byItsKind = { type: "object", discriminator: { propertyName: "kind" } };
const schemaThatReadsTheKindFirst = {
  ...schema,
  $defs: {
    ...$defs,
    question: { ...$defs.question, ...byItsKind },
    value: { ...$defs.value, ...byItsKind },
  },
};

export function readRequest(json: string, handedOver?: PageValues): FeedbackRequest {
  const request = parsed(json);
  const checker = new Ajv2020({
    allErrors: true,
    allowUnionTypes: true,
    discriminator: true,
    verbose: true,
  });
  if (!checker.validate<FeedbackRequest>(schemaThatReadsTheKindFirst, request)) {
    throw new RequestNotReadable(mistakesOfSchema(checker.errors ?? []));
  }
  const mistakes = mistakesIn(request, handedOver);
  if (mistakes.length > 0) {
    throw new RequestNotReadable(mistakes);
  }
  return request;
}
