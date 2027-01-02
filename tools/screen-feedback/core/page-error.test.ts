import assert from "node:assert/strict";
import test from "node:test";

import { assert as always, property, string } from "fast-check";

import { messageWithoutContent } from "./page-error.ts";

test("no text that the page read as JSON is in the message of its error", async () => {
  await always(
    property(string({ minLength: 1, unit: "binary" }), (text) => {
      const answer = `{"name":"${text}<private>`;
      let said = "";
      try {
        JSON.parse(answer);
      } catch (error) {
        said = `${String(error)}\n    at read (http://localhost/app.js?key=1:2:3)`;
      }
      const told = messageWithoutContent(said);
      assert.match(told, /^SyntaxError: /);
      assert.doesNotMatch(told, /private|name|app\.js/);
    }),
  );
});

test("the message of an error keeps what tells the cause", () => {
  const said = [
    "TypeError: Cannot read properties of undefined (reading 'map')\n    at draw (app.js:1:2)",
    'Error: "Tern" was refused by http://localhost:5173/ships?token=abc (500)',
  ];
  assert.deepEqual(said.map(messageWithoutContent), [
    "TypeError: Cannot read properties of undefined (reading 'map')",
    'Error: "…" was refused by http://localhost:5173/ships (500)',
  ]);
});
