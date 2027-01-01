import assert from "node:assert/strict";
import test from "node:test";

import type { NewCallout } from "../core/callout.ts";
import { changedRequest } from "../core/fixtures/changed-request.ts";
import { memorySettings } from "../core/fixtures/memory-settings.ts";
import { memoryStorage } from "../core/memory-storage.ts";
import { openSettings } from "../core/open-settings.ts";
import { openSession } from "../core/session.ts";
import { type FromAuthor, showFromAuthor } from "./from-author.ts";

const page = "https://example.org/bays";
const first = changedRequest("guide", {});
const second = changedRequest("guide", { id: "first-visit-2" });
const callout: NewCallout = {
  text: "Too small",
  selectors: [{ type: "CssSelector", value: "#save" }],
  recommendation: {
    verdict: "Make it larger",
    evidence: [{ label: "Measurement", text: "24 px", links: [] }],
  },
};

test("what an author gives is recorded once, and ends when it is no longer given", async () => {
  const { agent } = await openSession(memoryStorage(), openSettings(memorySettings()));
  const recordedBy = async (given: FromAuthor, at = page): Promise<string[]> => {
    const { length } = (await agent.read()).events;
    await showFromAuthor(agent, at, given);
    return (await agent.read()).events.slice(length).map(({ type }) => type);
  };
  const given = { request: first, callouts: [callout] };
  assert.deepEqual(await recordedBy({}), []);
  assert.deepEqual(await recordedBy(given), ["requested", "callouts-replaced"]);
  assert.deepEqual(await recordedBy(structuredClone(given)), []);
  assert.deepEqual(await recordedBy({ ...given, request: second }), ["requested"]);
  assert.deepEqual(await recordedBy({}, "https://example.org/"), [], "a step is on that page");
  assert.deepEqual(await recordedBy({}), ["request-withdrawn", "callouts-replaced"]);
});
