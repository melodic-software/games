import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";

import type { Page } from "playwright-core";

import type { Breadcrumb, Happened } from "../core/recent.ts";
import { openTypedWords, watchPage } from "./page-events.ts";

test("opened URLs and failed requests are told without secret parts of paths", async () => {
  const heard = new Map<string, (given: unknown) => void>();
  const page = { on: (name: string, hear: (given: unknown) => void) => heard.set(name, hear) };
  const told: string[] = [];
  const events = watchPage(page as unknown as Page, {
    tell: ({ event }: Happened) => told.push("url" in event ? (event.url ?? "") : ""),
    isRecorded: () => true,
    typed: openTypedWords(),
    typedNow: async () => [],
  });
  events.changedUrl("http://localhost/reset/9fQ2xLr7TbW4kZp8Nc3V");
  events.changedUrl("http://localhost/reset/Hd6sM1yQ0aXe5RjU2vGt");
  heard.get("requestfailed")?.({
    url: () => "http://localhost/api/invite/9fQ2xLr7TbW4kZp8Nc3V?x=1",
    failure: () => null,
    method: () => "GET",
  });
  await setImmediate();
  assert.deepEqual(told, [
    "http://localhost/reset/hidden",
    "http://localhost/reset/hidden",
    "http://localhost/api/invite/hidden",
  ]);
});

test("words that were typed are in no URL that is told, also after their page is gone", async () => {
  const told: Happened[] = [];
  const page = { on: () => undefined };
  const typed = openTypedWords();
  const events = watchPage(page as unknown as Page, {
    tell: (happened) => told.push(happened),
    isRecorded: () => true,
    typed,
    typedNow: async () => ["Granite"],
  });
  const search = {};
  typed.note(search, ["ada be"]);
  typed.note(search, ["ada berg"]);
  events.changedUrl("http://localhost/search/ada%20berg/Granite");
  await setImmediate();
  assert.deepEqual(
    told.map(({ event }) => "url" in event && event.url),
    ["http://localhost/search/hidden/hidden"],
  );
  const source = "http://localhost/search/ada%20berg";
  const on = { type: "SpecificResource", source, selector: [{ type: "CssSelector", value: "h1" }] };
  const breadcrumb = { at: "2026-12-31T12:00:00.000Z", action: "click", on } as Breadcrumb;
  assert.deepEqual(events.recorded(breadcrumb), {
    ...breadcrumb,
    on: { ...on, source: "http://localhost/search/hidden" },
  });
});

test("what happens while its recording is off is not told when the recording is on again", async () => {
  const heard = new Map<string, (given: unknown) => void>();
  const page = { on: (name: string, hear: (given: unknown) => void) => heard.set(name, hear) };
  const told: Happened[] = [];
  let isOn = false;
  const events = watchPage(page as unknown as Page, {
    tell: (happened) => told.push(happened),
    isRecorded: () => isOn,
    typed: openTypedWords(),
    typedNow: async () => [],
  });
  events.changedUrl("http://localhost/orders");
  heard.get("requestfailed")?.({
    url: () => "http://localhost/api",
    failure: () => null,
    method: () => "GET",
  });
  void events.threw(Date.now(), { text: "Broken" });
  isOn = true;
  await setImmediate();
  assert.deepEqual(told, []);
});
