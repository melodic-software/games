import schema from "../schemas/feedback-log.schema.json" with { type: "json" };

const { maxLength, pattern } = schema.$defs.agentName;
const form = new RegExp(pattern, "u");
export const lettersOfAgentName = maxLength;
export const isAgentName = (given: string): boolean =>
  given.length <= maxLength && form.test(given);
