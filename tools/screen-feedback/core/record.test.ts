import assert from "node:assert/strict";
import { test } from "node:test";

import * as fc from "fast-check";

import { recordedAddress } from "./address.ts";
import { withoutTyped } from "./mask.ts";
import { messageWithoutContent } from "./page-error.ts";

const textOf = (letters: string, minLength: number, maxLength: number) =>
  fc.string({ unit: fc.constantFrom(...letters), minLength, maxLength, size: "max" });
const lower = "abcdefghijklmnopqrstuvwxyz";
const upper = lower.toUpperCase();
const digits = "0123456789";
const base64url = lower + upper + digits;
const hex = `${digits}abcdef`;
const evenly = <Value>(one: fc.Arbitrary<Value>) => fc.noBias(one);

const mixedHex = textOf(hex, 32, 64).filter((one) => /\d/.test(one) && /[a-f]/.test(one));
const interleaved = fc
  .array(fc.tuple(textOf(lower + upper, 1, 2), textOf(digits, 1, 2)), {
    minLength: 8,
    maxLength: 16,
    size: "max",
  })
  .map((pairs) => pairs.flat().join(""));
const tokens = evenly(
  fc.oneof(
    fc.uuid({ version: 4 }),
    mixedHex,
    interleaved,
    textOf(base64url, 24, 40).map((one) => `sk_live_${one}`),
    textOf(base64url, 36, 36).map((one) => `ghp_${one}`),
    textOf(upper + digits, 16, 16).map((one) => `AKIA${one}`),
    fc
      .tuple(textOf(base64url, 8, 30), textOf(base64url, 8, 30))
      .map(([head, body]) => `eyJ${head}.eyJ${body}.${head}`),
  ),
);
const emails = fc.emailAddress().filter((one) => /^[\w.+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(one));
const cards = evenly(
  fc
    .tuple(textOf(digits, 16, 16), fc.constantFrom("", " ", "-"))
    .map(([all, between]) => (all.match(/.{4}/g) ?? []).join(between)),
);
const secrets = fc.oneof(tokens, emails, cards);
const around = fc.constantFrom(
  (one: string) => `Error: refused '${one}' today`,
  (one: string) => `Error: refused \`${one}\``,
  (one: string) => `Error: ${one} is not allowed`,
  (one: string) => `TypeError: user=${one}, at app.js:12:5`,
  (one: string) => `Error: GET http://localhost/reset/${one} (500)`,
  (one: string) => `Error: GET http://localhost/a?t=${one}#/u?sid=${one}`,
);

test("no planted token, address or number of a card is in the message of an error", async () => {
  await fc.assert(
    fc.property(secrets, around, (secret, sentence) => {
      const told = messageWithoutContent(sentence(secret));
      assert.ok(!told.includes(secret), told);
    }),
    { numRuns: 3000 },
  );
});

test("whatever looks like an address of a person is hidden, also when it ends like a file", () => {
  for (const address of [
    "a@b.aaaaaaaa.js",
    "ada@mail.example1.js",
    "ada@example.chunk.css",
    "ada@2.example.js",
    "ada@localhost",
    "ada@[127.0.0.1]",
    "o'ada@example.com",
    "ada%40example.com",
    "react@18.2.0.example.com",
  ]) {
    const said = messageWithoutContent(`Error: ${address} or '${address}' is unknown`);
    assert.equal(said, "Error: … or '…' is unknown");
    const path = `http://localhost/users/${address}/edit`;
    assert.equal(recordedAddress(path), "http://localhost/users/hidden/edit");
  }
});

test("no planted secret is in a recorded address", async () => {
  const addresses = fc.constantFrom(
    (one: string) => `http://localhost/reset/${one}`,
    (one: string) => `http://localhost/users/${encodeURIComponent(one)}/edit`,
    (one: string) => `http://localhost/#/invite/${one}`,
    (one: string) => `http://localhost/a?email=${one}`,
    (one: string) => `http://localhost/a#t=${one}`,
    (one: string) => `http://localhost/#/u?sid=${one}`,
    (one: string) => `http://ada:${encodeURIComponent(one)}@localhost/`,
  );
  await fc.assert(
    fc.property(secrets, addresses, (secret, address) => {
      const told = recordedAddress(address(secret));
      assert.ok(!decodeURIComponent(told).includes(secret), told);
    }),
    { numRuns: 3000 },
  );
});

test("no typed value of four letters or more is in the record", async () => {
  const typed = textOf(`${base64url} @.`, 4, 30).filter(
    (one) => one.trim() === one && !"Error: refused today http://localhost/find".includes(one),
  );
  await fc.assert(
    fc.property(typed, (words) => {
      const said = `Error: refused ${words} today`;
      assert.ok(!messageWithoutContent(withoutTyped(said, [words])).includes(words));
      const address = recordedAddress(`http://localhost/find?q=${encodeURIComponent(words)}`);
      assert.equal(address, "http://localhost/find");
      const path = `http://localhost/find/${encodeURIComponent(words)}/edit`;
      assert.equal(recordedAddress(path, [words]), "http://localhost/find/hidden/edit");
    }),
  );
});

const ordinary = [
  "TypeError: Cannot read properties of undefined (reading map) at app.js:1204:17",
  "RangeError: Maximum call stack size exceeded",
  "Error: HTMLInputElement.setSelectionRange is not supported by getElementById2",
  "Error: OAuth2TokenRefreshHandler failed in sha256 of utf-8 after 30000 ms (504)",
  "Error: chunk vendor-react-B7x9Kq2f.js and index-4e9a1c2b.css did not load",
  "Error: report-2026-12-31-final.json has 12345678 bytes, ratio 0.30000000000000004",
  "Error: react@18.2.0 and logo@2x.png at line 40012",
  "Error: Cannot find module 'react@18.2.0' in node_modules/@scope/part@1.2.3/dist/a.js",
  "Error: ERR_HTTP2_PROTOCOL_ERROR in internationalizationConfiguration",
  "Error: main.3f2a9c1d8b7e6f5a4c3d.js, main-app-1a2b3c4d5e6f7a8b.js and a.4e9a1c2b7d.chunk.css are gone",
  "TypeError: drawImage2x got 1280x800 at 2026-12-31T19:40:12.123Z, 31.12.2026 19:40, v1.24.0-rc.12",
  "Error: convertUtf8ToBase64 is no method of WebGL2RenderingContext in x86_64",
];

test("an address with a part that begins with an at sign is unchanged", () => {
  for (const path of [
    "@vite/client",
    "@fs/home/work/src/main.ts",
    "@id/@scope/name",
    "node_modules/@scope/name/index.js",
    "node_modules/.vite/deps/@scope_name.js",
    "node_modules/.pnpm/@scope+name@1.2.3/node_modules/@scope/name/index.js",
  ]) {
    const address = `http://localhost:5173/${path}`;
    assert.equal(recordedAddress(address), address);
    const said = `Error: cannot load ${address} or /${path}`;
    assert.equal(messageWithoutContent(said), said);
  }
});

test("ordinary texts are unchanged", async () => {
  for (const said of ordinary) {
    assert.equal(messageWithoutContent(said), said);
  }
  const words = fc.constantFrom(...ordinary.join(" ").split(" "), "12", "404", "main.ts:88");
  await fc.assert(
    fc.property(fc.array(words, { maxLength: 12 }), (all) => {
      const said = all.join(" ");
      assert.equal(messageWithoutContent(said), said.slice(0, 300));
    }),
  );
});

test("readable paths stay in a recorded address", () => {
  for (const address of [
    "http://localhost/",
    "http://localhost:5173/ships/42/edit",
    "http://localhost/docs/getting-started-with-screen-feedback",
    "http://localhost/assets/vendor-react-B7x9Kq2f.js",
    "http://localhost/static/main.3f2a9c1d8b7e6f5a4c3d.js",
    "http://localhost/blog/2026-12-31-release-notes",
    "http://localhost/#/bays/OAuth2TokenRefreshHandler",
    "about:blank",
  ]) {
    assert.equal(recordedAddress(address), address);
  }
});
