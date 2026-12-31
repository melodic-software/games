import { Refused } from "../core/refused.ts";
import type { Protocol } from "./protocol.ts";

// Why: what the person sends waits for its pictures.
const patienceMilliseconds = 2500;

interface Hiding {
  hide(withMarks: boolean, isTooLate: AbortSignal): Promise<boolean>;
  show(): Promise<boolean>;
}

/**
 * Takes pictures of a window as the person sees it, without the tool and without secrets, in Base64.
 * It is given what hides them in every document and shows them again. Both say if all was hidden for sure.
 */
export function openCamera({ hide, show }: Hiding) {
  let last: Promise<unknown> = Promise.resolve();

  async function takeNow(protocol: Protocol, withMarks: boolean): Promise<string> {
    const limit = AbortSignal.timeout(patienceMilliseconds);
    const isTooLate = new Promise<undefined>((resolve) => {
      limit.addEventListener("abort", () => resolve(undefined));
    });
    const isHidden = await Promise.race([hide(withMarks, limit), isTooLate]);
    // Why: the browser takes the whole window. A part of it would move the page in front of the person.
    const picture =
      isHidden &&
      (await Promise.race([
        protocol
          .send<{ data: string }>("Page.captureScreenshot", {
            format: "png",
            optimizeForSpeed: true,
          })
          .catch(() => undefined),
        isTooLate,
      ]));
    const isStillHidden = await Promise.race([show(), isTooLate]);
    if (!picture || !isStillHidden) {
      const isUnproven = isHidden === false || isStillHidden === false;
      throw new Refused("no-picture", isUnproven ? "private" : "late");
    }
    return picture.data;
  }
  return {
    take(protocol: Protocol, withMarks: boolean): Promise<string> {
      // Why: what comes back after one picture would be in the next.
      const taken = last.then(() => takeNow(protocol, withMarks));
      last = taken.catch(() => undefined);
      return taken;
    },
  };
}
