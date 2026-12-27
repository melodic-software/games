import type { Page } from "playwright-core";

const startMilliseconds = 350;
const longestMilliseconds = 5000;

async function untilNothingArrives(patienceMilliseconds: number): Promise<void> {
  function* rootsIn(root: Document | ShadowRoot): Generator<Document | ShadowRoot> {
    yield root;
    for (const { shadowRoot } of root.querySelectorAll("*")) {
      if (shadowRoot) {
        yield* rootsIn(shadowRoot);
      }
    }
  }
  const isArriving = ({ playState, timeline, effect }: Animation): boolean =>
    playState === "running" &&
    timeline instanceof DocumentTimeline &&
    Number.isFinite(effect?.getComputedTiming().endTime);
  const arriving = (): Animation[] =>
    [...rootsIn(document)].flatMap((root) => root.getAnimations()).filter(isArriving);

  let isLate = false;
  const late = new Promise<void>((done) => {
    setTimeout(() => {
      isLate = true;
      done();
    }, patienceMilliseconds);
  });
  for (let moving = arriving(); moving.length > 0 && !isLate; moving = arriving()) {
    const arrived = Promise.allSettled(moving.map(({ finished }) => finished));
    await Promise.race([arrived, late]);
  }
}

/** Waits until all that slides or fades has arrived. What never ends, such as a wheel that turns, is not waited for. */
export async function comeToRest(page: Page): Promise<void> {
  await page.waitForTimeout(startMilliseconds);
  await page.evaluate(untilNothingArrives, longestMilliseconds);
}
