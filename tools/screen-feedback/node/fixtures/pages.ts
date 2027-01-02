import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { privatePages } from "./private-parts.ts";

const listener = `<script>
  globalThis.heard = [];
  globalThis.world = { isHeld: false };
  globalThis.screenFeedback = { pause() { world.isHeld = true; return () => { world.isHeld = false; }; } };
  for (const type of ["keydown", "keypress", "keyup", "beforeinput", "input", "copy", "paste", "focusin", "focusout", "selectionchange", "pointerdown", "mousedown", "click"])
    addEventListener(type, (event) => event.isTrusted && heard.push(type + " " + (event.key ?? event.target?.localName ?? "window")), true);
</script>`;
const look = `<style>body { margin: 40px; font: 18px sans-serif } button { font: inherit; padding: 8px 20px }</style>`;

const page = `<!doctype html><meta name="viewport" content="width=device-width"><title>Parcels</title>${listener}${look}
<h1>Parcels</h1><p>Three parcels wait for a bay.</p>
<ul><li>Parcel 1 <button>Move</button></li><li>Parcel 2 <button>Move</button></li></ul>
<button id="save" onclick="heard.push('saved')">Save</button> <label>Note <input id="note"></label>`;

const prototype = `<!doctype html><title>Prototype</title>${listener}${look}
<h1>Two designs</h1>
<iframe id="design" sandbox="allow-scripts" style="width: 600px; height: 380px; margin-left: 60px; border: 1px solid"></iframe>
<script>document.querySelector("#design").srcdoc = ${JSON.stringify(page).replaceAll("</", String.raw`<\/`)};</script>`;

const game = `<!doctype html><title>Game</title>${listener}
<style>body { margin: 0; overflow: hidden } canvas { display: block }</style>
<canvas id="game"></canvas>
<script>
  const canvas = document.querySelector("canvas");
  canvas.width = innerWidth; canvas.height = innerHeight;
  const pen = canvas.getContext("2d");
  function draw() {
    pen.fillStyle = "#27465a"; pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.fillStyle = "#e8b04a"; pen.beginPath(); pen.arc(400, 300, 60, 0, 7); pen.fill();
    pen.fillStyle = "#b8d8c0"; pen.fillRect(0, 520, canvas.width, 200);
  }
  draw();
</script>`;

const nested = `<!doctype html><title>Nested</title>${look}<div style="height: 500px"></div>
<iframe style="margin-left: 300px; width: 700px; height: 560px; border: 5px solid; scale: 0.5; transform-origin: 0 0"></iframe>
<div style="height: 900px"></div>
<script>
  const { protocol, port, hostname } = location;
  const other = hostname === "localhost" ? "127.0.0.1" : "localhost";
  const isInner = top !== self;
  document.querySelector("iframe").src = protocol + "//" + other + ":" + port + (isInner ? "/page" : "/nested");
  scrollTo(0, 300);
</script>`;

const design = `<!doctype html><title>Design</title>${look}<h1>Design</h1><button id="save">Save</button>`;
const designs = `<!doctype html><title>Two designs</title>${look}
<iframe sandbox="allow-scripts" style="width: 400px; height: 300px"></iframe>
<iframe sandbox="allow-scripts" style="width: 400px; height: 300px"></iframe>
<script>for (const frame of document.querySelectorAll("iframe")) frame.srcdoc = ${JSON.stringify(design).replaceAll("</", String.raw`<\/`)};</script>`;

const touched = `<!doctype html><title>Touched</title>${look}<h1>Touched</h1>
<script>
  const frame = document.createElement("iframe");
  frame.src = "/page";
  frame.style = "width: 700px; height: 400px";
  document.body.append(frame);
  frame.contentWindow.touched = true;
</script>`;

const long = `<!doctype html><title>Long</title>${look}<button id="save">Save</button><div style="height: 3000px"></div>`;

const trap = `<!doctype html><title>Trap</title>${listener}${look}
<div role="dialog"><label>Why <input id="why"></label></div>
<script>
  const box = document.querySelector("[role=dialog]");
  const field = document.querySelector("#why");
  box.addEventListener("focusout", ({ relatedTarget }) => {
    if (relatedTarget && !box.contains(relatedTarget)) field.focus();
  });
  document.addEventListener("focusin", ({ target }) => {
    if (!box.contains(target)) field.focus();
  });
  field.focus();
</script>`;

const dialog = `<!doctype html><title>Dialog</title>${look}
<button id="ask" onclick="document.querySelector('dialog').showModal()">Ask</button>
<dialog><h1>Really?</h1><button id="yes" onclick="this.closest('dialog').close()">Yes</button></dialog>`;

const rows = Array.from(
  { length: 40 },
  (_, row) => `<tr id="row-${row + 1}"><td>Bay ${row + 1}</td><td>Free</td></tr>`,
);
const bays = `<!doctype html><title>Bays</title>${look}<h1>Bays</h1>
<div id="list" style="width: 300px; height: 420px; overflow: auto; margin-left: 260px; border: 1px solid"><table style="width: 100%">${rows.join("")}</table></div>`;

const list = `<!doctype html><title>List</title>${look}<style>.entry { width: 300px; margin: 20px }</style><main></main>
<script>
  function draw() {
    const names = (sessionStorage.getItem("names") ?? "Alpha,Beta,Gamma").split(",");
    document.querySelector("main").innerHTML =
      names.map((name) => '<div class="entry">' + name + " <button>Open</button></div>").join("");
  }
  draw();
  addEventListener("names", draw);
</script>`;
const strict = `<!doctype html><title>Strict</title>
<meta http-equiv="Content-Security-Policy" content="style-src 'nonce-c3R5bGVzIG9mIG15IG93bg'">
<style nonce="c3R5bGVzIG9mIG15IG93bg">body { margin: 0; background: #fff } div { height: 40px; background: #00f }
input { display: block; height: 40px; margin: 0; border: 0; outline: 0; background: #f00; color: #f00 }</style>
${'<div></div><input type="password" value="secret">'.repeat(60)}`;

const stubborn = `<!doctype html><title>Stubborn</title><p class="open">All may read this</p>
<my-field data-private></my-field>
<script>
  customElements.define("my-field", class extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({ mode: "open" }).innerHTML = "<style>:host { opacity: 1 !important }</style><p>Ann</p>";
    }
  });
</script>`;
const stuck = `<!doctype html><title>Stuck</title><p>Works</p><script>
function hang() { for (const end = performance.now() + 5000; performance.now() < end; ); }
onmessage = () => { parent.postMessage("hangs", "*"); setTimeout(hang); };</script>`;

const order = `<!doctype html><title>Order</title><meta name="color-scheme" content="light dark">${look}
<h1>Order</h1><div style="height: 1500px"></div>
<script>
  const part = localStorage.getItem("part");
  if (part) {
    const line = document.createElement("p");
    line.id = "line";
    line.textContent = document.cookie + " wants " + part;
    document.body.append(line);
  }
</script><div style="height: 900px"></div>`;

export const pages: Readonly<Record<string, string>> = {
  ...privatePages,
  "/page": page,
  "/prototype": prototype,
  "/game": game,
  "/nested": nested,
  "/dialog": dialog,
  "/designs": designs,
  "/bays": bays,
  "/list": list,
  "/long": long,
  "/order": order,
  "/touched": touched,
  "/trap": trap,
  "/strict": strict,
  "/stubborn": stubborn,
  "/fades-in": `<!doctype html><title>Fades in</title><style>@keyframes in { from { opacity: 0 } } body { animation: in 1s }</style><h1>Here</h1>`,
  "/stuck": stuck,
  "/next": `<!doctype html><title>Next</title>${look}<h1>Next page</h1><button id="save">Save</button>`,
};

export type MorePages = Readonly<Record<string, string>>;
export async function servePages(
  cleanUp: AsyncDisposableStack,
  more: MorePages = {},
): Promise<string> {
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? "/", "http://page");
    const found = pages[pathname] ?? more[pathname];
    response.writeHead(found ? 200 : 404, { "content-type": "text/html" }).write(found ?? "Lost");
    if (!pathname.endsWith("/unfinished")) {
      response.end();
    }
  });
  await new Promise<void>((resolve) => void server.listen(0, "127.0.0.1", resolve));
  cleanUp.defer(() => {
    server.close();
    server.closeAllConnections();
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
