import assert from "node:assert/strict";
import test from "node:test";

import { readTag } from "./tag.ts";

test("each part of the script tag arrives in its field", () => {
  const written = {
    repository: "example/app",
    target: "12",
    version: "3f2a91c",
    notice: "Only we read this.",
    textSize: "120",
    theme: "High contrast",
    surface: "#000000",
  };
  assert.deepEqual(readTag(written), {
    intake: { endpoint: "/v1/intake", repository: "example/app", target: 12 },
    version: "3f2a91c",
    notice: "Only we read this.",
    settings: { textSize: 120, theme: "High contrast", surface: "#000000" },
  });
  const { intake } = readTag({ repository: "example/app", endpoint: "https://example.org/in" });
  assert.deepEqual(intake, { endpoint: "https://example.org/in", repository: "example/app" });
});

test("a mistake in the script tag is an error that names it", () => {
  const right = { repository: "example/app" };
  for (const [written, says] of [
    [{}, /"repository" is missing/],
    [{ ...right, target: "12a" }, /"target" is the number .*"12a"/],
    [{ ...right, repo: "x" }, /no setting "repo"/],
    [{ ...right, textSize: "7" }, /"textSize" cannot be 7/],
    [{ ...right, theme: "Neon" }, /"theme" cannot be "Neon".*Neutral, .*, High contrast\./],
  ] as const) {
    assert.throws(() => readTag(written), says);
  }
});
