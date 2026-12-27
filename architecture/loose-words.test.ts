import assert from "node:assert/strict";
import test from "node:test";

import { looseWordsIn, looseWordsInPage } from "./loose-words.ts";
import { addCommand, addTool, put, tryChecks } from "./try-checks.ts";

const { accepts, refuses } = tryChecks((root) => addTool(root, "counting"));
const library = "capabilities/counting/typescript";
const command = "capabilities/timing/command";

const inPage = (line: string): string =>
  `export function show(node: HTMLElement): void {\n  ${line}\n}\n`;
const loose = inPage('node.textContent = "Press a part";');
refuses(
  "words of a library in its code, without a file of words anywhere",
  /show\.ts:2 says "Press a part" to people, in the code\. Move the text to .*typescript\/words\/en\.json/,
  (root) => put(root, `${library}/show.ts`, loose),
);
refuses("words that a page only imports", /names\.ts:1 says "Nothing yet\."/, (root) => {
  addCommand(root);
  put(
    root,
    `${command}/page.ts`,
    `import { empty } from "./names.ts";\n${inPage("node.append(empty);")}`,
  );
  put(root, `${command}/names.ts`, 'export const empty = "Nothing yet.";\n');
});
refuses("words that stand in the page itself", /index\.html:5 says "Press a part"/, (root) => {
  addCommand(root);
  put(
    root,
    `${command}/index.html`,
    "<!doctype html>\n<head>\n  <title>Clock</title>\n</head>\n<p>Press a part</p>\n",
  );
});
accepts(
  "what a command says to whoever started it, and what an error says to a builder",
  (root) => {
    addCommand(root);
    put(root, `${command}/say.ts`, 'export const missing = "Give it a file.";\n');
    put(root, `${library}/show.ts`, inPage('throw new Error("Give it a node");'));
  },
);
accepts("words in a test, in an example and in code that others wrote", (root) => {
  for (const path of [
    "fixtures/show.ts",
    "example/show.ts",
    "browser/examples/show.ts",
    "show.test.ts",
    "vendor/knot/show.ts",
  ]) {
    put(root, `${library}/${path}`, loose);
  }
  put(root, `${library}/fixtures/index.html`, "<p>Press a part</p>\n");
  put(root, `${library}/vendor/knot/LICENSE`, "MIT\n");
});

test("words are told apart from what is for the program", () => {
  for (const [code, text] of [
    ['make("p", {}, "Press a part");', "Press a part"],
    ['node.title = "values";', "values"],
    ['node.setAttribute("title", "off");', "off"],
    ['make("input", { "aria-label": "name" });', "name"],
    ['node.innerHTML = "<p>Press a part</p>";', "Press a part"],
    ['node.innerHTML = `<i class="lamp" title="on"></i>`;', "on"],
    ['node.innerHTML = "<svg><title>lamp</title></svg>";', "lamp"],
    ["say(`$" + "{count} are left over`);", "0 are left over"],
    ['throw new RangeError("Give a number");', "Give a number"],
    ["show(<p>off</p>);", "off"],
    ['show(<input title="off" />);', "off"],
    ['show(<input className="Lamp off" />);', undefined],
    ['node.innerHTML = `<path d="M3 8.4l3.2 3.2" class="line"/>`;', undefined],
    ['node.innerHTML = "<b>&times;</b>";', undefined],
    ['node.className = "head of page";', undefined],
    ['node.setAttribute("class", "head of page");', undefined],
    ['node.style.fontFamily = "Segoe UI";', undefined],
    ['const face = "Segoe UI, sans-serif";', undefined],
    ['const zone = "Europe/Berlin";', undefined],
    ['localStorage.getItem("Volume of music");', undefined],
    ['cap(close, "small latch");', undefined],
    ['import { a } from "./Some file.ts";', undefined],
    ['if (event.key === "Escape") close();', undefined],
    ["listen(`Control+$" + "{digit}`, close);", undefined],
    ['const notes = ["Db", "Eb"];', undefined],
    ['node.querySelector("dialog button of it");', undefined],
    ['const context = canvas.getContext("webgpu") ?? "WebGPU";', undefined],
    ['word("views.title");', undefined],
  ] as const) {
    const found = looseWordsIn("some.tsx", code).map((one) => one.text);
    assert.deepEqual(found, text === undefined ? [] : [text], code);
  }
});
test("in a page, only what people read is found, each in its line", () => {
  const page = [
    '<head><title>Clock</title><style>p { font-family: "Some Face"; }</style></head>',
    "<header>Lamps</header>",
    '<button title="Switch off" data-next="a > b">&times;</button>',
    "<p>Press",
    "  a part</p>",
    "<!-- <p>Not yet</p> -->",
    '<script>say("Nothing yet.");</script>',
    "<noscript>Turn scripts on</noscript><kbd>Backspace</kbd>",
    "<p>3</p>",
  ].join("\n");
  assert.deepEqual(
    looseWordsInPage(page).map(({ line, text }) => `${line} ${text}`),
    ["2 Lamps", "3 Switch off", "4 Press a part"],
  );
});
