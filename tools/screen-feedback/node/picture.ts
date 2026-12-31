import { Refused } from "../core/refused.ts";
import type { Protocol } from "./protocol.ts";

const patienceMilliseconds = 2500;
const tooLate = Symbol("too late");

type Step = "finding" | "hiding" | "capturing" | "showing";
interface Hiding {
  findClosedRoots(): Promise<boolean>;
  hide(withMarks: boolean): Promise<boolean>;
  show(): Promise<boolean>;
}

export function openCamera({ findClosedRoots, hide, show }: Hiding) {
  let lastTaken: Promise<unknown> = Promise.resolve();

  async function takeNow(protocol: Protocol, withMarks: boolean): Promise<string> {
    const limit = AbortSignal.timeout(patienceMilliseconds);
    const isOver = new Promise<typeof tooLate>((resolve) => {
      limit.addEventListener("abort", () => resolve(tooLate));
    });
    const waitedFor: Step[] = [];
    async function inTime<Answer>(step: Step, asked: Promise<Answer>): Promise<Answer | undefined> {
      const answer = await Promise.race([asked, isOver]);
      if (answer !== tooLate) {
        return answer;
      }
      waitedFor.push(step);
      return undefined;
    }

    const isFound = await inTime("finding", findClosedRoots());
    const isHidden = isFound && (await inTime("hiding", hide(withMarks)));
    const picture =
      isHidden &&
      (await inTime(
        "capturing",
        protocol
          .send<{ data: string }>("Page.captureScreenshot", {
            format: "png",
            optimizeForSpeed: true,
          })
          .catch(() => undefined),
      ));
    const isStillHidden = await inTime("showing", show());
    if (picture && isStillHidden) {
      return picture.data;
    }
    const [late] = waitedFor;
    if (late && isFound !== false && isHidden !== false) {
      throw new Refused("no-picture", `late-${late}`);
    }
    throw new Refused("no-picture", isHidden && isStillHidden ? "failed" : "private");
  }
  return {
    take(protocol: Protocol, withMarks: boolean): Promise<string> {
      const taken = lastTaken.then(() => takeNow(protocol, withMarks));
      lastTaken = taken.catch(() => undefined);
      return taken;
    },
  };
}
