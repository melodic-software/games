import type { TextQuoteSelector } from "./generated/feedback-log.ts";

// Why: a price or a time is one number, and so is one that grows from 999 to 1,000.
const number = String.raw`\p{Decimal_Number}+(?:[.,:]\p{Decimal_Number}+)*`;
const numbers = new RegExp(number, "gu");

export const hasNumber = (text: string): boolean => text.search(numbers) >= 0;
const withoutNumbers = (text: string): string => text.replaceAll(numbers, "0");
/** Alike: the same but for the numbers. */
export type Fit = "same" | "alike";
/** Whether two texts say the same but for their numbers, as a score does that counts up. */
export const isAlike = (one: string, other: string): boolean =>
  one === other || withoutNumbers(one) === withoutNumbers(other);

const patternOf = (text: string): string => text.split(numbers).map(RegExp.escape).join(number);
/** Finds the words of a quote where they stand between the same words, each with any numbers. */
export const patternAlike = (
  { prefix = "", exact, suffix = "" }: TextQuoteSelector,
  flags: "g" | "y",
): RegExp =>
  new RegExp(`(?<=${patternOf(prefix)})${patternOf(exact)}(?=${patternOf(suffix)})`, `u${flags}`);
