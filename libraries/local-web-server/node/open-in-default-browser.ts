import { spawn } from "node:child_process";
import { once } from "node:events";

import words from "./local-web-server.en.json" with { type: "json" };
import type { LocalServer } from "./serve-locally.ts";

const patienceMilliseconds = 10_000;
const livesOnAlone = { detached: true, stdio: "ignore" } as const;
const ownAddress = /^http:\/\/(?:127\.0\.0\.1|[a-z](?:[a-z\d-]{0,61}[a-z\d])?\.localhost):\d+\/$/;

function openerFor(address: string): readonly [string, readonly string[]] {
  switch (process.platform) {
    case "darwin":
      return ["open", [address]];
    case "win32":
      return ["rundll32", ["url.dll,FileProtocolHandler", address]];
    default:
      return ["xdg-open", [address]];
  }
}

/**
 * Shows the page of a local server to the person at this computer, in their own browser, which
 * nothing controls. It does nothing when `isWanted` is false, in CI and in tests. When the opener is
 * missing, fails or takes too long, it tells `say` that the person has to open the address by hand.
 */
export async function openInDefaultBrowser(
  { address }: Pick<LocalServer, "address">,
  say: (words: string) => void,
  isWanted = true,
): Promise<void> {
  if (!ownAddress.test(address)) {
    throw new Error(words.notOwnAddress.replace("{address}", address));
  }
  const { CI: isInCi, NODE_TEST_WORKER_ID: isInTest } = process.env;
  if (!isWanted || isInCi || isInTest) {
    return;
  }
  if (!(await hasOpened(address))) {
    say(words.openByHand);
  }
}

async function hasOpened(address: string): Promise<boolean> {
  const [program, args] = openerFor(address);
  const opener = spawn(program, args, livesOnAlone);
  const waiting = new AbortController();
  const impatient = setTimeout(() => waiting.abort(), patienceMilliseconds);
  try {
    const [exitCode] = await once(opener, "exit", { signal: waiting.signal });
    return exitCode === 0;
  } catch {
    opener.unref();
    return false;
  } finally {
    clearTimeout(impatient);
  }
}
