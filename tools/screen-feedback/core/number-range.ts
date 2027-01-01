import type { Fault } from "./mistake.ts";

export interface NumberRange {
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
}

export function rangeInWords({ min, max, step }: NumberRange): string {
  const parts = [
    min !== undefined && `at least ${min}`,
    max !== undefined && `at most ${max}`,
    min !== undefined && step !== undefined && `in steps of ${step} from ${min}`,
  ];
  return ["a number", ...parts.filter(Boolean)].join(", ");
}

const isInside = (
  { min = Number.NEGATIVE_INFINITY, max = Number.POSITIVE_INFINITY }: NumberRange,
  value: number,
): boolean => value >= min && value <= max;

const roundingsInOneCheck = 4;
function isOnStep({ min, step }: NumberRange, value: number): boolean {
  if (min === undefined || step === undefined) {
    return true;
  }
  const steps = (value - min) / step;
  const largestRounding =
    (roundingsInOneCheck * Number.EPSILON * (Math.abs(value) + Math.abs(min))) / step;
  return Math.abs(steps - Math.round(steps)) <= largestRounding;
}

export const whyEmpty = ({ min, max }: NumberRange): Fault | undefined =>
  min !== undefined && max !== undefined && min >= max
    ? { reason: `The min ${min} is not below the max ${max}.`, allowed: `less than ${max}` }
    : undefined;

export function whyNotInRange(range: NumberRange, value: number): Fault | undefined {
  if (!isInside(range, value)) {
    return { reason: `${value} is outside min and max.`, allowed: rangeInWords(range) };
  }
  return isOnStep(range, value)
    ? undefined
    : { reason: `${value} is between two steps.`, allowed: rangeInWords(range) };
}
