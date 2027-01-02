import type { FeedbackRequest } from "#core/generated/feedback-request.ts";
import { readRequest } from "#core/read-request.ts";

export const requestFor = (commit: string): FeedbackRequest =>
  readRequest(
    JSON.stringify({
      format: "feedback-request",
      version: 1,
      id: `pull-request-12-${commit}`,
      title: `Pictures of pull request 12 at ${commit}`,
      steps: ["lobby", "dock"].map((picture) => ({
        id: picture,
        questions: [
          {
            id: picture,
            question: `Is the ${picture} good?`,
            kind: "single-select",
            options: [
              { id: "approve", label: `Approve ${picture}` },
              { id: "reject", label: `Reject ${picture}`, needs: "text" },
            ],
          },
        ],
      })),
    }),
    { tools: [] },
  );
