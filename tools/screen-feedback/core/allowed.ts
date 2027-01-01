export interface OneOf {
  readonly oneOf: readonly { readonly const: string | boolean; readonly title: string }[];
}
export interface Range {
  readonly minimum: number;
  readonly maximum: number;
  readonly multipleOf?: number;
  readonly "x-unit": string;
}
interface Names {
  readonly items: { readonly pattern: string };
}
export type Allowed = OneOf | Range | Names;

function areNames({ items }: Names, value: unknown): boolean {
  const pattern = new RegExp(items.pattern);
  return (
    Array.isArray(value) &&
    value.every((one) => typeof one === "string" && pattern.test(one)) &&
    new Set(value).size === value.length
  );
}

export function isAllowed(rule: Allowed, value: unknown): boolean {
  if ("items" in rule) {
    return areNames(rule, value);
  }
  if ("oneOf" in rule) {
    return rule.oneOf.some((one) => one.const === value);
  }
  const { minimum, maximum, multipleOf } = rule;
  return (
    typeof value === "number" &&
    value >= minimum &&
    value <= maximum &&
    (multipleOf === undefined || value % multipleOf === 0)
  );
}

export function saysAllowed(rule: Allowed): string {
  if ("items" in rule) {
    return "different names, with commas between them";
  }
  if ("oneOf" in rule) {
    return rule.oneOf.map((one) => one.const).join(", ");
  }
  const { minimum, maximum, multipleOf } = rule;
  return multipleOf === undefined
    ? `${minimum} to ${maximum}`
    : `${minimum} to ${maximum} in steps of ${multipleOf}`;
}
