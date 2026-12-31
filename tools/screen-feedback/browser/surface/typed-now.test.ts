import assert from "node:assert/strict";
import { test } from "node:test";

import { attach, Element, fakePage } from "./fixtures/fake-page.ts";

const page = fakePage();
const { watchTyped } = await import("./typed-now.ts");
const told: (readonly string[])[] = [];
const typedNow = watchTyped(new AbortController().signal, (words) => told.push(words));

function type(field: Element, value: string, path = [field]): void {
  field.value = value;
  page.fire("input", path);
}

test("a bounded number of typed texts is kept, the latest ones", () => {
  for (let count = 0; count < 1000; count += 1) {
    type(new Element("input"), `words ${count}`);
  }
  const kept = typedNow();
  assert.ok(kept.length <= 50, `${kept.length} are kept`);
  assert.ok(kept.includes("words 999"));
});

test("what stands in one field counts once, and stays after the field is emptied", () => {
  const field = new Element("input");
  for (const value of ["Gran", "Grani", "Granite"]) {
    type(field, value);
  }
  field.value = "";
  assert.deepEqual(
    typedNow().filter((one) => one.startsWith("Gran")),
    ["Granite"],
  );
});

test("typed texts are told at once, before the page can open an address with them", () => {
  const field = new Element("input");
  type(field, "Quince");
  assert.ok(told.at(-1)?.includes("Quince"));
  type(field, "Quinces");
  assert.ok(told.at(-1)?.includes("Quinces"));
  assert.equal(told.at(-1)?.includes("Quince"), false);
});

test("fields in shadow roots, editable parts and choices count as typed", () => {
  const [host, inner] = [new Element("x-field"), new Element("input")];
  attach(host, inner);
  type(inner, "Marlin", [inner, host]);
  const editor = new Element("div");
  editor.isContentEditable = true;
  const line = (textContent: string) => ({ textContent, childNodes: [] });
  Object.assign(editor, { childNodes: [line("Kestrel"), line("Plover")] });
  page.fire("input", [editor]);
  const select = new Element("select");
  select.selectedOptions = [{ label: "Osprey", value: "bird-7" }];
  page.fire("input", [select]);
  const kept = typedNow();
  for (const words of ["Marlin", "Kestrel", "Plover", "Osprey", "bird-7"]) {
    assert.ok(kept.includes(words), words);
  }
});
