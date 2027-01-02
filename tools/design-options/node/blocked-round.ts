import type { RoundGiven } from "./plan-round.ts";

export class BlockedRound extends Error {
  readonly exitCode = 2;
  readonly reason: string;

  constructor({ plan, file }: Pick<RoundGiven, "plan" | "file">, reason: string) {
    super(
      `${plan.title} cannot go on. ${reason} Undo this change, or give the round another id, and open it again. The answer: ${file}`,
    );
    this.reason = reason;
  }
}
