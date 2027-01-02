import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import type { Page } from "playwright-core";

import { goodTag, serveHosted, tagWithReplies, toolStands } from "./fixtures/hosted-site.ts";
import { newProfile } from "./fixtures/ordinary-browsers.ts";
import { personAt } from "./fixtures/person.ts";
import { say } from "./fixtures/work-on-page.ts";

const isAfter = process.env["LOOK_SIDE"] === "after";
const folder = join(process.env["LOOK_PICTURES"] ?? "pictures", isAfter ? "after" : "before");
mkdirSync(folder, { recursive: true });
const schemes = ["dark", "light"] as const;
const darkPage = ":root { color-scheme: dark; background: #14181c; color: #e8eaed }";
const shoot = async (page: Page, name: string): Promise<void> => {
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(folder, `${name}.png`) });
};

for (const colorScheme of schemes) {
  test(`a comment on a hosted page, ${colorScheme}`, { timeout: 90_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { url, service, replies } = await serveHosted(
      cleanUp,
      isAfter ? tagWithReplies : goodTag,
    );
    const page = await (await newProfile("chromium", cleanUp)).newPage();
    await page.setViewportSize({ width: 1280, height: 720 });
    const errors: string[] = [];
    page.on("pageerror", ({ message }) => errors.push(message));
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.goto(`${url}/page`);
    if (colorScheme === "dark") {
      await page.addStyleTag({ content: darkPage });
    }
    const person = await personAt(page);
    await person.pressSlowly("Feedback");
    await toolStands(page);
    await person.pressSlowly("Expand");
    await say(person, "Too slow");
    await person.press("Add");
    await person.press("Send all");
    await person.sees("Sent. Thank you.");
    const openComment = (): Promise<unknown> =>
      person.look((root) => root.querySelector<HTMLElement>("button.thread")?.click());
    await openComment();
    await shoot(page, `${colorScheme}-open-comment`);
    const [entry] = service.entries;
    if (entry && isAfter) {
      const text = "Which speed do you want?";
      replies.say({ id: randomUUID(), inReplyTo: entry.id, status: "question", text });
      await person.sees(text);
    }
    await shoot(page, `${colorScheme}-reply`);
    assert.deepEqual(errors, []);
  });
}
