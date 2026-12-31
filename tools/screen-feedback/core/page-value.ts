import { fitting, type Setting, type Value } from "@melodic-software/tuning-values/value.ts";

import type { Fault } from "./mistake.ts";
import { rangeInWords, whyEmpty, whyNotInRange } from "./number-range.ts";

export type { Setting };
export type PageValue = Pick<Value, "kind" | "min" | "max" | "step" | "options">;
export type PageValues = Readonly<Record<string, PageValue>>;

export const colorInWords = "# and six digits, each 0 to 9 or a to f";
const allowedIn: Readonly<Record<PageValue["kind"], (value: PageValue) => string>> = {
  number: rangeInWords,
  switch: () => "true, false",
  choice: ({ options = [] }) => options.join(", "),
  color: () => colorInWords,
};

export function whyUnfit(value: PageValue, setting: Setting): Fault | undefined {
  if (value.kind === "number" && typeof setting === "number") {
    return whyEmpty(value) ? undefined : whyNotInRange(value, setting);
  }
  return fitting(value, setting) === setting
    ? undefined
    : {
        reason: `${JSON.stringify(setting)} does not fit this value.`,
        allowed: allowedIn[value.kind](value),
      };
}
