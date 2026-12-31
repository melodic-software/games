import schema from "../schemas/feedback-theme.schema.json" with { type: "json" };
import type { LookValues } from "./ready-made.ts";

export type Look = Required<LookValues>;
export type LookName = keyof Look;

interface About {
  readonly title: string;
  readonly description: string;
  readonly "x-group"?: string;
}
interface Choice extends About {
  readonly default: string | boolean;
  readonly oneOf: readonly { readonly const: string | boolean; readonly title: string }[];
}
interface Amount extends About {
  readonly default: number;
  readonly minimum: number;
  readonly maximum: number;
  readonly multipleOf: number;
  readonly "x-unit": string;
}
interface ColorByHand extends About {
  readonly default: string;
  readonly anyOf: readonly object[];
}
interface NameOfTheme extends About {
  readonly default: string;
  readonly $ref: string;
}
export type Rule = Choice | Amount | ColorByHand | NameOfTheme;

export const optionCalled = (text: string, rule: Rule): string | boolean | undefined =>
  "oneOf" in rule ? rule.oneOf.find((one) => String(one.const) === text)?.const : undefined;

const { look, color } = schema.$defs;
export const rulesOfLook: Readonly<Record<LookName, Rule>> = look.properties;
export const lookRules = Object.entries(rulesOfLook) as [LookName, Rule][];
export const lookNames = lookRules.map(([name]) => name);
export const isLook = (name: string): name is LookName => Object.hasOwn(rulesOfLook, name);

const formOfColor = new RegExp(color.pattern);
export const isColor = (value: unknown): boolean =>
  typeof value === "string" && formOfColor.test(value);
