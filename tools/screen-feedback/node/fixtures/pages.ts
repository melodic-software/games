import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

const listener = `<script>
  globalThis.heard = [];
  globalThis.world = { isHeld: false };
  globalThis.screenFeedback = { hold() { world.isHeld = true; return () => { world.isHeld = false; }; } };
  for (const type of ["keydown", "keypress", "keyup", "beforeinput", "input", "copy", "paste", "focusin", "focusout", "selectionchange", "pointerdown", "mousedown", "click"])
    addEventListener(type, (event) => event.isTrusted && heard.push(type + " " + (event.key ?? event.target?.localName ?? "window")), true);
</script>`;
const look = `<style>body { margin: 40px; font: 18px sans-serif } button { font: inherit; padding: 8px 20px }</style>`;

const page = `<!doctype html><title>Parcels</title>${listener}${look}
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

// Why: a script that looks into a frame at once makes the browser keep its window for the page that comes.
const touched = `<!doctype html><title>Touched</title>${look}<h1>Touched</h1>
<script>
  const frame = document.createElement("iframe");
  frame.src = "/page";
  frame.style = "width: 700px; height: 400px";
  document.body.append(frame);
  frame.contentWindow.touched = true;
</script>`;

const long = `<!doctype html><title>Long</title>${look}<button id="save">Save</button><div style="height: 3000px"></div>`;

// Why: component libraries keep the focus in their dialogs in this way.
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

const red = `<style>.secret, .secret * { background: #f00; color: #f00; border: 0; outline: 0 }</style>`;
const password = '<input class="secret" type="password" value="secret">';
const personal = `<style>html { zoom: 1.5 } .open { background: #00f }</style>${red}${password}
<input class="secret" autocomplete="section-a cc-number" value="4111">
<input class="secret" autocomplete="one-time-code" value="123456">
<p class="secret" data-private>Ann<b style="position: relative; top: 60px">Her street</b></p>
<div><template shadowrootmode="open">${red}${password}</template></div>`;
const secrets = `<!doctype html><title>Secrets</title><p class="open">All may read this</p>
<iframe sandbox="allow-scripts" style="width: 600px; height: 180px"></iframe>${personal}
<script>document.querySelector("iframe").srcdoc = ${JSON.stringify(personal).replaceAll("</", String.raw`<\/`)};</script>`;

// Why: it takes no style that a program writes into it. It has two colors only, so that nothing else goes unseen.
const strict = `<!doctype html><title>Strict</title>
<meta http-equiv="Content-Security-Policy" content="style-src 'nonce-c3R5bGVzIG9mIG15IG93bg'">
<style nonce="c3R5bGVzIG9mIG15IG93bg">body { margin: 0; background: #fff } div { height: 40px; background: #00f }
input { display: block; height: 40px; margin: 0; border: 0; outline: 0; background: #f00; color: #f00 }</style>
${'<div></div><input type="password" value="secret">'.repeat(60)}`;

// Why: each of these has shown something red, or would have, where a picture is drawn from a copy of the page.
const hidden = `<!doctype html><title>Hidden</title><p class="open">All may read this</p>${red}
<style>@keyframes blink { from { opacity: 0.5 } to { opacity: 1 } }
.moving { animation: blink 0.3s infinite; transition: opacity 5s; opacity: 1 !important }
.named::before { content: attr(data-name); background: #f00; color: #f00 } #strong { opacity: 1 !important } .open { background: #00f }</style>
<div style="height: 70px; overflow: auto" id="scrolled"><div style="height: 200px"></div>${password}
<p class="secret moving" data-private>Ann</p></div>
<p class="named" data-private data-name="Ann"></p>
<my-field data-private></my-field>
<canvas data-private width="90" height="30"></canvas><video data-private width="90" height="30" muted></video>
<svg width="200" height="40"><rect data-private width="60" height="40" fill="#f00"/></svg>
<div><template shadowrootmode="open"><slot></slot></template><p class="secret" data-private>Ann</p></div>
<my-login></my-login>
<input class="secret" id="strong" type="password" value="secret">
<div class="secret" data-private style="display: contents">Ann</div>
<div data-private id="above"><template shadowrootmode="open"><p popover style="background: #f00; color: #f00">Ann</p></template></div>
<input class="secret" id="shown" type="password" value="secret"><button id="show">Show</button>
<iframe src="/private" width="300" height="60"></iframe>
<script>
  const paint = (canvas) => {
    const pen = canvas.getContext("2d");
    pen.fillStyle = "#f00";
    pen.fillRect(0, 0, 90, 30);
    return canvas;
  };
  paint(document.querySelector("canvas"));
  const film = document.querySelector("video");
  // Why: this ends a page in WebKit.
  if (!navigator.vendor.startsWith("Apple")) {
    film.srcObject = paint(Object.assign(document.createElement("canvas"), { width: 90, height: 30 })).captureStream();
    film.play();
  }
  document.querySelector("#scrolled").scrollTop = 190;
  document.querySelector("#above").shadowRoot.querySelector("p").showPopover();
  document.querySelector("#show").onclick = () => {
    document.querySelector("#shown").type = "text";
  };
  customElements.define("my-field", class extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({ mode: "open" }).innerHTML = '<p style="background: #f00; color: #f00">Ann</p>';
    }
  });
  customElements.define("my-login", class extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({ mode: "open" }).innerHTML = '${red}<div>${password}</div>';
    }
  });
</script>`;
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
const inFrame = `<!doctype html><title>Private</title>${red}${password}<script>parent.loads = (parent.loads ?? 0) + 1</script>`;

export const pages: Readonly<Record<string, string>> = {
  "/page": page,
  "/prototype": prototype,
  "/game": game,
  "/nested": nested,
  "/dialog": dialog,
  "/designs": designs,
  "/long": long,
  "/touched": touched,
  "/trap": trap,
  "/strict": strict,
  "/secrets": secrets,
  "/hidden": hidden,
  "/private": inFrame,
  "/stubborn": stubborn,
  "/next": `<!doctype html><title>Next</title>${look}<h1>Next page</h1><button id="save">Save</button>`,
};

/** Invented pages on this computer. */
export async function servePages(cleanUp: AsyncDisposableStack): Promise<string> {
  const server = createServer((request, response) => {
    const found = pages[new URL(request.url ?? "/", "http://page").pathname];
    response.writeHead(found ? 200 : 404, { "content-type": "text/html" }).end(found);
  });
  await new Promise<void>((resolve) => void server.listen(0, "127.0.0.1", resolve));
  cleanUp.defer(() => {
    server.close();
    server.closeAllConnections();
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
