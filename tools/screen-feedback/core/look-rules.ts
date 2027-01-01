import schema from "../schemas/feedback-theme.schema.json" with { type: "json" };
import type { OneOf, Range } from "./allowed.ts";
import type { LookValues } from "./ready-made.ts";

export type Look = Required<LookValues>;
export type LookName = keyof Look;

interface About {
  readonly title: string;
  readonly description: string;
  readonly "x-group"?: string;
}
interface Choice extends About, OneOf {
  readonly default: string | boolean;
}
interface Amount extends About, Range {
  readonly default: number;
  readonly multipleOf: number;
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

const { look, color } = schema.$defs;
export const rulesOfLook: Readonly<Record<LookName, Rule>> = look.properties;
export const lookRules = Object.entries(rulesOfLook) as [LookName, Rule][];
export const lookNames = lookRules.map(([name]) => name);
export const isLook = (name: string): name is LookName => Object.hasOwn(rulesOfLook, name);

const formOfColor = new RegExp(color.pattern);
export const isColor = (value: unknown): boolean =>
  typeof value === "string" && formOfColor.test(value);
