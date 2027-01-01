import assert from "node:assert/strict";

import {
  type Changes,
  changedRequest,
  type examples,
} from "../../core/fixtures/changed-request.ts";
import type { FeedbackRequest } from "../../core/generated/feedback-request.ts";
import { readRequest } from "../slices/request/read-request.ts";
import { type Stage, stageAt } from "./callouts.ts";

export type Name = keyof typeof examples;
export const request = (name: Name, changes: Changes = {}): FeedbackRequest => {
  const changed = changedRequest(name, changes);
  return readRequest(JSON.stringify(changed), { tools: changed.tools ?? [] });
};
export const atRow = { "steps[0].target.selector": "#row-1" };

export const firstQuestion = ({ steps: [step] }: FeedbackRequest): string =>
  step?.questions?.[0]?.question ?? "";
export async function asked(
  cleanUp: AsyncDisposableStack,
  name: Name,
  changes: Changes = {},
  size?: Parameters<typeof stageAt>[2],
): Promise<Stage> {
  const stage = await stageAt(cleanUp, "/bays", size);
  const wanted = request(name, changes);
  await stage.ask({ word: "request", request: wanted });
  await stage.person.sees(firstQuestion(wanted));
  return stage;
}
export async function responsesTo({ ask }: Pick<Stage, "ask">): Promise<unknown[]> {
  const { batches } = await ask({ word: "listen" });
  for (const { id } of batches) {
    await ask({ word: "ack", batch: id });
  }
  return batches.flatMap(({ responses = [] }: { responses?: unknown[] }) => responses);
}
export async function commentOnRow(
  { person, page }: Pick<Stage, "person" | "page">,
  words: string,
): Promise<void> {
  await person.press("Point");
  const box = await page.locator("#row-1").boundingBox();
  assert.ok(box);
  await person.mark(box.x + 10, box.y + box.height / 2);
  await person.write(words);
}
export const attribute = (page: Stage["page"], name: string): Promise<string | null> =>
  page.evaluate((wanted) => document.documentElement.getAttribute(wanted), name);
