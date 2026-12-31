import assert from "node:assert/strict";
import test from "node:test";

import { databasesOf, entriesOfDatabases } from "./entries.ts";
import { isThisComputer, siteAt } from "./kept-sites.ts";

const plain = { name: "plain", autoIncrement: false, indexes: [] };
const databases = [
  {
    name: "auth",
    version: 3,
    stores: [
      {
        ...plain,
        records: [
          { key: "user", value: 1 },
          { keyEncoded: { d: "2026" }, value: 2 },
        ],
      },
      {
        ...plain,
        name: "by-path",
        keyPath: "user.id",
        records: [
          { value: { user: { id: 1 } } },
          { valueEncoded: ["o", "user", ["o", "id", 2], "at", { d: "2026" }] },
        ],
      },
      {
        ...plain,
        name: "by-two",
        keyPathArray: ["id", "at"],
        records: [{ value: { id: 1, at: 1 } }, { value: { id: 1, at: 2 } }],
      },
      { ...plain, name: "empty", records: [] },
    ],
  },
];

test("databases come back as they were", () => {
  assert.deepEqual(databasesOf(entriesOfDatabases(databases)), databases);
});

test("a record keeps its name when only its contents change", () => {
  const [database] = databases;
  assert.ok(database);
  const names = [...entriesOfDatabases(databases).keys()];
  assert.equal(new Set(names).size, 10);
  for (const name of [
    '["auth","plain","user"]',
    '["auth","plain",{"d":"2026"}]',
    '["auth","by-path",[1]]',
    '["auth","by-path",[2]]',
    '["auth","by-two",[1,2]]',
  ]) {
    assert.ok(names.includes(name), name);
  }
});

test("a record whose store is gone is left out", () => {
  const entries = entriesOfDatabases(databases);
  entries.delete('["auth","by-path"]');
  const [database] = databasesOf(entries);
  assert.deepEqual(
    database?.stores.map(({ name }) => name),
    ["plain", "by-two", "empty"],
  );
});

test("a site is a page of the web that is not on this computer", () => {
  assert.equal(siteAt("https://a.test:8443/path?q"), "https://a.test:8443");
  for (const address of [
    "about:blank",
    "file:///tmp/a.html",
    "http://localhost:4000/",
    "https://[::1]:3/",
    "http://127.8.0.1",
    "http://app.localhost",
  ]) {
    assert.equal(siteAt(address), undefined, address);
  }
  assert.ok(isThisComputer(".app.localhost"));
  assert.ok(!isThisComputer("localhost.test"));
});
