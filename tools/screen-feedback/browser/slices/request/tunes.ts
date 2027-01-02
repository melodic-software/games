import { make, type PartsScreen } from "@melodic-software/design-system";
import { valueRow } from "@melodic-software/tuning-panel";
import { readSetting, type Value } from "@melodic-software/tuning-values/value.ts";
import { ValueBook } from "@melodic-software/tuning-values/value-store.ts";

import type { Answers, Settings } from "#core/answering.ts";
import type { FeedbackRequest, Step } from "#core/generated/feedback-request.ts";
import type { Setting } from "#core/page-value.ts";

import { button } from "../../keys.ts";
import { word } from "../../strings.ts";
import { slideOf } from "./slide.ts";

type KnownValue = NonNullable<FeedbackRequest["values"]>[string];
type NumberValue = Extract<KnownValue, { kind: "number" }>;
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
interface Control {
  readonly nodes: readonly HTMLElement[];
  show(setting: Setting): void;
}

const valueFrom = ({ css: _, ...value }: KnownValue): Value => ({
  ...value,
  group: "",
  now: value.start,
});

function numberControl(given: NumberValue, change: (setting: Setting) => void): Control {
  const { label, start, min, max, step } = given;
  const value = valueFrom(given);
  const slide = slideOf({
    name: label,
    scale: { min, max, step },
    start,
    help: word("request.tuneHelp"),
    read: (next) => readSetting(value, next),
    change,
  });
  return {
    nodes: [make("h3", {}, label), slide.node],
    show: (setting) => slide.show(Number(setting)),
  };
}

function rowControl(
  screen: Given["screen"],
  given: KnownValue,
  change: (setting: Setting) => void,
): Control {
  const spot = { subject: "request", id: "value" };
  const values = { [spot.id]: valueFrom(given) };
  const book = new ValueBook([{ format: "values", version: 1, subject: spot.subject, values }]);
  const row = valueRow(screen, { book, spot });
  row.node.title = word("request.tuneHelp");
  let shown: Setting = given.start;
  book.onChange(() => {
    row.show();
    const now = book.now(spot);
    if (now !== shown) {
      change(now);
    }
  });
  return {
    nodes: [row.node],
    show(setting) {
      shown = setting;
      book.set(spot, setting);
      book.settle();
      row.show();
    },
  };
}

export function tunesOf({ screen, values, step, tune }: Given): Tunes {
  const rows = (step.tunes ?? []).flatMap((id) => {
    const value = values[id];
    if (!value) {
      return [];
    }
    const { start } = value;
    const change = (setting: Setting): void => tune(id, [start, setting]);
    const control =
      value.kind === "number" ? numberControl(value, change) : rowControl(screen, value, change);
    const startInWords = readSetting(valueFrom(value), start);
    const keep = button(
      { words: word("request.keep", { setting: startInWords }), help: word("request.keepHelp") },
      () => change(start),
      "small",
    );
    const node = make("div", { class: "tune" }, ...control.nodes, keep);
    return [{ id, start, startInWords, control, keep, node }];
  });
  const [first] = rows;
  return {
    nodes: rows.map(({ node }) => node),
    hint: first ? word("request.moveOrKeep", { setting: first.startInWords }) : "",
    show(answers, onPage) {
      const tuned = answers.flatMap((one) => ("tuned" in one ? one.tuned : []));
      for (const { id, start, control, keep } of rows) {
        control.show(onPage[id] ?? start);
        const isKept = tuned.some(({ value, to }) => value === id && to === start);
        keep.ariaPressed = String(isKept);
      }
    },
  };
}
