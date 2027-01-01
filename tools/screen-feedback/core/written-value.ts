import type { OneOf } from "./allowed.ts";

export const optionCalled = (text: string, rule: object): string | boolean | undefined =>
  "oneOf" in rule
    ? (rule as OneOf).oneOf.find((one) => String(one.const) === text)?.const
    : undefined;

export function readAs(rule: object | undefined, text: string): unknown {
  const option = rule && optionCalled(text, rule);
  if (option !== undefined) {
    return option;
  }
  if (rule && "items" in rule) {
    return text.split(",").map((one) => one.trim());
  }
  const isNumber = rule && "minimum" in rule && text.trim() !== "";
  return isNumber && !Number.isNaN(Number(text)) ? Number(text) : text;
}
