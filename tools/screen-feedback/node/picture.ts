import { setTimeout } from "node:timers/promises";

import { Refused } from "../core/refused.ts";
import type { Protocol } from "./protocol.ts";

const patienceMilliseconds = 2000;

/**
 * Takes pictures of a window as the person sees it, without the tool and without secrets, in Base64.
 * It is given what makes a call to the tool in every document, and says if each of them answered yes.
 */
export function openCamera(inEachDocument: (call: string) => Promise<boolean>) {
  let last: Promise<unknown> = Promise.resolve();

  async function takeNow(protocol: Protocol, withMarks: boolean): Promise<string> {
    const isHidden = await inEachDocument(`hide(${withMarks})`);
    // Why: the browser takes the whole window. A part of it would move the page in front of the person.
    const picture = await Promise.race([
      protocol
        .send<{ data: string }>("Page.captureScreenshot", { format: "png", optimizeForSpeed: true })
        .catch(() => undefined),
      setTimeout(patienceMilliseconds, undefined, { ref: false }),
    ]);
    const isStillHidden = await inEachDocument("show()");
    if (!isHidden || !picture || !isStillHidden) {
      throw new Refused("no-picture", "");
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
