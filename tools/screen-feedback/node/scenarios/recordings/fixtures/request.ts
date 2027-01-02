import type { FeedbackRequest } from "#core/generated/feedback-request.ts";
import { readRequest } from "#core/read-request.ts";

export const numbers = Array.from({ length: 46 }, (_, index) => index + 1);

export const request: FeedbackRequest = readRequest(
  JSON.stringify({
    format: "feedback-request",
    version: 1,
    id: "recordings-1",
    title: "46 recordings",
    steps: numbers.map((number) => ({
      id: `recording-${number}`,
      questions: [
        {
          id: `recording-${number}`,
          question: `Recording ${number}?`,
          kind: "single-select",
          options: [
            { id: "keep", label: `Keep ${number}` },
            { id: "again", label: `Record ${number} again`, needs: "text" },
          ],
        },
      ],
    })),
  }),
  { tools: [] },
);
