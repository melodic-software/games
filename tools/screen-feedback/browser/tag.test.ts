import assert from "node:assert/strict";
import test from "node:test";

import { readTag } from "./tag.ts";

test("each part of the script tag arrives in its field", () => {
  const written = {
    repository: "example/app",
    issueNumber: "12",
    version: "3f2a91c",
    notice: "Only we read this.",
    request: "/first-visit.json",
    callouts: "callouts.json",
    replies: "/v1/replies",
    textSize: "120",
    commentKinds: "fix=Fix, idea=Good idea",
    theme: "High contrast",
    surface: "#000000",
    "windows.panel.position": "left",
  };
  assert.deepEqual(readTag(written), {
    intake: { endpoint: "/v1/intake", repository: "example/app", kind: "issue", issueNumber: 12 },
    replies: "/v1/replies",
    version: "3f2a91c",
    notice: "Only we read this.",
    files: { request: "/first-visit.json", callouts: "callouts.json" },
    settings: {
      textSize: 120,
      commentKinds: { fix: "Fix", idea: "Good idea" },
      theme: "High contrast",
      surface: "#000000",
      windows: { panel: { position: "left" } },
    },
  });
  const { intake } = readTag({ repository: "example/app", endpoint: "https://example.org/in" });
  assert.deepEqual(intake, {
    endpoint: "https://example.org/in",
    repository: "example/app",
    kind: "new-issue",
  });
});

test("a mistake in the script tag is an error that names it", () => {
  const right = { repository: "example/app" };
  for (const [written, says] of [
    [{}, /"repository" is missing/],
    [{ ...right, issueNumber: "12a" }, /"issue-number" is the number .*"12a"/],
    [{ ...right, repo: "x" }, /no setting "repo"/],
    [{ ...right, target: "12" }, /no setting "target"/],
    [{ ...right, textSize: "7" }, /"textSize" cannot be 7/],
    [{ ...right, commentKinds: "fix" }, /"commentKinds" cannot be .*two to seven kinds/],
    [{ ...right, theme: "Neon" }, /"theme" cannot be "Neon".*Neutral, .*, High contrast\./],
  ] as const) {
    assert.throws(() => readTag(written), says);
  }
});
