import type { Fault } from "../mistake.ts";
import type { Given } from "./kind.ts";

export const whyAnswerIsTooMuch = ({ answer }: Given, instead: string): Fault | undefined =>
  answer === undefined
    ? undefined
    : { reason: `This question takes no "answer": it is answered by ${instead}.` };
