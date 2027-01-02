import type { FeedbackRequest } from "../core/generated/feedback-request.ts";
import { readRequest } from "../core/read-request.ts";
import { openLoop } from "./fixtures/loop.ts";
import { type Any, attempt, here, say } from "./fixtures/measuring.ts";
import { personAt } from "./fixtures/person.ts";

const numbers = Array.from({ length: 46 }, (_, index) => index + 1);
const questionFor = (n: number) => ({
  id: `line-${n}`,
  question: `Recording ${n}?`,
  kind: "single-select",
  options: [
    { id: "keep", label: `Keep ${n}` },
    { id: "again", label: `Again ${n}`, needs: "text" },
  ],
});
for (const perStep of [3, 1]) {
  here(`46 questions ${perStep}`, async (cleanUp) => {
    const steps: unknown[] = [];
    for (let at = 0; at < 46; at += perStep) {
      steps.push({ id: `step-${at}`, questions: numbers.slice(at, at + perStep).map(questionFor) });
    }
    const wanted = {
      format: "feedback-request",
      version: 1,
      id: "recordings-1",
      title: "46 recordings",
      steps,
    };
    const request = await attempt(
      async () => readRequest(JSON.stringify(wanted), { tools: [] }) as FeedbackRequest,
    );
    if (typeof request === "string") {
      say(`46 questions, ${perStep} per step`, { refused: request });
      return;
    }
    const { open, ask } = await openLoop(cleanUp);
    const page = await open("/page");
    let person = await personAt(page);
    await ask({ word: "request", request });
    await person.sees("Recording 1?");
    const start = performance.now();
    for (const n of numbers) {
      await person.press(`Keep ${n}`);
      if (n % perStep === 0) {
        await person.press("Next");
      }
      if (n === 23) {
        await page.reload();
        person = await personAt(page);
        await person.seesKey("Next");
        say(
          `46 after reload, ${perStep}`,
          await person.look((root) =>
            (root.querySelector(".request") as HTMLElement | null)?.textContent.slice(0, 300),
          ),
        );
        if (23 % perStep !== 0) {
          await person.seesKey("Keep 24");
        }
      }
    }
    const words = await person.look((root) =>
      (root.querySelector(".request") as HTMLElement | null)?.textContent.slice(0, 200),
    );
    await attempt(() => person.press("Next"));
    await person.press("Send 46 answers");
    await person.sees("Sent. Thank you.");
    const { batches } = await ask({ word: "listen" });
    say(`46 questions, ${perStep} per step`, {
      steps: steps.length,
      words,
      ms: Math.round(performance.now() - start),
      batches: batches.length,
      responses: batches.map((one: Any) =>
        one.responses?.map((r: Any) => [
          r.request,
          r.isFinished,
          r.answers.length,
          r.answers[0],
          r.answers.at(-1),
        ]),
      ),
    });
  });
}

here("answers and commits", async (cleanUp) => {
  const { open, ask } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  const ofCommit = (commit: string) =>
    readRequest(
      JSON.stringify({
        format: "feedback-request",
        version: 1,
        id: `pr-12-${commit}`,
        title: `Pictures of pull request 12 at ${commit}`,
        steps: ["lobby", "dock"].map((id) => ({
          id,
          questions: [
            {
              id,
              question: `Is ${id} good?`,
              kind: "single-select",
              options: [
                { id: "approve", label: `Approve ${id}` },
                { id: "reject", label: `Reject ${id}`, needs: "text" },
              ],
            },
          ],
        })),
      }),
      { tools: [] },
    );
  await ask({ word: "request", request: ofCommit("abc1234") });
  await person.press("Approve lobby");
  await person.press("Next");
  await person.press("Reject dock");
  await attempt(() => person.press("Next"));
  await person.sees("In your own words");
  await person.write("Too dark");
  await person.press("Next");
  await person.press("Send 2 answers");
  await person.sees("Sent. Thank you.");
  const heard = await ask({ word: "listen" });
  await ask({ word: "ack", batch: heard.batches[0].id });
  const told = await ask({ word: "request", request: ofCommit("def5678") });
  await person.sees("Is lobby good?");
  say("commits", {
    heard: heard.batches[0].responses,
    told,
    old: await attempt(() => ask({ word: "comments", comment: "pr-12-abc1234" })),
    all: (await ask({ word: "comments" })).requests,
    panel: await person.look((root) =>
      (root.querySelector(".request") as HTMLElement).textContent.slice(0, 400),
    ),
  });
});

here("choice and two marks", async (cleanUp) => {
  const { open, ask } = await openLoop(cleanUp);
  const page = await open("/next");
  const svg = (color: string) =>
    "data:image/svg+xml," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="' +
        color +
        '"/></svg>',
    );
  await page.evaluate(
    ([one, two]) => {
      document.body.innerHTML =
        '<img id="look-a" alt="Look A" src=\'' +
        one +
        '\'> <img id="look-b" alt="Look B" src=\'' +
        two +
        "'>";
    },
    [svg("teal"), svg("tan")] as const,
  );
  const person = await personAt(page);
  const area = (id: string, label: string) => ({
    id,
    target: { selector: `#${id}` },
    questions: [{ id, question: `What is wrong in ${label}?`, kind: "mark" }],
  });
  const request = readRequest(
    JSON.stringify({
      format: "feedback-request",
      version: 1,
      id: "looks-1",
      title: "Two looks",
      tools: ["rectangle", "point"],
      steps: [
        {
          id: "choice",
          questions: [
            {
              id: "look",
              question: "Which look?",
              kind: "single-select",
              options: [
                { id: "a", label: "Look A" },
                { id: "b", label: "Look B" },
              ],
            },
          ],
        },
        area("look-a", "look A"),
        area("look-b", "look B"),
      ],
    }),
    { tools: ["rectangle", "point"] },
  );
  await ask({ word: "request", request });
  await person.press("Look B");
  await person.press("Next");
  for (const id of ["look-a", "look-b"]) {
    const box = await page.locator(`#${id}`).boundingBox();
    const [x, y] = [(box?.x ?? 0) + 60, (box?.y ?? 0) + 50];
    await attempt(() => person.press("Point at it"));
    await person.mayMark();
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 90, y + 60, { steps: 4 });
    await page.mouse.up();
    await person.sees("Add");
    await person.write(`Too plain in ${id}`);
    await person.press("Add");
    await person.press("Next");
  }
  say(
    "choice before sending",
    await person.look((root) =>
      (root.querySelector(".request") as HTMLElement).textContent.slice(0, 500),
    ),
  );
  await person.press("Send 3 answers");
  await person.sees("Sent. Thank you.");
  await person.seesAllSent();
  const { batches } = await ask({ word: "listen" });
  say(
    "choice and marks",
    batches.map((one: Any) => ({
      responses: one.responses,
      comments: one.comments.map((c: Any) => ({ text: c.text, about: c.about, target: c.target })),
    })),
  );
});
