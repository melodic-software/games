import { execFile, spawn } from "node:child_process";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { promisify } from "node:util";
import { gzipSync } from "node:zlib";

const [app] = process.argv.slice(2);
process.chdir(app);
const tools = join(app, ".shared-files/tools");
const { chromium } = createRequire(join(tools, "package.json"))("playwright-core");
const run = promisify(execFile);
const say = (...words) => process.stdout.write(`RESULT ${words.join(" ")}\n`);
const command = join(tools, "tools/screen-feedback/commands/screen-feedback.ts");
const ask = async (...given) => {
  const { stdout } = await run(process.execPath, [command, ...given]).catch((error) => error);
  return JSON.parse(stdout);
};
const sizeOf = (text) =>
  `${Math.round(text.length / 1000)} kB, ${Math.round(gzipSync(text).length / 1000)} kB with gzip`;

const vite = spawn("npx", ["vite", "--port", "5173", "--strictPort"], {
  stdio: "pipe",
  detached: true,
});
const site = "http://localhost:5173/";
for (let tries = 0; tries < 50; tries += 1) {
  if (
    await fetch(site).then(
      (got) => got.ok,
      () => false,
    )
  ) {
    break;
  }
  await setTimeout(200);
}
const browser = await chromium.launch({ channel: "chromium", args: ["--use-angle=swiftshader"] });
const context = await browser.newContext();
await context.addInitScript(() => {
  Element.prototype.requestPointerLock = () => Promise.resolve();
});

async function commentOn(url, place, words) {
  const page = await context.newPage();
  page.on("console", (one) => one.type() === "error" && say("error on the page:", one.text()));
  page.on("pageerror", (error) => say("error of the page:", error.message));
  const loaded = [];
  page.on("response", (one) => loaded.push(one));
  await page.goto(url);
  await setTimeout(1500);
  await page.keyboard.press("Alt+Shift+F");
  await setTimeout(1000);
  await page.mouse.click(place.x, place.y);
  await setTimeout(1000);
  await page.keyboard.type(words);
  await page.keyboard.press("Control+Enter");
  await setTimeout(1000);
  await page.screenshot({ path: join(app, `${new URL(url).pathname.slice(1) || "index"}.png`) });
  return { page, loaded };
}

const places = {
  "index.html": { x: 40, y: 85 },
  "play.html": { x: 250, y: 180 },
  "frame.html": { x: 60, y: 175 },
};
for (const [name, place] of Object.entries(places)) {
  const began = performance.now();
  const { page, loaded } = await commentOn(site + name, place, `Wider on ${name}`);
  const heard = await ask("listen", "--timeout", "15");
  say(name, "heard after", Math.round(performance.now() - began), "ms");
  const [batch] = heard.batches ?? [];
  say(name, JSON.stringify(batch?.comments ?? heard).slice(0, 1500));
  if (batch) {
    say(name, "ack", JSON.stringify(await ask("ack", batch.id)).slice(0, 300));
    const { comment } = batch.comments[0];
    say(
      name,
      "reply",
      JSON.stringify(await ask("reply", comment, "done", "It is wider")).slice(0, 300),
    );
  }
  if (name === "play.html") {
    const steps = () => page.locator("#stage").getAttribute("data-steps");
    say("steps of the game after the comment", await steps());
  }
  for (const one of loaded.filter((each) => each.url().includes("screen-feedback"))) {
    say(
      name,
      "loads",
      new URL(one.url()).pathname,
      one.status(),
      sizeOf(await one.body().catch(() => Buffer.from(""))),
    );
  }
  await page.close();
}
say("close", JSON.stringify(await ask("close")));
const attached = await chromium.launch({
  channel: "chromium",
  args: ["--use-angle=swiftshader", "--remote-debugging-port=9222"],
});
const opened = await ask("open", site, "--attach", "http://127.0.0.1:9222");
say("open", JSON.stringify(opened).slice(0, 600));
say("close", JSON.stringify(await ask("close")));

mkdirSync("public", { recursive: true });
const built = await run(process.execPath, [
  join(tools, "tools/screen-feedback/node/build-hosted.ts"),
  "public/screen-feedback.js",
]);
for (const file of built.stdout.trim().split("\n")) {
  say("hosted file", file.slice(app.length), statSync(file).size, sizeOf(readFileSync(file)));
}
writeFileSync(
  "public/index.html",
  '<!doctype html><title>Online</title><script src="/screen-feedback.js" data-repository="example/app" data-notice="Everybody can read this."></script><h1>Online</h1><button>Buy now</button>',
);
const taken = [];
const online = createServer(async (request, response) => {
  if (request.method === "POST") {
    const parts = [];
    for await (const part of request) {
      parts.push(part);
    }
    taken.push({ url: request.url, body: JSON.parse(Buffer.concat(parts).toString()) });
    response.writeHead(201, { "content-type": "application/json" }).end("{}");
    return;
  }
  const file = join("public", request.url === "/" ? "index.html" : request.url);
  try {
    const type = file.endsWith(".js") ? "text/javascript" : "text/html";
    const text = readFileSync(file);
    response.writeHead(200, { "content-type": type }).end(text);
  } catch {
    response.writeHead(404).end();
  }
}).listen(5180, "127.0.0.1");
const { loaded } = await commentOn("http://127.0.0.1:5180/", { x: 40, y: 85 }, "Wider online");
await setTimeout(2000);
say("online loads", loaded.map((one) => new URL(one.url()).pathname).join(" "));
say(
  "online took",
  JSON.stringify(taken, (key, value) =>
    key === "bytesBase64" ? `${value.length} characters` : value,
  ),
);
online.close();
await attached.close();
await browser.close();
process.kill(-vite.pid);
process.exit();
