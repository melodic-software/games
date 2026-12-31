import { type Fault, faultWithNames } from "./mistake.ts";
import { type NumberRange, rangeInWords, whyEmpty, whyNotInRange } from "./number-range.ts";

export type Setting = number | boolean | string;

export interface PageValue extends NumberRange {
  readonly kind: "number" | "switch" | "choice" | "color";
  readonly options?: readonly string[];
}
export type PageValues = Readonly<Record<string, PageValue>>;

type Rule = (value: PageValue, setting: Setting) => Fault | undefined;

export const colorInWords = "# and six digits, each 0 to 9 or a to f";
const isColor = (setting: Setting): boolean => /^#[0-9a-f]{6}$/.test(String(setting));
const written = (setting: Setting): string => JSON.stringify(setting);

const rules: Readonly<Record<PageValue["kind"], Rule>> = {
  number(range, setting) {
    if (typeof setting !== "number") {
      return { reason: `${written(setting)} is no number.`, allowed: rangeInWords(range) };
    }
    return whyEmpty(range) ? undefined : whyNotInRange(range, setting);
  },
  switch: (_value, setting) =>
    typeof setting === "boolean"
      ? undefined
      : faultWithNames(`${written(setting)} is neither on nor off.`, ["true", "false"]),
  choice: ({ options = [] }, setting) =>
    options.some((option) => option === setting)
      ? undefined
      : faultWithNames(`${written(setting)} is no option of this value.`, options),
  color: (_value, setting) =>
    isColor(setting)
      ? undefined
      : { reason: `${written(setting)} is no color.`, allowed: colorInWords },
};

export const whyUnfit: Rule = (value, setting) => rules[value.kind](value, setting);
