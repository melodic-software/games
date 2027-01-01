import { spawn } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";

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
      return [
        join(process.env["SystemRoot"] ?? "C:\\Windows", "System32", "rundll32.exe"),
        ["url.dll,FileProtocolHandler", address],
      ];
    default:
      return ["xdg-open", [address]];
  }
}

/**
 * Shows the page of a local server to the person at this computer, in their own browser, which
 * nothing controls. It does nothing when `isWanted` is false, in CI and in tests. When the opener is
 * missing, fails or has not ended after a while, it tells `say` how the person can open the address by
 * hand, unless what it returns was disposed of before. Some openers end only with the browser, so the
 * page may be open then. Dispose of it when the page goes away.
 */
export function openInDefaultBrowser(
  { address }: Pick<LocalServer, "address">,
  say: (words: string) => void,
  isWanted = true,
): Disposable {
  if (!ownAddress.test(address)) {
    throw new Error(words.notOwnAddress.replace("{address}", address));
  }
  const ending = new AbortController();
  const { CI: isInCi, NODE_TEST_WORKER_ID: isInTest } = process.env;
  if (isWanted && !isInCi && !isInTest) {
    void open(address, ending.signal).then((isOpen) => {
      if (!isOpen && !ending.signal.aborted) {
        say(words.openByHand);
      }
    });
  }
  return { [Symbol.dispose]: () => ending.abort() };
}

async function open(address: string, ended: AbortSignal): Promise<boolean> {
  const [program, args] = openerFor(address);
  const late = new AbortController();
  const impatient = setTimeout(() => late.abort(), patienceMilliseconds);
  try {
    const opener = spawn(program, args, livesOnAlone);
    opener.on("error", () => undefined);
    opener.unref();
    const [exitCode] = await once(opener, "exit", {
      signal: AbortSignal.any([ended, late.signal]),
    });
    return exitCode === 0;
  } catch {
    return false;
  } finally {
    clearTimeout(impatient);
  }
}
