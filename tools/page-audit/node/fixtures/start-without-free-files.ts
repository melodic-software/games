import { closeSync, openSync } from "node:fs";

import { startServer } from "../page-server.ts";

const filesForThePortAlone = 2;
const held: number[] = [];
try {
  while (true) {
    held.push(openSync("/dev/null", "r"));
  }
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "EMFILE") {
    throw error;
  }
}
for (const file of held.splice(-filesForThePortAlone)) {
  closeSync(file);
}
await using cleanUp = new AsyncDisposableStack();
const server = await startServer(
  { url: "http://localhost:{port}/", serve: "true", patienceMilliseconds: 500 },
  cleanUp,
);
await server.waitUntilReady();
const problem = await server.describeProblem();
for (const file of held) {
  closeSync(file);
}
process.stdout.write(problem ?? "");
