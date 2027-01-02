import assert from "node:assert/strict";
import { test } from "node:test";

import { type Part, placedOnPage, scopeOf } from "./frames.ts";

test("a frame that the page around it cannot describe has no place in a comment", async () => {
  const answers: Readonly<Record<string, object>> = {
    "Page.getFrameTree": {
      frameTree: {
        frame: { id: "page" },
        childFrames: [{ frame: { id: "frame", parentId: "page" } }],
      },
    },
    "DOM.getFrameOwner": { backendNodeId: 7 },
    "DOM.resolveNode": { object: { objectId: "1" } },
    "Runtime.callFunctionOn": {
      result: { type: "object", subtype: "error" },
      exceptionDetails: { text: "Uncaught" },
    },
    "Runtime.releaseObject": {},
  };
  const pageWith = (...tools: readonly (readonly [number, string])[]): Part => ({
    protocol: {
      send: async <Answer>(method: string) => answers[method] as Answer,
      end: async () => undefined,
      on: () => undefined,
    },
    root: { id: "page" },
    tools: new Map(tools),
    around: () => undefined,
  });
  await assert.rejects(scopeOf(pageWith(), "frame"), /has no tool yet/);
  await assert.rejects(scopeOf(pageWith([5, "page"]), "frame"), /cannot be described/);
});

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
