import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";

import type { BrowserAdapter } from "@melodic-software/browser-launcher/browser-adapter.ts";
import { browserNamed } from "@melodic-software/browser-launcher/browsers.ts";

import { run as checkText } from "../commands/check-text.ts";
import { address, tryPage } from "./fixtures/try-page.ts";

const untilTheEnd = new AsyncDisposableStack();
after(() => untilTheEnd.disposeAsync());
const edge = await browserNamed("windows-edge");
const opened = await edge.open(untilTheEnd);
const browser: BrowserAdapter = { ...edge, open: async () => opened };

const profiles = "playwright_chromiumdev_profile-";
const signInMilliseconds = 60_000;
const askedEveryMilliseconds = 500;

interface LocalState {
  readonly profile?: {
    readonly info_cache?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  };
  readonly profiles?: { readonly edge?: { readonly implicit_signin?: unknown } };
}

function readLocalState(): LocalState {
  const [profile, ...others] = readdirSync(tmpdir()).filter((name) => name.startsWith(profiles));
  assert.ok(profile);
  assert.deepEqual(others, []);
  try {
    return JSON.parse(readFileSync(join(tmpdir(), profile, "Local State"), "utf8"));
  } catch {
    return {};
  }
}

test("Edge signed its new profile in with an account.", async () => {
  const deadline = Date.now() + signInMilliseconds;
  let state = readLocalState();
  while (!state.profiles?.edge?.implicit_signin && Date.now() < deadline) {
    await pause(askedEveryMilliseconds);
    state = readLocalState();
  }
  assert.ok(state.profiles?.edge?.implicit_signin, "Edge has not tried to sign in yet");
  const all = Object.values(state.profile?.info_cache ?? {});
  assert.deepEqual(
    all.map((one) => [
      one["user_name"],
      one["gaia_id"],
      one["edge_account_cid"],
      one["edge_account_oid"],
      one["edge_account_type"],
    ]),
    [["", "", "", "", 0]],
  );
});

test("a page is captured in Edge, without errors", async () => {
  const { browser: name, errors } = await tryPage("playground.html", { browser });
  assert.deepEqual([name, errors], ["windows-edge", []]);
  assert.match(await (await opened.newPage()).evaluate(() => navigator.userAgent), / Edg\//);
});

test("a page in Edge cannot take the real mouse", async () => {
  const page = await opened.newPage();
  await page.goto(`${address}/pointer-lock.html`);
  await page.click("#lock");
  await page.locator("#locked").waitFor();
  assert.match(
    await page.evaluate(() => String(document.body.requestPointerLock)),
    /^(?!.*native code)/s,
  );
});

test("words that are cut off in Edge are found, and words that are still arriving are not", async () => {
  const check = (page: string) =>
    checkText({
      url: `${address}/${page}`,
      size: "1280x720",
      variants: "",
      wait: 200,
      patience: 10,
      browser,
    });
  const { faults, errors } = await check("text-faults.html");
  assert.deepEqual(errors, []);
  assert.ok(faults.some(({ kind, text }) => kind === "cut" && text === "Cut from below"));
  const arriving = await check("moving-text.html");
  assert.deepEqual([arriving.faults, arriving.errors], [[], []]);
});
