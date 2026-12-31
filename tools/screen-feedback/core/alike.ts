import type { TextQuoteSelector } from "./generated/feedback-log.ts";

const number = String.raw`\p{Decimal_Number}+(?:[.,:]\p{Decimal_Number}+)*`;
const numbers = new RegExp(number, "gu");

export const hasNumber = (text: string): boolean => text.search(numbers) >= 0;
const withoutNumbers = (text: string): string => text.replaceAll(numbers, "0");
export type Fit = "same" | "alike";
export const isAlike = (one: string, other: string): boolean =>
  one === other || withoutNumbers(one) === withoutNumbers(other);

const patternOf = (text: string): string => text.split(numbers).map(RegExp.escape).join(number);
export const patternAlike = (
  { prefix = "", exact, suffix = "" }: TextQuoteSelector,
  flags: "g" | "y",
): RegExp =>
  new RegExp(`(?<=${patternOf(prefix)})${patternOf(exact)}(?=${patternOf(suffix)})`, `u${flags}`);
