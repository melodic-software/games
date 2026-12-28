const renamed: ReadonlyMap<unknown, string> = new Map([
  ["picture-brief", "image-brief"],
  ["picture-record", "image-pick-tally"],
  ["picture-pick", "image-pick"],
  ["picture-tally", "image-ranking-tally"],
  ["picture-ranking", "image-ranking"],
  ["picture-round", "image-round"],
  ["view-try", "multi-view-attempt"],
  ["view-tries", "multi-view-attempts"],
  ["views-brief", "multi-view-brief"],
  ["chosen-views", "multi-view-selection"],
  ["things", "scene-objects"],
  ["news", "tool-event"],
  ["look-answer", "design-answer"],
  ["look-talk", "design-round-message"],
  ["look-round", "design-round"],
  ["compared-pictures", "compared-images"],
]);

/** A document, and every document inside it, under the format names of today. Older files stay readable. */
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
