import assert from "node:assert/strict";
import { suite, test } from "node:test";

import { atRow, attribute, request, responsesTo } from "./fixtures/asked.ts";
import { inBrowser, type Stage, stageAt } from "./fixtures/callouts.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const layout = "Which layout should this page use?";
const merge = "Is it good to merge?";
const ofAgent = ({ ask }: Stage, agent: string): Pick<Stage, "ask"> => ({
  ask: (given) => ask({ ...given, agent }),
});

suite("the questions of several agents on one page", { concurrency: 4 }, () => {
  test("both questions stay, and each agent hears the answer to its own", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await stageAt(cleanUp, "/bays");
    const { person, page } = stage;
    const [planner, painter] = [ofAgent(stage, "Planner"), ofAgent(stage, "Painter")];
    await planner.ask({ word: "request", request: request("choose") });
    await person.sees(layout);
    await person.seesNoKey("Other question");
    await person.press("Cards");
    await painter.ask({ word: "request", request: request("approve", atRow) });
    await person.sees("Planner asks. 1 more question waits.");
    await person.sees(layout);

    await person.press("Other question");
    await person.sees("Painter asks. 1 more question waits.");
    await person.sees(merge);
    await person.press("Approve");
    await person.press("Send");
    await person.sees("Sent. Thank you.");
    assert.deepEqual(await responsesTo(painter), [
      {
        request: "start-screen-2",
        isFinished: true,
        answers: [{ question: "sign-off", answer: "approve" }],
      },
    ]);
    const { waiting } = await planner.ask({ word: "listen", seconds: 0.01 });
    assert.equal(waiting, true, "the answer to the other agent is not told");

    await person.press("Close");
    await person.sees("Set the space until it feels right.");
    await person.seesNoKey("Other question");
    const chosen = (): Promise<string | null> => attribute(page, "data-control-layout");
    assert.equal(await valueAtLast(chosen, "cards"), "cards", "what was begun is kept");
    await person.press("Details");
    await person.press("Show my answers");
    await person.sees("Painter asks. 1 more question waits.");
    await person.sees("Sent. Thank you.");
  });

  test("a question that its agent withdraws leaves the other one", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await stageAt(cleanUp, "/bays");
    const { person } = stage;
    const planner = ofAgent(stage, "Planner");
    await planner.ask({ word: "request", request: request("choose") });
    await person.sees(layout);
    await stage.ask({ word: "request", request: request("approve", atRow) });
    await person.press("Other question");
    await person.sees("An agent asks. 1 more question waits.");
    await person.press("Other question");
    await person.sees(layout);
    await planner.ask({ word: "withdraw", request: "cards-1" });
    await person.sees(merge);
    await person.seesNoKey("Other question");
    await person.press("Details");
    await person.sees("The agent has withdrawn the request");
    const { requests } = await stage.ask({ word: "comments" });
    assert.deepEqual(
      requests.map(({ agent, isWithdrawn }: Record<string, unknown>) => [agent, isWithdrawn]),
      [
        ["Planner", true],
        [undefined, undefined],
      ],
    );
  });
});
