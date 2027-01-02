import schema from "../schemas/feedback-settings.schema.json" with { type: "json" };
import { type Given, isRecord } from "./window-placements.ts";

export type CommentKinds = Readonly<Record<string, string>>;

const { commentKinds: rule } = schema.properties;
const idOfKind = new RegExp(rule.propertyNames.pattern);
const labelOfKind = new RegExp(rule.additionalProperties.pattern);
export const nameOfKinds = "commentKinds";
export const exampleOfKinds = "fix=Fix, idea=Idea";

function areKinds(value: unknown): value is CommentKinds {
  const kinds = isRecord(value) ? Object.entries(value) : [];
  return (
    kinds.length >= rule.minProperties &&
    kinds.length <= rule.maxProperties &&
    kinds.every(
      ([id, label]) =>
        idOfKind.test(id) &&
        typeof label === "string" &&
        label.length <= rule.additionalProperties.maxLength &&
        labelOfKind.test(label),
    )
  );
}
export const mistakeInKinds = (value: unknown): string | undefined =>
  areKinds(value)
    ? undefined
    : `"${nameOfKinds}" cannot be ${JSON.stringify(value)}. It is two to seven kinds, each an id with its label: ${exampleOfKinds}.`;

export const kindsIn = (ofLayers: readonly (Given | undefined)[]): CommentKinds | undefined =>
  ofLayers.map((given) => given?.[nameOfKinds]).findLast(areKinds);

export const readKinds = (text: string): Given =>
  Object.fromEntries(
    text.split(",").map((kind) => {
      const [id = "", ...label] = kind.split("=");
      return [id.trim(), label.join("=").trim()];
    }),
  );
