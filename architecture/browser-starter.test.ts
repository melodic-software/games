import assert from "node:assert/strict";
import test from "node:test";

test("the browser starter draws each frame, shows the count, and asks for the next frame", async (t) => {
  const asked: FrameRequestCallback[] = [];
  const drawn: string[] = [];
  const output = { textContent: "" };
  const pen = {
    fillRect: () => drawn.push("field"),
    drawImage: () => drawn.push("light"),
    beginPath: () => undefined,
    arc: () => undefined,
    stroke: () => drawn.push("ring"),
  };
  t.mock.method(Date, "now", () => 7);
  Object.assign(globalThis, {
    Image: class {
      complete = true;
    },
    addEventListener: () => undefined,
    document: {
      querySelector: (name: string) => (name === "canvas" ? { getContext: () => pen } : output),
    },
    requestAnimationFrame: (frame: FrameRequestCallback) => asked.push(frame),
  });

  await import("./engines/browser/starter/main.ts");
  assert.equal(asked.length, 1);
  assert.deepEqual(drawn, []);

  asked[0]?.(performance.now());
  assert.deepEqual(drawn, ["field", "light", "ring"]);
  assert.equal(output.textContent, "0");
  assert.equal(asked.length, 2);
});
