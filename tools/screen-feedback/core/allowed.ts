export interface OneOf {
  readonly oneOf: readonly { readonly const: string | boolean; readonly title: string }[];
}
export interface Range {
  readonly minimum: number;
  readonly maximum: number;
  readonly multipleOf?: number;
  readonly "x-unit": string;
}
export type Allowed = OneOf | Range;

export function isAllowed(rule: Allowed, value: unknown): boolean {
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
  if ("oneOf" in rule) {
    return rule.oneOf.map((one) => one.const).join(", ");
  }
  const { minimum, maximum, multipleOf } = rule;
  return multipleOf === undefined
    ? `${minimum} to ${maximum}`
    : `${minimum} to ${maximum} in steps of ${multipleOf}`;
}
