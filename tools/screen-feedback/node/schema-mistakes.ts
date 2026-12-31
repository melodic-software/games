import type { ErrorObject } from "ajv/dist/2020.js";

import { type Fault, faultWithNames, type Mistake } from "../core/mistake.ts";
import { colorInWords } from "../core/page-value.ts";
import schema from "../schemas/feedback-request.schema.json" with { type: "json" };

const { $defs, properties } = schema;
const colorOfValue = $defs.value.oneOf.find((one) => one.properties.kind.const === "color");

export const wordsForPatterns: Readonly<Record<string, string>> = {
  [properties.title.pattern]: "one line that is not empty",
  [properties.purpose.pattern]: "a text that is not empty",
  [$defs.id.pattern]:
    "1 to 40 small letters from a to z, digits and hyphens, with no hyphen in front",
  [$defs.requestId.pattern]:
    "1 to 40 small letters from a to z, digits and hyphens, with no hyphen in front, and not c with a number, which is the key of a comment",
  [$defs.valueId.pattern]:
    "1 to 40 letters from a to z, small or large, digits and hyphens, with a letter in front",
  [$defs.css.pattern]:
    "a custom property such as --card-gap, or an attribute that begins with data-control-, in small letters, digits and hyphens",
  [$defs.step.properties.page.pattern]:
    "an address on the same site without spaces, which begins with one slash, a question mark or a number sign",
  [$defs.option.properties.picture.pattern]:
    "a path to a png, jpg, jpeg or webp file below the folder of the request, in letters from a to z, digits, dots, hyphens, underscores and slashes",
  [colorOfValue?.properties.start.pattern ?? ""]: colorInWords,
};

interface Branch {
  readonly $ref?: string;
  readonly properties?: { readonly kind: { readonly const: string } };
}
const definitions: Readonly<Record<string, Branch>> = $defs as Readonly<Record<string, object>>;
function kindOfBranch({ $ref = "", properties: own }: Branch): string {
  const named = definitions[$ref.replace("#/$defs/", "")];
  return (own ?? named?.properties)?.kind.const ?? "";
}

const explanations: Readonly<Record<string, (error: ErrorObject) => Fault>> = {
  required: () => ({ reason: "It is missing." }),
  additionalProperties: ({ parentSchema }) =>
    faultWithNames("There is no such field here.", Object.keys(parentSchema?.properties)),
  const: ({ params }) => ({
    reason: "It has another value than the format.",
    allowed: JSON.stringify(params.allowedValue),
  }),
  enum: ({ params }) => faultWithNames("It is not one of the names here.", params.allowedValues),
  pattern: ({ params }) => ({
    reason: "It is not written as it has to be.",
    allowed: wordsForPatterns[params.pattern] ?? "what the schema describes",
  }),
  anyOf: ({ schema: ways }) =>
    faultWithNames(
      "It needs at least one more field.",
      (ways as { required: string[] }[]).flatMap(({ required }) => required),
    ),
  discriminator: ({ params, parentSchema }) =>
    faultWithNames(
      params.tagValue === undefined
        ? "It is missing."
        : `There is no kind ${JSON.stringify(params.tagValue)}.`,
      parentSchema?.oneOf.map(kindOfBranch),
    ),
};

const plainName = /^[\w$-]+$/;
const index = /^\d+$/;
function written(name: string): string {
  if (index.test(name)) {
    return `[${name}]`;
  }
  return plainName.test(name) ? `.${name}` : `[${JSON.stringify(name)}]`;
}

export const wholeRequest = "the request";
function placeOf({ instancePath, propertyName, params }: ErrorObject): string {
  const above = instancePath
    .split("/")
    .slice(1)
    .map((name) => name.replaceAll("~1", "/").replaceAll("~0", "~"));
  const field: string | undefined =
    propertyName ?? params.missingProperty ?? params.additionalProperty ?? params.tag;
  const names = field === undefined ? above : [...above, field];
  return names.map(written).join("").replace(/^\./, "") || wholeRequest;
}

const isSaidByAnother = ({ keyword, schemaPath }: ErrorObject): boolean =>
  keyword === "propertyNames" || schemaPath.includes("/anyOf/");

export const mistakesOfSchema = (errors: readonly ErrorObject[]): Mistake[] =>
  errors
    .filter((error) => !isSaidByAnother(error))
    .map((error) => ({
      place: placeOf(error),
      ...(explanations[error.keyword]?.(error) ?? { reason: `It ${error.message}.` }),
    }));
