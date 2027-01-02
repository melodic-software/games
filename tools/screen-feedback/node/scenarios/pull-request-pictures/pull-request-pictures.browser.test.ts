import assert from "node:assert/strict";
import { test } from "node:test";

import { inBrowser, openScenario } from "../scenarios.ts";
import { requestFor } from "./fixtures/request.ts";

test(
  "the answers to two pictures hold their commit, and a new commit replaces them",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { person, ask } = await openScenario(cleanUp, "/page");
    await ask({ word: "request", request: requestFor("abc1234") });
    await person.press("Approve lobby");
    await person.press("Next");
    await person.press("Reject dock");
    await person.write("Too dark");
    await person.press("Next");
    await person.press("Send 2 answers");
    await person.sees("Sent. Thank you.");
    const { batches } = await ask({ word: "listen" });
    const [{ id: batch, responses }] = batches;
    assert.equal(responses[0].request, "pull-request-12-abc1234");
    const told = JSON.stringify(responses[0].answers);
    assert.match(told, /"lobby".*approve.*"dock".*reject.*Too dark/);
    await ask({ word: "ack", batch });

    await ask({ word: "request", request: requestFor("def5678") });
    await person.sees("Is the lobby good?");
    const { requests } = await ask({ word: "comments" });
    const old = requests.find(({ id }: { id: string }) => id === "pull-request-12-abc1234");
    assert.equal(old?.isReplaced, true, JSON.stringify(requests));
  },
);
