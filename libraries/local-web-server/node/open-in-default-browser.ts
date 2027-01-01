import { spawn } from "node:child_process";
import { once } from "node:events";

import words from "./local-web-server.en.json" with { type: "json" };
import type { LocalServer } from "./serve-locally.ts";

const patienceMilliseconds = 10_000;
const ownAddress = /^http:\/\/(?:127\.0\.0\.1|[a-z](?:[a-z\d-]{0,61}[a-z\d])?\.localhost):\d+\/$/;

/**
 * xdg-open also reaches the browser of Windows from WSL. Each gets the address without a shell.
 * Why rundll32: Microsoft documents ShellExecute, which Node cannot call without a native addon or a
 * script shell, so rundll32 stays, although its failures go unnoticed.
 */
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
  // Why: node's test runner sets NODE_TEST_WORKER_ID for test files, so no test can forget to say no.
  if (!isWanted || process.env["CI"] || process.env["NODE_TEST_WORKER_ID"]) {
    return;
  }
  if (!(await hasOpened(address))) {
    say(words.openByHand);
  }
}

async function hasOpened(address: string): Promise<boolean> {
  const [program, args] = openerFor(address);
  // Why: an opener can stay as long as the browser it started, so it gets a group of its own and is never stopped.
  const opener = spawn(program, args, { detached: true, stdio: "ignore" });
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
