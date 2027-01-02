const renamed: ReadonlyMap<unknown, string> = new Map([
  ["things", "scene-objects"],
  ["news", "tool-event"],
  ["look-answer", "design-answer"],
  ["look-talk", "design-round-message"],
  ["look-round", "design-round"],
  ["compared-pictures", "compared-images"],
]);

export function withTodaysNames<Value>(value: Value): Value {
  if (Array.isArray(value)) {
    return value.map(withTodaysNames) as Value;
  }
  if (typeof value !== "object" || value === null) {
    return value;
  }
  const entries = Object.entries(value).map(([name, part]) => [
    name,
    (name === "format" && renamed.get(part)) || withTodaysNames(part),
  ]);
  return Object.fromEntries(entries) as Value;
}
