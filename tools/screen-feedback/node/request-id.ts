import schema from "../schemas/feedback-request.schema.json" with { type: "json" };

const idOfRequest = new RegExp(schema.$defs.requestId.pattern);
export const isIdOfRequest = (given: unknown): given is string =>
  typeof given === "string" && idOfRequest.test(given);
