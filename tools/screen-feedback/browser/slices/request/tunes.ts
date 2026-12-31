import { make, type PartsScreen } from "@melodic-software/design-system";
import { type Value, ValueBook, valueRow } from "@melodic-software/tuning-panel";
import { readSetting } from "@melodic-software/tuning-values/value.ts";

import type { Answers, Settings } from "#core/answering.ts";
import type { FeedbackRequest, Step } from "#core/generated/feedback-request.ts";
import type { Setting } from "#core/page-value.ts";

import { cap } from "../../keys.ts";
import { word } from "../../strings.ts";

const subject = "request";

interface Given {
  readonly screen: Pick<PartsScreen, "wear">;
  readonly values: NonNullable<FeedbackRequest["values"]>;
  readonly step: Step;
  readonly tune: (value: string, change: readonly [Setting, Setting]) => void;
}
export interface Tunes {
  readonly nodes: readonly HTMLElement[];
  readonly hint: string;
  show(answers: Answers, onPage: Settings): void;
}

export function tunesOf({ screen, values, step, tune }: Given): Tunes {
  const known = (step.tunes ?? []).flatMap((id): (readonly [string, Value])[] => {
    const { css: _, ...value } = values[id] ?? {};
    return "kind" in value ? [[id, { ...value, group: "", now: value.start } as Value]] : [];
  });
  const list = {
    format: "values",
    version: 1,
    subject,
    values: Object.fromEntries(known),
  } as const;
  const book = new ValueBook([list]);
  let isShowing = false;
  let shown: Settings = {};
  const rows = known.map(([id, value]) => {
    const row = valueRow(screen, { book, spot: { subject, id } });
    const keep = cap(
      {
        words: word("request.keep", { setting: readSetting(value, value.start) }),
        help: word("request.keepHelp"),
      },
      () => tune(id, [value.start, value.start]),
      "small",
    );
    return {
      id,
      value,
      row,
      keep,
      node: make("div", { class: "tune", title: word("request.tuneHelp") }, row.node, keep),
    };
  });
  book.onChange(() => {
    for (const { id, value, row } of rows) {
      const now = book.now(row.spot);
      row.show();
      if (!isShowing && now !== shown[id]) {
        tune(id, [value.start, now]);
      }
    }
  });
  const [first] = known;
  return {
    nodes: rows.map(({ node }) => node),
    hint: first
      ? word("request.moveOrKeep", { setting: readSetting(first[1], first[1].start) })
      : "",
    show(answers, onPage) {
      shown = onPage;
      isShowing = true;
      const tuned = answers.flatMap((one) => ("tuned" in one ? one.tuned : []));
      for (const { id, value, row, keep } of rows) {
        book.set(row.spot, onPage[id] ?? value.start);
        book.settle();
        row.show();
        const isKept = tuned.some((one) => one.value === id && one.to === value.start);
        keep.ariaPressed = String(isKept);
      }
      isShowing = false;
    },
  };
}
