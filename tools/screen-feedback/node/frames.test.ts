import assert from "node:assert/strict";
import { test } from "node:test";

import { type Part, placedOnPage } from "./frames.ts";

test("a frame is found also while a screenshot ends the ids of all nodes", async () => {
  const answers: Readonly<Record<string, (given: object) => object>> = {
    "DOM.getFrameOwner": () => ({ backendNodeId: 7, nodeId: 3 }),
    "DOM.getBoxModel": (given) => {
      if ("nodeId" in given) {
        throw new Error("Could not find node with given id");
      }
      return { model: { content: [100, 50, 700, 50, 700, 450, 100, 450] } };
    },
    "Page.getLayoutMetrics": () => ({ cssLayoutViewport: { clientWidth: 1280 } }),
  };
  const page: Part = {
    protocol: {
      send: async <Answer>(method: string, given = {}) => answers[method]?.(given) as Answer,
      end: async () => undefined,
      on: () => undefined,
    },
    root: { id: "page" },
    tools: new Map(),
    around: () => undefined,
  };
  assert.deepEqual(await placedOnPage(page, "frame", 600), { x: 100, y: 50, scale: 1 });
});
