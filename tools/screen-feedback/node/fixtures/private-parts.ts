const open = `<div style="height: 20px; background: #00f"></div>`;
const look = `<style>.secret, .secret * { background: #f00 !important; color: #f00 !important; border: 0; outline: 0 }
.secret { display: block; min-width: 100px; min-height: 24px }</style>`;
const stays = "opacity: 1 !important";
const field = '<input class="secret" type="password" value="secret">';
const ann = '<p class="secret" data-private>Ann</p>';
const drawing =
  "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='90' height='40'><rect width='90' height='40' fill='red'/></svg>";
const inScript = (words: string): string => JSON.stringify(words).replaceAll("</", String.raw`<\/`);
const rootWith = (inside: string, mode = "open"): string =>
  `<template shadowrootmode="${mode}">${look}${inside}</template>`;
const frameWith = (
  inside: string,
  more = "",
): string => `<iframe id="frame" width="150" height="60" ${more}></iframe>
<script>frame.srcdoc = ${inScript(look + inside)};</script>`;
const frameOf = (
  name: string,
  host: string,
): string => `<iframe id="frame" width="150" height="60"></iframe>
<script>frame.src = \`http://${host}:\${location.port}/private/${name}\`;</script>`;
const shown = (
  event: string,
  how: string,
): string => `<div id="around"><input class="secret" type="password" id="word" name="word" value="secret"></div>
<button id="show">Show</button><script>show.addEventListener("${event}", () => { ${how} });</script>`;
const asText = 'word.type = "text"';

// Why: each of these has been seen in a picture, or would have been, with one way or another to take it.
const parts: Readonly<Record<string, string>> = {
  password: `${field}<input class="secret" type="PassWord" value="x" placeholder="y">`,
  autocomplete: `<input class="secret" autocomplete="section-a cc-number" value="4111"><textarea class="secret" autocomplete="current-password">abc</textarea>`,
  autocompleteNew: `<input class="secret" autocomplete="one-time-code" value="1"><input class="secret" autocomplete="new-password" value="new">`,
  part: `<div class="secret" data-private>Ann <b style="position: relative; top: 30px">street</b><button>Key</button><img src="${drawing}"></div>`,
  fields: `<input class="secret" data-private value="typed"><textarea class="secret" data-private>typed</textarea>
<select class="secret" data-private><option>typed</select><progress class="secret" data-private value="0.5"></progress>`,
  editable: '<div class="secret" contenteditable data-private>typed</div>',
  image: `<img data-private src="${drawing}">`,
  pictureKey: `<input data-private type="image" src="${drawing}">`,
  decorated:
    '<p data-private style="height: 20px; background: linear-gradient(#f00, #f00); border: 3px solid #f00; outline: 5px solid #f00; box-shadow: 0 0 9px #f00"></p>',
  canvas: `<canvas id="drawn" data-private width="90" height="40"></canvas>
<script>{ const pen = drawn.getContext("2d"); pen.fillStyle = "#f00"; pen.fillRect(0, 0, 90, 40); }</script>`,
  video: `<video id="film" data-private muted width="90" height="40"></video><script>{
  const canvas = Object.assign(document.createElement("canvas"), { width: 90, height: 40 });
  const pen = canvas.getContext("2d");
  const draw = () => { pen.fillStyle = "#f00"; pen.fillRect(0, 0, 90, 40); };
  draw();
  setInterval(draw, 50);
  // Why: this ends a page in WebKit.
  if (!navigator.vendor.startsWith("Apple")) { film.srcObject = canvas.captureStream(); film.play(); }
}</script>`,
  svg: '<svg width="150" height="60"><g data-private fill="#f00"><rect width="60" height="40"/><text x="70" y="30" font-size="30">Ann</text></g></svg>',
  svgForeign: `<svg width="150" height="60"><foreignObject width="150" height="60">${ann}</foreignObject></svg>`,
  openRoot: `<div>${rootWith(`${field}<div>${rootWith(field + ann)}</div>`)}</div>`,
  closedRoot: `<div>${rootWith(`${field}<div>${rootWith(ann, "closed")}</div>`, "closed")}</div>`,
  closedRootInFrame: frameWith(`<div>${rootWith(field, "closed")}</div>`),
  slotted: `<div>${rootWith(`<slot></slot>`)}${ann}</div>`,
  slotInPrivate: `<div>${rootWith("<div data-private><slot></slot></div>")}<p class="secret" style="${stays}">Ann</p></div>`,
  inPrivateHost: `<div data-private>${rootWith('<p class="secret">Ann</p>')}</div>`,
  custom: `<my-field data-private></my-field><script>customElements.define("my-field", class extends HTMLElement {
  constructor() { super(); this.attachShadow({ mode: "open" }).innerHTML = ${inScript(look + field)}; }
});</script>`,
  customShown: `<my-login></my-login><script>customElements.define("my-login", class extends HTMLElement {
  constructor() { super(); this.attachShadow({ mode: "open" }).innerHTML = ${inScript(look + field)}; }
});</script>`,
  rootLate: `<div id="late"></div><script>setInterval(() => {
  const host = document.createElement("div");
  host.attachShadow({ mode: "open" }).innerHTML = ${inScript(look + field)};
  late.replaceChildren(host);
}, 4);</script>`,
  pseudo:
    '<style>.named::before { content: attr(data-name); background: #f00; color: #f00 }</style><p class="named" data-private data-name="Ann Smith"></p>',
  animated: `<style>@keyframes blink { from { opacity: 0.5 } } .moving { animation: blink 0.3s infinite; transition: opacity 5s; ${stays} }</style>
<p class="secret moving" data-private>Ann</p>`,
  layered: `<style>@layer first { .inLayer { ${stays} } }</style><p class="secret inLayer" data-private>Ann</p>`,
  strongDisabled: `<style>.login input:disabled { ${stays} }</style><form class="login"><input class="secret" type="password" value="x" disabled></form>`,
  strongId: `<style>#one#one#one { ${stays}; transition: opacity 9s !important }</style><input id="one" class="secret" type="password" value="x">`,
  strongInline: `<input class="secret" type="password" value="x" style="${stays}">`,
  transformed: `<div style="transform: rotate(10deg) scale(1.1)">${field}<p class="secret" data-private style="position: fixed; left: 60px; top: 50px">Ann</p></div>`,
  blended: `<div style="mix-blend-mode: multiply; isolation: isolate">${field}</div>`,
  scrolled: `<div id="list" style="overflow: auto; height: 60px"><div style="height: 200px"></div>${field}${ann}<div style="height: 200px"></div></div>
<script>list.scrollTop = 190;</script>`,
  zoomed: `<div style="zoom: 1.5">${field}</div>`,
  contents:
    '<div data-private style="display: contents; font: 20px monospace; color: #f00">&#9608;&#9608;&#9608;</div>',
  contentsDeep: `<div data-private style="display: contents"><p class="secret" style="${stays}">Ann</p></div>`,
  dialog:
    '<div id="holder" data-private><dialog class="secret" style="margin: 30px 0">Ann</dialog></div><script>holder.firstChild.showModal();</script>',
  dialogInRoot: `<div id="holder" data-private>${rootWith('<dialog class="secret" style="margin: 30px 0">Ann</dialog>')}</div>
<script>holder.shadowRoot.querySelector("dialog").showModal();</script>`,
  popoverInRoot: `<div id="holder" data-private>${rootWith(`<p class="secret" popover="manual" style="margin: 30px 0; ${stays}">Ann</p>`)}</div>
<script>holder.shadowRoot.querySelector("[popover]").showPopover();</script>`,
  frame: frameOf("password", "127.0.0.1"),
  frameWithRoot: frameWith(`<div>${rootWith(field)}</div>`),
  frameAlone: frameWith(field + ann, "sandbox"),
  frameElsewhere: frameOf("password", "localhost"),
  // Why: the page around it is never loaded either, so a test begins it.
  frameUnfinished: `<iframe id="frame" width="150" height="60"></iframe><button id="show">Show</button>
<script>show.onclick = () => { frame.src = \`http://localhost:\${location.port}/private/unfinished\`; };</script>`,
  frameOfDrawing: `<iframe width="150" height="60" src="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'><rect data-private='' width='90' height='40' fill='red'/></svg>"></iframe>`,
  object:
    '<object id="shows" type="text/html" width="150" height="60"></object><script>shows.data = "/private/password";</script>',
  shownByClick: shown("click", asText),
  shownByPointer: shown("pointerdown", asText),
  shownByKey: shown("keydown", asText),
  shownLater: shown("click", `setTimeout(() => { ${asText} }, 1)`),
  shownByItself: `<input class="secret" type="password" id="word" value="secret"><script>setTimeout(() => { ${asText} }, 50);</script>`,
  shownBySameName: shown(
    "click",
    'around.innerHTML = \'<input class="secret" name="word" value="typed">\'',
  ),
  shownBySameValue: shown("click", 'around.innerHTML = \'<input class="secret" value="secret">\''),
  shownInRoot: `<div id="holder">${rootWith(field)}</div><button id="show">Show</button>
<script>show.onclick = () => { holder.shadowRoot.querySelector("input").type = "text"; };</script>`,
};
const slowToDraw = `${field}<script>const draw = () => {
  document.body.style.paddingLeft = \`\${performance.now() % 20}px\`;
  for (const end = performance.now() + 40; performance.now() < end; );
  requestAnimationFrame(draw);
}; draw();</script>`;

const names = Object.keys(parts);
export const sizeOfPart = { width: 160, height: 100 };
const most = (length: number, given: number): number => Math.floor(length / given);
interface Place {
  readonly name: string;
  readonly x: number;
  readonly y: number;
}
// Why: each part is a document of its own, and a slow computer needs seconds for fifty of them.
const inGroup = 13;
/** Pages that show some of the parts each, and where these stand in a window of 1280 x 720. */
export const groupsOfParts = Array.from(
  { length: Math.ceil(names.length / inGroup) },
  (_, group) => ({
    address: `/private/group-${group + 1}`,
    places: names.slice(group * inGroup, (group + 1) * inGroup).map((name, at): Place => {
      const inRow = most(1280, sizeOfPart.width);
      return { name, x: (at % inRow) * sizeOfPart.width, y: most(at, inRow) * sizeOfPart.height };
    }),
  }),
);
const pageOf = (places: readonly Place[]): string => `<!doctype html><title>Private</title>
<style>body { margin: 0 } iframe { position: absolute; border: 0; width: ${sizeOfPart.width}px; height: ${sizeOfPart.height}px }</style>
${places.map(({ name, x, y }) => `<iframe src="/private/${name}" style="left: ${x}px; top: ${y}px"></iframe>`).join("")}`;
const pageWith = (part: string): string =>
  `<!doctype html><title>Private</title><style>body { margin: 0; font: 16px sans-serif }</style>${open}${look}${part}`;

/** By its address: some parts, or each on a page of its own. */
export const privatePages: Readonly<Record<string, string>> = {
  ...Object.fromEntries(groupsOfParts.map(({ address, places }) => [address, pageOf(places)])),
  // Why: it still shows its secrets when the rest of the page has hidden them, and it leaves no time for others on its page.
  "/private/frameSlowToDraw": pageWith(frameOf("slowToDraw", "localhost")),
  "/private/slowToDraw": pageWith(slowToDraw),
  "/private/unfinished": pageWith(field),
  ...Object.fromEntries(names.map((name) => [`/private/${name}`, pageWith(parts[name] ?? "")])),
};
