import { spawn } from "node:child_process";
import { once } from "node:events";

import words from "./local-web-server.en.json" with { type: "json" };
import type { LocalServer } from "./serve-locally.ts";

const patienceMilliseconds = 10_000;
const ownAddress = /^http:\/\/127\.0\.0\.1:\d+\/$/;

/** xdg-open also reaches the browser of Windows from WSL. Each gets the address without a shell. */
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
 * nothing controls. It does nothing in CI and in tests. It answers "failed" when the opener is
 * missing, fails or takes too long, and then the person has to open the address by hand.
 */
export async function openForPerson({
  address,
}: Pick<LocalServer, "address">): Promise<"opened" | "switched-off" | "failed"> {
  if (!ownAddress.test(address)) {
    throw new Error(words.notOwnAddress.replace("{address}", address));
  }
  // Why: node sets NODE_TEST_CONTEXT for test files, so that no test can forget to say no.
  if (process.env["CI"] || process.env["NODE_TEST_CONTEXT"]) {
    return "switched-off";
  }
  const [program, args] = openerFor(address);
  // Why: an opener can stay as long as the browser it started, so it gets a group of its own and is never stopped.
  const opener = spawn(program, args, { detached: true, stdio: "ignore" });
  const waiting = new AbortController();
  const impatient = setTimeout(() => waiting.abort(), patienceMilliseconds);
  try {
    const [exitCode] = await once(opener, "exit", { signal: waiting.signal });
    return exitCode === 0 ? "opened" : "failed";
  } catch {
    opener.unref();
    return "failed";
  } finally {
    clearTimeout(impatient);
  }
}
