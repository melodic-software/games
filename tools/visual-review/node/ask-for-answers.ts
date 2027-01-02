import { createHash } from "node:crypto";

import { wrongRequest } from "@melodic-software/browser-launcher/command-error.ts";

import { word } from "../browser/strings.ts";
import { askedAbout, type Change, hashOf, type Review } from "../core/review.ts";
import type { FeedbackRequest, Step } from "./generated/feedback-request.ts";

const mostSteps = 20;
const mostLettersOfId = 40;
const mostLettersOfTitle = 60;
const lettersOfHash = 16;

const inOneLine = (title: string): string =>
  title.length > mostLettersOfTitle
    ? `${title.slice(0, mostLettersOfTitle - 2).trimEnd()} …`
    : title;
const idOf = ({ picture }: Change, index: number): string =>
  `${index + 1}-${picture.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-")}`
    .slice(0, mostLettersOfId)
    .replace(/-$/, "");

/** Asks for an answer to each change. "seen" is what the pictures hold: other pictures are asked about anew. */
export function requestFor({ title, isCompared, changes }: Review, seen: string): FeedbackRequest {
  if (changes.length > mostSteps) {
    throw wrongRequest(
      `There are ${changes.length} changes, and one review takes ${mostSteps}. Put them into several folders.`,
    );
  }
  const isMoving = changes.length > 1;
  const steps = changes.map(
    (change, index): Step => ({
      id: idOf(change, index),
      title: inOneLine(change.title),
      page: hashOf(change.picture),
      ...(index === 0 && { text: word("ask.marks") }),
      ...(isMoving && { sets: { change: String(index + 1) } }),
      questions: [
        {
          id: idOf(change, index),
          question: word(isCompared ? "ask.change" : "ask.picture"),
          kind: "single-select",
          options: [
            { id: "approve", label: word("ask.approve") },
            { id: "request-changes", label: word("ask.requestChanges"), needs: "text" },
          ],
        },
      ],
    }),
  );
  const content = JSON.stringify([title, steps, seen]);
  const hash = createHash("sha256").update(content).digest("hex").slice(0, lettersOfHash);
  return {
    format: "feedback-request",
    version: 1,
    id: `review-${hash}`,
    title: inOneLine(title),
    ...(isMoving && {
      values: {
        change: {
          kind: "choice",
          label: word("keys.changes"),
          start: "1",
          options: changes.map((_, index) => String(index + 1)) as [string, string, ...string[]],
          css: askedAbout,
        },
      },
    }),
    steps: steps as FeedbackRequest["steps"],
  };
}
