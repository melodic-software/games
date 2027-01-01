import { Ajv2020 } from "ajv/dist/2020.js";

import type { FeedbackRequest } from "../core/generated/feedback-request.ts";
import schema from "../schemas/feedback-request.schema.json" with { type: "json" };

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

export const checker = new Ajv2020({
  allErrors: true,
  allowUnionTypes: true,
  discriminator: true,
  verbose: true,
  code: { source: true, esm: true },
});
export const fitsSchema = checker.compile<FeedbackRequest>(schemaThatReadsTheKindFirst);
