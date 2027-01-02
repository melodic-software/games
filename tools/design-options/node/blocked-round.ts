import { Refusal } from "@melodic-software/local-web-server";

import { blocked } from "../core/conflict-status.ts";
import words from "./design-options.en.json" with { type: "json" };
import type { RoundGiven } from "./plan-round.ts";

const undoOrRename = "Undo this change, or give the round another id, and open it again.";

export class BlockedRound extends Error {
  readonly exitCode = 2;
  readonly reason: string;

  /** The reason goes on after "because". */
  constructor(
    { plan, file }: Pick<RoundGiven, "plan" | "file">,
    { reason, wayOut = undoOrRename }: { readonly reason: string; readonly wayOut?: string },
  ) {
    super(`${plan.title} cannot go on, because ${reason}. ${wayOut} The answer: ${file}`);
    this.reason = reason;
  }
}

/** Lets the agent hear why the round is blocked, and gives the page the same reason. */
export function refuseBlocked(error: unknown, tell: (text: string) => void): never {
  if (error instanceof BlockedRound) {
    tell(error.message);
    throw new Refusal(words.blocked.replace("{reason}", error.reason), blocked);
  }
  throw error;
}
