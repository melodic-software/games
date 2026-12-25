import { readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: {
    port: { type: "string", default: "" },
    data: { type: "string", default: "" },
    fault: { type: "string", default: "" },
  },
});
const { port, data, fault } = values;

if (fault === "ends early") {
  throw new Error("There is no map to load");
}
const server = createServer(({ url, headers }, response) => {
  if (fault === "wants a cookie" && !headers.cookie) {
    response.writeHead(302, { location: "/", "set-cookie": "known=yes" }).end();
    return;
  }
  if (url !== "/") {
    response.writeHead(204).end();
    return;
  }
  const visits = readdirSync(data).length;
  writeFileSync(join(data, `visit-${visits}`), "");
  const script = visits > 1 ? `throw new Error("${visits} came before")` : "";
  response.writeHead(200, { "content-type": "text/html" });
  response.end(`<!doctype html><title>Counter</title><p>Saved</p><script>${script}</script>`);
  if (visits > 0 && fault === "ends halfway") {
    response.on("close", () => {
      process.stderr.write("The map is gone");
      process.exit(7);
    });
  }
  if (visits > 0 && fault === "ends as planned") {
    response.on("close", () => process.exit());
  }
});
if (fault === "never answers") {
  process.stdout.write("Still drawing the map");
  setInterval(() => {}, 1_000);
} else {
  server.listen(Number(port), "localhost");
}
