import assert from "node:assert/strict";

import type { Comment } from "#core/generated/feedback-log.ts";
import { readSelectors } from "#core/selectors.ts";
import { boxAround } from "#core/shapes.ts";
import { valueAtLast } from "#node/fixtures/value-at-last.ts";
import type { Journey } from "#node/journey.ts";

type Offset = readonly [number, number];

export const ellipseJourney: Journey = {
  name: "an ellipse is pulled and moved by drag and by clicks, also after it was sent",
  async go({ page, person, place, run }) {
    const { mouse, keyboard } = page;
    const { x, y } = await place.thing(page);
    const goTo = ([right, down]: Offset): Promise<void> => mouse.move(x + right, y + down);
    async function drag(from: Offset, to: Offset): Promise<void> {
      await goTo(from);
      await mouse.down();
      await goTo(to);
      await mouse.up();
    }
    async function click(at: Offset): Promise<void> {
      await goTo(at);
      await mouse.down();
      await mouse.up();
    }
    const editorAt = (): Promise<number> => person.leftOf("Comment");
    async function editorFollows(right: number, from: number): Promise<void> {
      assert.equal(await valueAtLast(editorAt, from + right), from + right);
    }
    async function sentSize(): Promise<unknown> {
      const [{ id, comments }] = (await run(["listen"])).answer.batches;
      await run(["ack", id]);
      const [{ target }]: [Pick<Comment, "target">] = comments;
      const { shape } = readSelectors(target[0].selector);
      const { width, height } = boxAround(shape?.points ?? []);
      return [shape?.kind, width, height];
    }

    await person.press("Ellipse");
    await person.mayMark();
    await drag([-60, -30], [60, 30]);
    await person.sees("Add");
    await person.write("Too small");
    const before = await editorAt();
    await drag([60, 30], [40, 10]);
    await editorFollows(-20, before);
    await keyboard.press("Control+Enter");
    assert.deepEqual(await sentSize(), ["ellipse", 100, 40]);

    await person.press("1");
    await person.press("Change");
    await click([-60, -10]);
    await click([-50, 10]);
    await editorFollows(-10, before);
    await keyboard.press("Control+Enter");
    assert.deepEqual(await sentSize(), ["ellipse", 100, 40]);
  },
};
