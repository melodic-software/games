import assert from "node:assert/strict";
import { test } from "node:test";

import { outsideAddressesIn } from "./outside-addresses.ts";

test("every kind of address that leads out of a page is found once", () => {
  const page = `<link rel=stylesheet href=looks.css><img src='ship.png'><img src="ship.png">
    <style>@import "more.css"; b { background: url( "sea.webp" ) } i { background: url(sky.webp) }</style>
    <form action="/send"></form>
    <script>fetch("https://api.example/tides"); new WebSocket(\`wss://api.example/live\`)</script>`;
  assert.deepEqual(outsideAddressesIn(page), [
    "looks.css",
    "ship.png",
    "/send",
    "more.css",
    "sea.webp",
    "sky.webp",
    "https://api.example/tides",
    "wss://api.example/live",
  ]);
});

test("A page with everything inside it was said to need something", () => {
  const page = `<a href="#quay">Quay</a><a href="mailto:a@b.example">Write</a><img src="data:image/png;base64,AA">
    <svg xmlns="http://www.w3.org/2000/svg"><use href="#ship"/></svg>
    <style>b { background: url(data:image/png;base64,AA) } i { fill: url(#sea) }</style>`;
  assert.deepEqual(outsideAddressesIn(page), []);
});

test("An address wrote into the terminal what it liked", () => {
  const [address = ""] = outsideAddressesIn(`<img src="\u001b[2Ja${"b".repeat(200)}">`);
  assert.match(address, /^\[2Jab{1,79}…$/);
});
