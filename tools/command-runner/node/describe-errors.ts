import type { ErrorObject } from "ajv/dist/2020.js";

function detailOf({ keyword, params, parentSchema }: ErrorObject): string {
  if (keyword === "additionalProperties") {
    const known = Object.keys(parentSchema?.["properties"] ?? {}).join(", ");
    return `: "${params["additionalProperty"]}"${known && ` (known: ${known})`}`;
  }
  return keyword === "enum" ? `: ${params["allowedValues"].join(", ")}` : "";
}

/** Names what is wrong, with what would be right. The Ajv that found the errors needs "verbose" for it. */
export const describeErrors = (
  errors: readonly ErrorObject[] | null | undefined,
  subject: string,
): string =>
  (errors ?? [])
    .map((error) => `${subject}${error.instancePath} ${error.message}${detailOf(error)}`)
    .join("; ");
