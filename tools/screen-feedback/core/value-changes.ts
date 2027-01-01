import type { Setting, Values } from "@melodic-software/tuning-values/value.ts";

import type { Comment, Reply } from "./generated/feedback-log.ts";

type Part = Comment["body"][number];
export type ValueChangesText = Extract<Part, { format: "application/json"; purpose: "editing" }>;
export interface ValueChange {
  readonly value: string;
  readonly label: string;
  readonly from: Setting;
  readonly to: Setting;
}

const areValueChanges = (part: Part): part is ValueChangesText =>
  part.type === "TextualBody" && "format" in part && part.format === "application/json";

export const changesIn = ({ values }: Values): ValueChange[] =>
  Object.entries(values)
    .filter(([, { start, now }]) => start !== now)
    .map(([value, { label, start: from, now: to }]) => ({ value, label, from, to }));

export const valueChangesOf = ({ body }: Comment | Reply): readonly ValueChange[] =>
  (body as readonly Part[])
    .filter(areValueChanges)
    .flatMap(({ value }) => JSON.parse(value) as ValueChange[]);

export const withValueChanges = (comment: Comment, changes: readonly ValueChange[]): Comment => ({
  ...comment,
  body: [
    ...comment.body.filter((part) => !areValueChanges(part)),
    ...(changes.length > 0
      ? [
          {
            type: "TextualBody",
            purpose: "editing",
            format: "application/json",
            value: JSON.stringify(changes),
          } as const,
        ]
      : []),
  ],
});
